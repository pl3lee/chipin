package email

import (
	"bufio"
	"fmt"
	"github.com/pl3lee/chipin/api/internal/config"
	"net"
	"strings"
	"testing"
	"time"
)

func TestSendSignInCodePlainSMTP(t *testing.T) {
	listener, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = listener.Close() }()
	message := make(chan string, 1)
	serverErr := make(chan error, 1)
	go func() {
		conn, acceptErr := listener.Accept()
		if acceptErr != nil {
			serverErr <- acceptErr
			return
		}
		defer func() { _ = conn.Close() }()
		reader := bufio.NewReader(conn)
		writer := bufio.NewWriter(conn)
		respond := func(line string) error {
			if _, err := fmt.Fprintln(writer, line); err != nil {
				return err
			}
			return writer.Flush()
		}
		if err := respond("220 localhost ESMTP"); err != nil {
			serverErr <- err
			return
		}
		var body strings.Builder
		for {
			line, readErr := reader.ReadString('\n')
			if readErr != nil {
				serverErr <- readErr
				return
			}
			command := strings.ToUpper(strings.TrimSpace(line))
			switch {
			case strings.HasPrefix(command, "EHLO"), strings.HasPrefix(command, "HELO"):
				_ = respond("250 localhost")
			case strings.HasPrefix(command, "MAIL FROM"), strings.HasPrefix(command, "RCPT TO"):
				_ = respond("250 ok")
			case command == "DATA":
				_ = respond("354 send data")
				for {
					dataLine, _ := reader.ReadString('\n')
					if strings.TrimSpace(dataLine) == "." {
						break
					}
					body.WriteString(dataLine)
				}
				_ = respond("250 queued")
				message <- body.String()
			case command == "QUIT":
				_ = respond("221 bye")
				return
			default:
				_ = respond("250 ok")
			}
		}
	}()
	_, port, _ := net.SplitHostPort(listener.Addr().String())
	var numericPort int
	_, _ = fmt.Sscan(port, &numericPort)
	gateway := NewEmailGateway(Config{Host: "127.0.0.1", Port: numericPort, TLS: config.SMTPTLSModeNone, From: "ChipIn <signin@chipin.local>"})
	done := make(chan error, 1)
	go func() { done <- gateway.SendSignInCode(t.Context(), "person@example.com", "004219") }()
	select {
	case err := <-done:
		if err != nil {
			t.Fatal(err)
		}
	case err := <-serverErr:
		t.Fatal(err)
	case <-time.After(3 * time.Second):
		t.Fatal("SMTP exchange timed out")
	}
	select {
	case content := <-message:
		for _, expected := range []string{"004219 is your ChipIn code", "text/plain", "text/html", "Your ChipIn code is 004219"} {
			if !strings.Contains(content, expected) {
				t.Errorf("message missing %q", expected)
			}
		}
	case <-time.After(time.Second):
		t.Fatal("message was not received")
	}
}
