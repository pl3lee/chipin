// Package posthog sends ChipIn's product events and unexpected server errors
// to a PostHog project. The whole feature is off unless the server has a
// project token, so a self-hosted server or a local run sends nothing.
package posthog

import (
	"context"
	"log/slog"
	"path"
	"strings"
	"time"

	domainanalytics "github.com/pl3lee/chipin/api/internal/domain/analytics"
	"github.com/pl3lee/chipin/api/internal/observability"
	posthog "github.com/posthog/posthog-go"
)

// serverDistinctID is the person an exception is reported against: an
// unexpected server error has no authenticated person to name, and a random id
// per event would ungroup the errors PostHog is meant to group.
const serverDistinctID = "chipin-server"

// applicationName tags every report this server sends, because the PostHog
// project is shared with other apps and insights scope by this property.
const applicationName = "chipin"

// shutdownTimeout bounds the flush on shutdown, so a slow PostHog never holds
// the process open.
const shutdownTimeout = 5 * time.Second

// Config is the connection to one PostHog project.
type Config struct {
	ProjectToken string
	Host         string
	Environment  string
	Release      string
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
		slog.Warn("posthog analytics disabled by its configuration")
		return domainanalytics.Noop{}
	}

	return &Client{client: client, environment: cfg.Environment, release: cfg.Release}
}

// Client is the recorder that sends to PostHog.
type Client struct {
	client      posthog.Client
	environment string
	release     string
}

func (c *Client) SignedUp(ctx context.Context, distinctID string, properties domainanalytics.SignedUpProperties) {
	c.RecordEvent(ctx, distinctID, domainanalytics.EventSignedUp, "", domainanalytics.EventProperties{Provider: properties.Provider})
}

func (c *Client) GroupCreated(ctx context.Context, distinctID string, properties domainanalytics.GroupCreatedProperties) {
	c.RecordEvent(ctx, distinctID, domainanalytics.EventGroupCreated, "", domainanalytics.EventProperties{Kind: properties.Kind})
}

func (c *Client) ExpenseAdded(ctx context.Context, distinctID string, properties domainanalytics.ExpenseAddedProperties) {
	inGroup := properties.InGroup
	c.RecordEvent(ctx, distinctID, domainanalytics.EventExpenseAdded, "", domainanalytics.EventProperties{InGroup: &inGroup, SplitMethod: properties.SplitMethod})
}

func (c *Client) SettleUpRecorded(ctx context.Context, distinctID string) {
	c.RecordEvent(ctx, distinctID, domainanalytics.EventSettleUpRecorded, "", domainanalytics.EventProperties{})
}

// RecordEvent sends one allowed product event. Only the categorical
// properties defined in the analytics package leave the server.
func (c *Client) RecordEvent(ctx context.Context, distinctID string, event domainanalytics.Event, platform string, properties domainanalytics.EventProperties) {
	if !domainanalytics.IsAllowedEvent(event) {
		return
	}

	safe := posthog.Properties{}
	if platform != "" {
		safe["platform"] = platform
	}
	if properties.Provider != "" {
		safe["provider"] = properties.Provider
	}
	if properties.Kind != "" {
		safe["kind"] = properties.Kind
	}
	if properties.InGroup != nil {
		safe["in_group"] = *properties.InGroup
	}
	if properties.SplitMethod != "" {
		safe["split_method"] = properties.SplitMethod
	}
	c.addReportContext(ctx, safe)

	c.capture(distinctID, event, safe)
}

// The raw error message never leaves the server: the stable class alone
// groups the exception.
func (c *Client) CaptureException(ctx context.Context, exception domainanalytics.ServerError) {
	handled := true
	extractor := posthog.DefaultStackTraceExtractor{InAppDecider: posthog.SimpleInAppDecider}
	stacktrace := extractor.GetStackTrace(3)
	sanitizeStacktrace(stacktrace)
	err := c.client.Enqueue(posthog.Exception{
		DistinctId: serverDistinctID,
		ExceptionList: []posthog.ExceptionItem{{
			Type:       exceptionType(exception.Kind),
			Value:      exceptionType(exception.Kind),
			Mechanism:  &posthog.ExceptionMechanism{Handled: &handled},
			Stacktrace: stacktrace,
		}},
		Properties: c.exceptionProperties(ctx, exception.Kind),
	})
	if err != nil {
		slog.Warn("posthog exception not queued", "kind", string(exception.Kind))
	}
}

// sanitizeStacktrace strips build-machine paths from frame filenames,
// keeping the function, the file basename and the line position.
func sanitizeStacktrace(stacktrace *posthog.ExceptionStacktrace) {
	if stacktrace == nil {
		return
	}

	for index := range stacktrace.Frames {
		if filename := stacktrace.Frames[index].Filename; filename != "" {
			stacktrace.Frames[index].Filename = path.Base(filename)
		}
	}
}

func (c *Client) exceptionProperties(ctx context.Context, kind domainanalytics.ServerErrorKind) posthog.Properties {
	properties := posthog.Properties{"kind": string(kind)}
	c.addReportContext(ctx, properties)

	return properties
}

// addReportContext attaches the facts every report carries: the application
// tag, the environment, the release and, when the request has one, its
// request id.
func (c *Client) addReportContext(ctx context.Context, properties posthog.Properties) {
	properties["application"] = applicationName
	if c.environment != "" {
		properties["environment"] = c.environment
	}
	if c.release != "" {
		properties["release"] = c.release
	}
	if requestID := observability.RequestID(ctx); requestID != "" {
		properties["request_id"] = requestID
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
		slog.Warn("posthog event not queued", "event", string(event))
	}
}

func exceptionType(kind domainanalytics.ServerErrorKind) string {
	if kind == domainanalytics.ServerErrorKindPanic {
		return "Panic"
	}

	return "InternalError"
}
