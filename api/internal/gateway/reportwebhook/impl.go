package reportwebhook

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/url"
	"strings"
	"time"
	"unicode/utf8"

	domainreport "github.com/pl3lee/chipin/api/internal/domain/report"
)

type payload struct {
	Text            string          `json:"text"`
	Content         string          `json:"content"`
	AllowedMentions allowedMentions `json:"allowed_mentions"`
	Report          reportPayload   `json:"report"`
}
type allowedMentions struct {
	Parse []string `json:"parse"`
}
type reportPayload struct {
	ID               string              `json:"id"`
	Kind             domainreport.Kind   `json:"kind"`
	Reason           domainreport.Reason `json:"reason"`
	TargetID         string              `json:"target_id"`
	ReporterID       string              `json:"reporter_id"`
	ReportedPersonID *string             `json:"reported_person_id"`
	CreatedAt        time.Time           `json:"created_at"`
}
type GatewayImpl struct {
	url    string
	client *http.Client
}

func NewGateway(url string) *GatewayImpl {
	return &GatewayImpl{url: strings.TrimSpace(url), client: &http.Client{Timeout: 5 * time.Second, CheckRedirect: func(_ *http.Request, _ []*http.Request) error { return http.ErrUseLastResponse }}}
}
func (g *GatewayImpl) Post(ctx context.Context, r domainreport.Report) error {
	if g.url == "" {
		return nil
	}
	summary := fmt.Sprintf("New ChipIn report %s: %s, %s.", r.ID, r.Kind, r.Reason)
	extra := []string{}
	if r.Snapshot != "" {
		extra = append(extra, escapeText(cut(r.Snapshot, 500)))
	}
	if r.Details != "" {
		extra = append(extra, escapeText(cut(r.Details, 500)))
	}
	if len(extra) > 0 {
		summary += " " + strings.Join(extra, " ")
	}
	var person *string
	if r.ReportedPersonID != nil {
		v := r.ReportedPersonID.String()
		person = &v
	}
	body, err := json.Marshal(payload{Text: summary, Content: summary, AllowedMentions: allowedMentions{Parse: []string{}}, Report: reportPayload{ID: r.ID.String(), Kind: r.Kind, Reason: r.Reason, TargetID: r.TargetID.String(), ReporterID: r.ReporterID.String(), ReportedPersonID: person, CreatedAt: r.CreatedAt}})
	if err != nil {
		return fmt.Errorf("encode report webhook: %w", err)
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, g.url, bytes.NewReader(body))
	if err != nil {
		return fmt.Errorf("create report webhook request: %w", err)
	}
	req.Header.Set("Content-Type", "application/json")
	resp, err := g.client.Do(req)
	if err != nil {
		var urlErr *url.Error
		if errors.As(err, &urlErr) {
			return fmt.Errorf("post report webhook: %w", urlErr.Err)
		}
		return fmt.Errorf("post report webhook: %w", err)
	}
	defer func() { _ = resp.Body.Close() }()
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return fmt.Errorf("report webhook returned %s", resp.Status)
	}
	return nil
}
func escapeText(value string) string {
	return strings.NewReplacer("&", "&amp;", "<", "&lt;", ">", "&gt;").Replace(value)
}
func cut(value string, n int) string {
	if utf8.RuneCountInString(value) <= n {
		return value
	}
	r := []rune(value)
	return string(r[:n])
}
