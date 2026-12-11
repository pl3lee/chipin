// Package expopush posts push notifications to Expo's push service. Expo holds
// the app's APNs key, so a self-hosted server sends to the same Expo project as
// the official one.
package expopush

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"strings"
	"time"

	domainpush "github.com/pl3lee/chipin/api/internal/domain/push"
)

// DefaultURL is Expo's push endpoint.
const DefaultURL = "https://exp.host/--/api/v2/push/send"

// maxMessagesPerRequest is the most messages one Expo request may carry.
const maxMessagesPerRequest = 100

const maxResponseBytes = 1 << 20

const deviceNotRegistered = "DeviceNotRegistered"

const (
	defaultSound     = "default"
	defaultChannelID = "default"
)

type Config struct {
	URL         string
	AccessToken string
	HTTPClient  *http.Client
}

type GatewayImpl struct {
	url         string
	accessToken string
	httpClient  *http.Client
}

func NewGateway(config Config) *GatewayImpl {
	url := strings.TrimSpace(config.URL)
	if url == "" {
		url = DefaultURL
	}

	httpClient := config.HTTPClient
	if httpClient == nil {
		httpClient = &http.Client{Timeout: 10 * time.Second}
	}

	return &GatewayImpl{
		url:         url,
		accessToken: strings.TrimSpace(config.AccessToken),
		httpClient:  httpClient,
	}
}

// Send hands the messages to Expo in requests of at most 100 and reports the
// tokens whose ticket says the app is gone. A failed request does not stop the
// requests after it; their errors are joined.
func (g *GatewayImpl) Send(ctx context.Context, messages []domainpush.Message) (domainpush.Delivery, error) {
	delivery := domainpush.Delivery{}
	errs := make([]error, 0)

	for start := 0; start < len(messages); start += maxMessagesPerRequest {
		end := min(start+maxMessagesPerRequest, len(messages))

		unregistered, err := g.sendChunk(ctx, messages[start:end])
		delivery.UnregisteredTokens = append(delivery.UnregisteredTokens, unregistered...)
		if err != nil {
			errs = append(errs, err)
		}
	}

	return delivery, errors.Join(errs...)
}

func (g *GatewayImpl) sendChunk(ctx context.Context, messages []domainpush.Message) ([]domainpush.Token, error) {
	body := make([]requestMessage, 0, len(messages))
	for _, message := range messages {
		body = append(body, requestMessage{
			To:        string(message.Token),
			Title:     message.Title,
			Body:      message.Body,
			Badge:     message.Badge,
			Sound:     defaultSound,
			ChannelID: defaultChannelID,
			Data:      requestData{Path: message.Path},
		})
	}

	payload, err := json.Marshal(body)
	if err != nil {
		return nil, fmt.Errorf("marshal expo push messages: %w", err)
	}

	request, err := http.NewRequestWithContext(ctx, http.MethodPost, g.url, bytes.NewReader(payload))
	if err != nil {
		return nil, fmt.Errorf("build expo push request: %w", err)
	}
	request.Header.Set("Content-Type", "application/json")
	request.Header.Set("Accept", "application/json")
	if g.accessToken != "" {
		request.Header.Set("Authorization", "Bearer "+g.accessToken)
	}

	response, err := g.httpClient.Do(request)
	if err != nil {
		return nil, fmt.Errorf("post expo push messages: %w", err)
	}
	defer func() { _ = response.Body.Close() }()

	raw, err := io.ReadAll(io.LimitReader(response.Body, maxResponseBytes))
	if err != nil {
		return nil, fmt.Errorf("read expo push tickets: %w", err)
	}
	if response.StatusCode < http.StatusOK || response.StatusCode >= http.StatusMultipleChoices {
		return nil, fmt.Errorf("post expo push messages: expo answered %d: %s", response.StatusCode, strings.TrimSpace(string(raw)))
	}

	var tickets ticketResponse
	if err := json.Unmarshal(raw, &tickets); err != nil {
		return nil, fmt.Errorf("parse expo push tickets: %w", err)
	}

	unregistered := make([]domainpush.Token, 0, 1)
	for index, ticket := range tickets.Data {
		if index >= len(messages) {
			break
		}
		if ticket.Status == "error" && ticket.Details.Error == deviceNotRegistered {
			unregistered = append(unregistered, messages[index].Token)
		}
	}

	return unregistered, nil
}

type requestMessage struct {
	To        string      `json:"to"`
	Title     string      `json:"title"`
	Body      string      `json:"body"`
	Badge     int         `json:"badge"`
	Sound     string      `json:"sound"`
	ChannelID string      `json:"channelId"`
	Data      requestData `json:"data"`
}

type requestData struct {
	Path string `json:"path"`
}

type ticketResponse struct {
	Data []ticket `json:"data"`
}

type ticket struct {
	Status  string        `json:"status"`
	Message string        `json:"message"`
	Details ticketDetails `json:"details"`
}

type ticketDetails struct {
	Error string `json:"error"`
}
