package config

import "testing"

func TestLoadEmailConfigValidation(t *testing.T) {
	tests := []struct {
		name    string
		env     map[string]string
		wantErr bool
		wantTLS SMTPTLSMode
	}{
		{name: "off"},
		{name: "defaults", env: map[string]string{"SMTP_HOST": "smtp.example", "EMAIL_FROM": "ChipIn <signin@example.com>"}, wantTLS: SMTPTLSModeStartTLS},
		{name: "implicit tls default", env: map[string]string{"SMTP_HOST": "smtp.example", "SMTP_PORT": "465", "EMAIL_FROM": "signin@example.com"}, wantTLS: SMTPTLSModeTLS},
		{name: "bad port", env: map[string]string{"SMTP_HOST": "smtp.example", "SMTP_PORT": "0", "EMAIL_FROM": "signin@example.com"}, wantErr: true},
		{name: "bad tls", env: map[string]string{"SMTP_HOST": "smtp.example", "SMTP_TLS": "required", "EMAIL_FROM": "signin@example.com"}, wantErr: true},
		{name: "missing sender", env: map[string]string{"SMTP_HOST": "smtp.example"}, wantErr: true},
		{name: "malformed sender", env: map[string]string{"SMTP_HOST": "smtp.example", "EMAIL_FROM": "nope"}, wantErr: true},
		{name: "partial credentials", env: map[string]string{"SMTP_HOST": "smtp.example", "SMTP_USERNAME": "u", "EMAIL_FROM": "a@example.com"}, wantErr: true},
	}
	keys := []string{"SMTP_HOST", "SMTP_PORT", "SMTP_TLS", "SMTP_USERNAME", "SMTP_PASSWORD", "EMAIL_FROM"}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			for _, key := range keys {
				t.Setenv(key, "")
			}
			for key, value := range tt.env {
				t.Setenv(key, value)
			}
			got, err := loadEmailConfig()
			if (err != nil) != tt.wantErr {
				t.Fatalf("error = %v", err)
			}
			if err == nil && got.tls != tt.wantTLS {
				t.Fatalf("TLS = %q, want %q", got.tls, tt.wantTLS)
			}
		})
	}
}
