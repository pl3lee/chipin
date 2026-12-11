package expopush_test

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/google/go-cmp/cmp"
	domainpush "github.com/pl3lee/chipin/api/internal/domain/push"
	"github.com/pl3lee/chipin/api/internal/gateway/expopush"
	"github.com/stretchr/testify/require"
)

type sentMessage struct {
	To        string `json:"to"`
	Title     string `json:"title"`
	Body      string `json:"body"`
	Badge     int    `json:"badge"`
	Sound     string `json:"sound"`
	ChannelID string `json:"channelId"`
	Data      struct {
		Path string `json:"path"`
	} `json:"data"`
}

func messages(count int) []domainpush.Message {
	messages := make([]domainpush.Message, 0, count)
	for index := range count {
		messages = append(messages, domainpush.Message{
			Token: domainpush.Token(fmt.Sprintf("ExpoPushToken[%03d]", index)),
			Title: "Flat",
			Body:  "Sam Chen added Dinner.",
			Badge: index + 1,
			Path:  "/expense/019d37b7-0003-7aaa-8aaa-000000000001",
		})
	}

	return messages
}

func TestSendSplitsAtOneHundredMessages(t *testing.T) {
	t.Parallel()

	var requests [][]sentMessage
	var authorizations []string

	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var body []sentMessage
		require.NoError(t, json.NewDecoder(r.Body).Decode(&body))
		requests = append(requests, body)
		authorizations = append(authorizations, r.Header.Get("Authorization"))
		tickets := make([]map[string]any, 0, len(body))
		for range body {
			tickets = append(tickets, map[string]any{"status": "ok", "id": "ticket"})
		}
		require.NoError(t, json.NewEncoder(w).Encode(map[string]any{"data": tickets}))
	}))
	t.Cleanup(server.Close)

	gateway := expopush.NewGateway(expopush.Config{URL: server.URL, AccessToken: "secret", HTTPClient: server.Client()})
	delivery, err := gateway.Send(t.Context(), messages(150))
	require.NoError(t, err)
	require.Empty(t, cmp.Diff(domainpush.Delivery{}, delivery))

	require.Len(t, requests, 2)
	require.Len(t, requests[0], 100)
	require.Len(t, requests[1], 50)
	require.Empty(t, cmp.Diff([]string{"Bearer secret", "Bearer secret"}, authorizations))
	require.Empty(t, cmp.Diff("ExpoPushToken[000]", requests[0][0].To))
	require.Empty(t, cmp.Diff("ExpoPushToken[149]", requests[1][49].To))

	var first sentMessage
	first.To = "ExpoPushToken[000]"
	first.Title = "Flat"
	first.Body = "Sam Chen added Dinner."
	first.Badge = 1
	first.Sound = "default"
	first.ChannelID = "default"
	first.Data.Path = "/expense/019d37b7-0003-7aaa-8aaa-000000000001"
	require.Empty(t, cmp.Diff(first, requests[0][0]))

	for _, request := range requests {
		for _, message := range request {
			require.Equal(t, "default", message.Sound)
			require.Equal(t, "default", message.ChannelID)
		}
	}
}

func TestSendWithoutAccessTokenSendsNoAuthorization(t *testing.T) {
	t.Parallel()

	var authorization string
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		authorization = r.Header.Get("Authorization")
		require.NoError(t, json.NewEncoder(w).Encode(map[string]any{"data": []map[string]any{{"status": "ok"}}}))
	}))
	t.Cleanup(server.Close)

	gateway := expopush.NewGateway(expopush.Config{URL: server.URL, HTTPClient: server.Client()})
	_, err := gateway.Send(t.Context(), messages(1))
	require.NoError(t, err)
	require.Empty(t, authorization)
}

func TestSendReportsDeviceNotRegistered(t *testing.T) {
	t.Parallel()

	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		require.NoError(t, json.NewEncoder(w).Encode(map[string]any{"data": []map[string]any{
			{"status": "ok", "id": "ticket-1"},
			{"status": "error", "message": "not registered", "details": map[string]any{"error": "DeviceNotRegistered"}},
			{"status": "error", "message": "too big", "details": map[string]any{"error": "MessageTooBig"}},
		}}))
	}))
	t.Cleanup(server.Close)

	gateway := expopush.NewGateway(expopush.Config{URL: server.URL, HTTPClient: server.Client()})
	delivery, err := gateway.Send(context.Background(), messages(3))
	require.NoError(t, err)
	require.Empty(t, cmp.Diff([]domainpush.Token{"ExpoPushToken[001]"}, delivery.UnregisteredTokens))
}

func TestSendFailsOnAnExpoError(t *testing.T) {
	t.Parallel()

	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusInternalServerError)
		_, err := io.WriteString(w, "boom")
		require.NoError(t, err)
	}))
	t.Cleanup(server.Close)

	gateway := expopush.NewGateway(expopush.Config{URL: server.URL, HTTPClient: server.Client()})
	_, err := gateway.Send(context.Background(), messages(1))
	require.Error(t, err)
}

func TestSendKeepsGoingAfterAFailedChunk(t *testing.T) {
	t.Parallel()

	var requests [][]sentMessage
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var body []sentMessage
		require.NoError(t, json.NewDecoder(r.Body).Decode(&body))
		requests = append(requests, body)
		if len(requests) == 1 {
			w.WriteHeader(http.StatusInternalServerError)
			return
		}

		require.NoError(t, json.NewEncoder(w).Encode(map[string]any{"data": []map[string]any{
			{"status": "error", "message": "not registered", "details": map[string]any{"error": "DeviceNotRegistered"}},
		}}))
	}))
	t.Cleanup(server.Close)

	gateway := expopush.NewGateway(expopush.Config{URL: server.URL, HTTPClient: server.Client()})
	delivery, err := gateway.Send(context.Background(), messages(150))
	require.Error(t, err)
	require.Len(t, requests, 2)
	require.Len(t, requests[1], 50)
	require.Empty(t, cmp.Diff([]domainpush.Token{"ExpoPushToken[100]"}, delivery.UnregisteredTokens))
}
