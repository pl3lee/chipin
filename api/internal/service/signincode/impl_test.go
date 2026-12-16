package signincode

import (
	"context"
	"errors"
	"testing"

	domainsignincode "github.com/pl3lee/chipin/api/internal/domain/signincode"
	"github.com/stretchr/testify/require"
)

type codesFake struct {
	address, code                  string
	result                         domainsignincode.VerifyResult
	issueErr, verifyErr, deleteErr error
}

func (f *codesFake) Issue(_ context.Context, address, code string) error {
	f.address, f.code = address, code
	return f.issueErr
}
func (f *codesFake) Verify(_ context.Context, address, code string) (domainsignincode.VerifyResult, error) {
	f.address, f.code = address, code
	return f.result, f.verifyErr
}
func (f *codesFake) Delete(context.Context, string) error { return f.deleteErr }

type limiterFake struct {
	result domainsignincode.LimitResult
	err    error
}

func (f limiterFake) Allow(context.Context, string) (domainsignincode.LimitResult, error) {
	return f.result, f.err
}

type mailFake struct {
	err           error
	address, code string
}

func (f *mailFake) SendSignInCode(_ context.Context, address, code string) error {
	f.address, f.code = address, code
	return f.err
}

func TestSendNormalizesIssuesAndMails(t *testing.T) {
	store := &codesFake{}
	mail := &mailFake{}
	service := NewSignInCodeService(store, limiterFake{result: domainsignincode.LimitAllowed}, mail)
	address, err := service.Send(context.Background(), " Person@Example.com ")
	require.NoError(t, err)
	require.Equal(t, "person@example.com", address)
	require.Equal(t, store.address, mail.address)
	require.Equal(t, store.code, mail.code)
	require.Len(t, store.code, 6)
}
func TestSendLimitRefusalAndMailFailure(t *testing.T) {
	store := &codesFake{}
	mail := &mailFake{}
	service := NewSignInCodeService(store, limiterFake{result: domainsignincode.LimitRefused}, mail)
	_, err := service.Send(context.Background(), "a@example.com")
	require.ErrorIs(t, err, domainsignincode.ErrTooManyAttempts)
	require.Empty(t, store.code)
	mail.err = errors.New("smtp")
	service = NewSignInCodeService(store, limiterFake{result: domainsignincode.LimitAllowed}, mail)
	_, err = service.Send(context.Background(), "a@example.com")
	require.ErrorIs(t, err, domainsignincode.ErrUnavailable)
}
func TestCheckNormalizesStripsAndMapsResults(t *testing.T) {
	tests := []struct {
		result domainsignincode.VerifyResult
		want   error
	}{
		{domainsignincode.VerifyCorrect, nil}, {domainsignincode.VerifyWrong, domainsignincode.ErrInvalidCode}, {domainsignincode.VerifyExpired, domainsignincode.ErrExpired},
	}
	for _, test := range tests {
		store := &codesFake{result: test.result}
		service := NewSignInCodeService(store, limiterFake{}, &mailFake{})
		address, err := service.Check(context.Background(), " A@EXAMPLE.COM ", "12-34 56")
		if test.want == nil {
			require.NoError(t, err)
			require.Equal(t, "a@example.com", address)
		} else {
			require.ErrorIs(t, err, test.want)
		}
		require.Equal(t, "123456", store.code)
	}
}
