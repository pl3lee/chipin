package email

import (
	"context"
	"crypto/tls"
	"fmt"
	"net"
	"net/mail"
	"time"

	"github.com/pl3lee/chipin/api/internal/config"
	gomail "github.com/wneessen/go-mail"
)

type Config struct {
	Host     string
	Port     int
	TLS      config.SMTPTLSMode
	Username string
	Password string
	From     string
}

type EmailGatewayImpl struct{ config Config }

func NewEmailGateway(config Config) *EmailGatewayImpl { return &EmailGatewayImpl{config: config} }

func (g *EmailGatewayImpl) SendSignInCode(ctx context.Context, address, code string) error {
	from, err := mail.ParseAddress(g.config.From)
	if err != nil {
		return fmt.Errorf("parse email sender: %w", err)
	}
	message := gomail.NewMsg()
	if err := message.FromFormat(from.Name, from.Address); err != nil {
		return fmt.Errorf("set email sender: %w", err)
	}
	if err := message.To(address); err != nil {
		return fmt.Errorf("set email recipient: %w", err)
	}
	message.Subject(code + " is your ChipIn code")
	plain := "Your ChipIn code is " + code + ". It expires in 10 minutes. If you did not ask for it, you can ignore this email."
	html := "<!doctype html><html><body><p>Your ChipIn code is</p><p style=\"font-family:monospace;font-size:2.5rem\">" + code + "</p><p>It expires in 10 minutes. If you did not ask for it, you can ignore this email.</p></body></html>"
	message.SetBodyString(gomail.TypeTextPlain, plain)
	message.AddAlternativeString(gomail.TypeTextHTML, html)
	ctx, cancel := context.WithTimeout(ctx, 10*time.Second)
	defer cancel()
	netDialer := &net.Dialer{}
	tlsConfig := &tls.Config{ServerName: g.config.Host, MinVersion: tls.VersionTLS12}
	dial := func(dialCtx context.Context, network, address string) (net.Conn, error) {
		var conn net.Conn
		var err error
		if g.config.TLS == config.SMTPTLSModeTLS {
			conn, err = (&tls.Dialer{NetDialer: netDialer, Config: tlsConfig}).DialContext(dialCtx, network, address)
		} else {
			conn, err = netDialer.DialContext(dialCtx, network, address)
		}
		if err != nil {
			return nil, err
		}
		context.AfterFunc(ctx, func() { _ = conn.Close() })
		return conn, nil
	}
	options := []gomail.Option{gomail.WithPort(g.config.Port), gomail.WithTimeout(10 * time.Second), gomail.WithTLSConfig(tlsConfig), gomail.WithDialContextFunc(dial)}
	switch g.config.TLS {
	case config.SMTPTLSModeTLS:
		options = append(options, gomail.WithSSL())
	case config.SMTPTLSModeStartTLS:
		options = append(options, gomail.WithTLSPolicy(gomail.TLSMandatory))
	case config.SMTPTLSModeNone:
		options = append(options, gomail.WithTLSPolicy(gomail.NoTLS))
	default:
		return fmt.Errorf("configure SMTP TLS mode: unsupported mode %q", g.config.TLS)
	}
	if g.config.Username != "" {
		options = append(options, gomail.WithSMTPAuth(gomail.SMTPAuthPlain), gomail.WithUsername(g.config.Username), gomail.WithPassword(g.config.Password))
	}
	client, err := gomail.NewClient(g.config.Host, options...)
	if err != nil {
		return fmt.Errorf("configure SMTP client: %w", err)
	}
	smtpClient, err := client.DialToSMTPClientWithContext(ctx)
	if err != nil {
		return fmt.Errorf("send sign-in email: %w", err)
	}
	if err := client.SendWithSMTPClient(smtpClient, message); err != nil {
		_ = client.CloseWithSMTPClient(smtpClient)
		return fmt.Errorf("send sign-in email: %w", err)
	}
	_ = client.CloseWithSMTPClient(smtpClient)
	return nil
}
