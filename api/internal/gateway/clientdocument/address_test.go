package clientdocument

import (
	"errors"
	"net"
	"testing"
)

func TestIsPublicAddress(t *testing.T) {
	t.Parallel()

	tests := []struct {
		name          string
		address       string
		allowLoopback bool
		want          bool
	}{
		{name: "public ipv4", address: "93.184.216.34", want: true},
		{name: "public ipv6", address: "2606:4700:4700::1111", want: true},
		{name: "loopback refused in production", address: "127.0.0.1", want: false},
		{name: "loopback allowed outside production", address: "127.0.0.1", allowLoopback: true, want: true},
		{name: "ipv6 loopback refused in production", address: "::1", want: false},
		{name: "ipv6 loopback allowed outside production", address: "::1", allowLoopback: true, want: true},
		{name: "mapped loopback refused", address: "::ffff:127.0.0.1", want: false},
		{name: "private class a", address: "10.1.2.3", want: false},
		{name: "private class b", address: "172.16.4.4", want: false},
		{name: "private class c", address: "192.168.1.10", want: false},
		{name: "unique local ipv6", address: "fd00::1", want: false},
		{name: "link local ipv4", address: "169.254.169.254", want: false},
		{name: "link local ipv6", address: "fe80::1", want: false},
		{name: "unspecified ipv4", address: "0.0.0.0", want: false},
		{name: "unspecified ipv6", address: "::", want: false},
		{name: "multicast", address: "224.0.0.1", want: false},
		{name: "carrier grade nat", address: "100.64.5.5", want: false},
	}

	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			t.Parallel()

			ip := net.ParseIP(test.address)
			if ip == nil {
				t.Fatalf("parse %q", test.address)
			}
			if got := IsPublicAddress(ip, test.allowLoopback); got != test.want {
				t.Fatalf("IsPublicAddress(%s, %v) = %v, want %v", test.address, test.allowLoopback, got, test.want)
			}
		})
	}
}

func TestAddressGuard(t *testing.T) {
	t.Parallel()

	guard := addressGuard(false)

	tests := []struct {
		name    string
		address string
		wantErr bool
	}{
		{name: "public", address: "93.184.216.34:443", wantErr: false},
		{name: "loopback", address: "127.0.0.1:443", wantErr: true},
		{name: "private", address: "10.0.0.1:443", wantErr: true},
		{name: "no port", address: "93.184.216.34", wantErr: true},
		{name: "hostname not resolved", address: "example.com:443", wantErr: true},
	}

	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			t.Parallel()

			err := guard("tcp", test.address, nil)
			if got := err != nil; got != test.wantErr {
				t.Fatalf("guard(%q) err = %v, want err = %v", test.address, err, test.wantErr)
			}
			if test.wantErr && !errors.Is(err, ErrBlockedAddress) {
				t.Fatalf("guard(%q) = %v, want ErrBlockedAddress", test.address, err)
			}
		})
	}

	if addressGuard(true)("tcp", "127.0.0.1:8080", nil) != nil {
		t.Fatal("a dev server must be able to fetch a loopback document")
	}
}

func TestCacheAge(t *testing.T) {
	t.Parallel()

	tests := []struct {
		name   string
		header string
		want   string
	}{
		{name: "no header", header: "", want: "5m0s"},
		{name: "below the floor", header: "public, max-age=30", want: "5m0s"},
		{name: "inside the window", header: "max-age=3600", want: "1h0m0s"},
		{name: "above the ceiling", header: "max-age=604800", want: "24h0m0s"},
		{name: "quoted", header: `max-age="600"`, want: "10m0s"},
		{name: "no store", header: "no-store", want: "5m0s"},
		{name: "unparsable", header: "max-age=soon", want: "5m0s"},
	}

	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			t.Parallel()

			if got := cacheAge(test.header).String(); got != test.want {
				t.Fatalf("cacheAge(%q) = %s, want %s", test.header, got, test.want)
			}
		})
	}
}
