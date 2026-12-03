// Package posthog sends ChipIn's product events and unexpected server errors
// to a PostHog project. The whole feature is off unless the server has a
// project token, so a self-hosted server or a local run sends nothing.
package posthog

import (
	"context"
	"log/slog"
	"strings"
	"time"

	domainanalytics "github.com/pl3lee/chipin/api/internal/domain/analytics"
	posthog "github.com/posthog/posthog-go"
)

// serverDistinctID is the person an exception is reported against: an
// unexpected server error has no authenticated person to name, and a random id
// per event would ungroup the errors PostHog is meant to group.
const serverDistinctID = "chipin-server"

// shutdownTimeout bounds the flush on shutdown, so a slow PostHog never holds
// the process open.
const shutdownTimeout = 5 * time.Second

// Config is the connection to one PostHog project.
type Config struct {
	ProjectToken string
	Host         string
}

// New returns the recorder this server reports through. Without a project token
// it is the no-op recorder and nothing is sent anywhere; a token PostHog rejects
// at construction also leaves analytics off, with a warning, instead of failing
// the server.
func New(cfg Config) domainanalytics.Recorder {
	token := strings.TrimSpace(cfg.ProjectToken)
	if token == "" {
		return domainanalytics.Noop{}
	}

	client, err := posthog.NewWithConfig(token, posthog.Config{
		Endpoint:        strings.TrimRight(strings.TrimSpace(cfg.Host), "/"),
		ShutdownTimeout: shutdownTimeout,
	})
	if err != nil {
		slog.Warn("posthog analytics disabled by its configuration", "error", err)
		return domainanalytics.Noop{}
	}

	return &Client{client: client}
}

// Client is the recorder that sends to PostHog.
type Client struct {
	client posthog.Client
}

func (c *Client) SignedUp(_ context.Context, distinctID string, properties domainanalytics.SignedUpProperties) {
	c.capture(distinctID, domainanalytics.EventSignedUp, posthog.Properties{"provider": properties.Provider})
}

func (c *Client) GroupCreated(_ context.Context, distinctID string, properties domainanalytics.GroupCreatedProperties) {
	c.capture(distinctID, domainanalytics.EventGroupCreated, posthog.Properties{"kind": properties.Kind})
}

func (c *Client) ExpenseAdded(_ context.Context, distinctID string, properties domainanalytics.ExpenseAddedProperties) {
	c.capture(distinctID, domainanalytics.EventExpenseAdded, posthog.Properties{
		"in_group":     properties.InGroup,
		"split_method": properties.SplitMethod,
	})
}

func (c *Client) SettleUpRecorded(_ context.Context, distinctID string) {
	c.capture(distinctID, domainanalytics.EventSettleUpRecorded, nil)
}

func (c *Client) CaptureException(_ context.Context, exception domainanalytics.ServerError) {
	handled := true
	extractor := posthog.DefaultStackTraceExtractor{InAppDecider: posthog.SimpleInAppDecider}
	err := c.client.Enqueue(posthog.Exception{
		DistinctId: serverDistinctID,
		ExceptionList: []posthog.ExceptionItem{{
			Type:       exceptionType(exception.Kind),
			Value:      exception.Message,
			Mechanism:  &posthog.ExceptionMechanism{Handled: &handled},
			Stacktrace: extractor.GetStackTrace(3),
		}},
		Properties: posthog.Properties{"kind": string(exception.Kind)},
	})
	if err != nil {
		slog.Warn("posthog exception not queued", "error", err)
	}
}

func (c *Client) Close(ctx context.Context) error {
	return c.client.CloseWithContext(ctx)
}

func (c *Client) capture(distinctID string, event domainanalytics.Event, properties posthog.Properties) {
	err := c.client.Enqueue(posthog.Capture{
		DistinctId: distinctID,
		Event:      string(event),
		Properties: properties,
	})
	if err != nil {
		slog.Warn("posthog event not queued", "error", err, "event", string(event))
	}
}

func exceptionType(kind domainanalytics.ServerErrorKind) string {
	if kind == domainanalytics.ServerErrorKindPanic {
		return "Panic"
	}

	return "InternalError"
}
