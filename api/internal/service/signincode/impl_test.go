package signincode

import (
	"context"
	"errors"
	"testing"

	domainperson "github.com/pl3lee/chipin/api/internal/domain/person"
	domainsignincode "github.com/pl3lee/chipin/api/internal/domain/signincode"
	"github.com/stretchr/testify/mock"
	"github.com/stretchr/testify/require"
)

func TestSendNormalizesIssuesAndMails(t *testing.T) {
	codes, limits, gateway := new(CodeRepositoryMock), new(LimiterMock), new(GatewayMock)
	limits.EXPECT().Allow(mock.Anything, "person@example.com").Return(domainsignincode.LimitAllowed, nil)
	codes.EXPECT().Issue(mock.Anything, "person@example.com", mock.MatchedBy(func(code string) bool { return len(code) == 6 })).Return(nil)
	gateway.EXPECT().SendSignInCode(mock.Anything, "person@example.com", mock.MatchedBy(func(code string) bool { return len(code) == 6 })).Return(nil)
	address, err := NewSignInCodeService(codes, limits, gateway).Send(context.Background(), " Person@Example.com ")
	require.NoError(t, err)
	require.Equal(t, "person@example.com", address)
	codes.AssertExpectations(t)
	limits.AssertExpectations(t)
	gateway.AssertExpectations(t)
}

func TestSendRejectsInvalidMailboxesBeforeDependencies(t *testing.T) {
	for _, email := range []string{"", "foo", "Name <a@b.co>", "a@b.co, c@d.co"} {
		t.Run(email, func(t *testing.T) {
			codes, limits, gateway := new(CodeRepositoryMock), new(LimiterMock), new(GatewayMock)
			_, err := NewSignInCodeService(codes, limits, gateway).Send(context.Background(), email)
			require.ErrorIs(t, err, domainperson.ErrInvalidEmail)
			codes.AssertNotCalled(t, "Issue", mock.Anything, mock.Anything, mock.Anything)
			codes.AssertNotCalled(t, "Verify", mock.Anything, mock.Anything, mock.Anything)
			codes.AssertNotCalled(t, "Delete", mock.Anything, mock.Anything)
			limits.AssertNotCalled(t, "Allow", mock.Anything, mock.Anything)
			gateway.AssertNotCalled(t, "SendSignInCode", mock.Anything, mock.Anything, mock.Anything)
		})
	}
}

func TestSendLimitRefusalAndMailFailure(t *testing.T) {
	t.Run("limit refused", func(t *testing.T) {
		codes, limits, gateway := new(CodeRepositoryMock), new(LimiterMock), new(GatewayMock)
		limits.EXPECT().Allow(mock.Anything, "a@example.com").Return(domainsignincode.LimitRefused, nil)
		_, err := NewSignInCodeService(codes, limits, gateway).Send(context.Background(), "a@example.com")
		require.ErrorIs(t, err, domainsignincode.ErrTooManyAttempts)
		codes.AssertNotCalled(t, "Issue", mock.Anything, mock.Anything, mock.Anything)
		gateway.AssertNotCalled(t, "SendSignInCode", mock.Anything, mock.Anything, mock.Anything)
	})
	t.Run("mail failure deletes code", func(t *testing.T) {
		codes, limits, gateway := new(CodeRepositoryMock), new(LimiterMock), new(GatewayMock)
		limits.EXPECT().Allow(mock.Anything, "a@example.com").Return(domainsignincode.LimitAllowed, nil)
		codes.EXPECT().Issue(mock.Anything, "a@example.com", mock.Anything).Return(nil)
		gateway.EXPECT().SendSignInCode(mock.Anything, "a@example.com", mock.Anything).Return(errors.New("smtp"))
		codes.EXPECT().Delete(mock.Anything, "a@example.com").Return(nil)
		_, err := NewSignInCodeService(codes, limits, gateway).Send(context.Background(), "a@example.com")
		require.ErrorIs(t, err, domainsignincode.ErrUnavailable)
	})
}

func TestCheckNormalizesStripsAndMapsResults(t *testing.T) {
	for _, test := range []struct {
		result domainsignincode.VerifyResult
		want   error
	}{{domainsignincode.VerifyCorrect, nil}, {domainsignincode.VerifyWrong, domainsignincode.ErrInvalidCode}, {domainsignincode.VerifyExpired, domainsignincode.ErrExpired}} {
		codes, limits, gateway := new(CodeRepositoryMock), new(LimiterMock), new(GatewayMock)
		codes.EXPECT().Verify(mock.Anything, "a@example.com", "123456").Return(test.result, nil)
		address, err := NewSignInCodeService(codes, limits, gateway).Check(context.Background(), " A@EXAMPLE.COM ", "12-34 56")
		if test.want != nil {
			require.ErrorIs(t, err, test.want)
		} else {
			require.NoError(t, err)
			require.Equal(t, "a@example.com", address)
		}
	}
}
