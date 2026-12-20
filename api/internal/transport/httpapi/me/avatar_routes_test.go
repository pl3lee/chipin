package me_test

import (
	"bytes"
	"encoding/json"
	"errors"
	"image/color"
	"io"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/danielgtaylor/huma/v2"
	"github.com/google/go-cmp/cmp"
	"github.com/google/uuid"
	domainavatar "github.com/pl3lee/chipin/api/internal/domain/avatar"
	domainuser "github.com/pl3lee/chipin/api/internal/domain/user"
	authservice "github.com/pl3lee/chipin/api/internal/service/auth"
	avatarservice "github.com/pl3lee/chipin/api/internal/service/avatar"
	"github.com/pl3lee/chipin/api/internal/transport/httpapi/apitest"
	meapi "github.com/pl3lee/chipin/api/internal/transport/httpapi/me"
	sharedapi "github.com/pl3lee/chipin/api/internal/transport/httpapi/shared"
	"github.com/stretchr/testify/mock"
	"github.com/stretchr/testify/require"
)

func newMeAvatarHandler(t *testing.T, authService sharedapi.AuthService, avatarService meapi.AvatarService) http.Handler {
	t.Helper()

	return apitest.NewHumaHandler(func(api huma.API) {
		meapi.RegisterRoutes(api, authService, nil, avatarService)
	})
}

func TestMeRoutes_PutAvatarUploadsImage(t *testing.T) {
	t.Parallel()

	userID := uuid.MustParse("0195df03-b401-7000-8000-000000007001")
	authSvc := sharedapi.NewAuthServiceMock(t)
	authSvc.EXPECT().Authenticate(mock.Anything, authservice.AuthenticateInput{SessionToken: "unit-token"}).
		Return(authservice.AuthenticateOutput{User: domainuser.User{ID: userID}}, nil)
	avatarSvc := meapi.NewAvatarServiceMock(t)
	png := avatarTestPNG(t, 2, 2, color.RGBA{R: 20, G: 100, B: 200, A: 255})
	avatarSvc.EXPECT().SetAvatar(mock.Anything, avatarservice.SetAvatarInput{UserID: userID, Data: png}).Return(nil)

	handler := newMeAvatarHandler(t, authSvc, avatarSvc)
	payload, contentType := avatarTestMultipart(t, "file", "photo.png", png)
	resp := apitest.DoRaw(t, handler, http.MethodPut, "/v1/me/avatar", payload,
		apitest.WithHeader("Authorization", "Bearer unit-token"),
		apitest.WithHeader("Content-Type", contentType))
	apitest.AssertStatus(t, resp, http.StatusNoContent)
}

func TestMeRoutes_PutAvatarRejectsMissingFile(t *testing.T) {
	t.Parallel()

	userID := uuid.MustParse("0195df03-b401-7000-8000-000000007002")
	authSvc := sharedapi.NewAuthServiceMock(t)
	authSvc.EXPECT().Authenticate(mock.Anything, authservice.AuthenticateInput{SessionToken: "unit-token"}).
		Return(authservice.AuthenticateOutput{User: domainuser.User{ID: userID}}, nil)
	handler := newMeAvatarHandler(t, authSvc, meapi.NewAvatarServiceMock(t))
	payload, contentType := avatarTestMultipartWithoutFile(t)

	resp := apitest.DoRaw(t, handler, http.MethodPut, "/v1/me/avatar", payload,
		apitest.WithHeader("Authorization", "Bearer unit-token"),
		apitest.WithHeader("Content-Type", contentType))
	require.Equal(t, http.StatusUnprocessableEntity, resp.StatusCode)
	body := apitest.DecodeJSON[sharedapi.ErrorModel](t, resp)
	require.Empty(t, cmp.Diff(sharedapi.ErrorModel{
		Status: http.StatusUnprocessableEntity,
		Title:  "Unprocessable Entity",
		Detail: "file is required",
		Key:    sharedapi.ErrorKeyInvalidRequest,
	}, body))
}

func TestMeRoutes_PutAvatarRejectsOversizedFile(t *testing.T) {
	t.Parallel()

	userID := uuid.MustParse("0195df03-b401-7000-8000-000000007003")
	authSvc := sharedapi.NewAuthServiceMock(t)
	authSvc.EXPECT().Authenticate(mock.Anything, authservice.AuthenticateInput{SessionToken: "unit-token"}).
		Return(authservice.AuthenticateOutput{User: domainuser.User{ID: userID}}, nil)
	handler := newMeAvatarHandler(t, authSvc, meapi.NewAvatarServiceMock(t))
	payload, contentType := avatarTestMultipart(t, "file", "large.png", bytes.Repeat([]byte{0x89}, int(domainavatar.MaxBytes)+1))

	resp := apitest.DoRaw(t, handler, http.MethodPut, "/v1/me/avatar", payload,
		apitest.WithHeader("Authorization", "Bearer unit-token"),
		apitest.WithHeader("Content-Type", contentType))
	require.Equal(t, http.StatusUnprocessableEntity, resp.StatusCode)
	body := apitest.DecodeJSON[sharedapi.ErrorModel](t, resp)
	require.Empty(t, cmp.Diff(sharedapi.ErrorModel{
		Status: http.StatusUnprocessableEntity,
		Title:  "Unprocessable Entity",
		Detail: "avatar must be 5 MiB or smaller",
		Key:    sharedapi.ErrorKeyInvalidRequest,
	}, body))
}

type avatarFailOnReadBody struct {
	read bool
}

func (b *avatarFailOnReadBody) Read([]byte) (int, error) {
	b.read = true
	return 0, errors.New("request body must not be read before authentication")
}

func TestMeRoutes_PutAvatarAuthenticatesBeforeReadingBody(t *testing.T) {
	t.Parallel()

	handler := newMeAvatarHandler(t, sharedapi.NewAuthServiceMock(t), meapi.NewAvatarServiceMock(t))
	body := &avatarFailOnReadBody{}
	req := httptest.NewRequest(http.MethodPut, "/v1/me/avatar", body)
	req.Header.Set("Content-Type", "multipart/form-data; boundary=avatar")
	rec := httptest.NewRecorder()

	handler.ServeHTTP(rec, req)

	require.Equal(t, http.StatusUnauthorized, rec.Code)
	require.False(t, body.read, "unauthorized PUT must stop before reading the body")
	var problem sharedapi.ErrorModel
	require.NoError(t, json.Unmarshal(rec.Body.Bytes(), &problem))
	require.Empty(t, cmp.Diff(sharedapi.ErrorModel{
		Status: http.StatusUnauthorized,
		Title:  "Unauthorized",
		Detail: "missing credentials",
		Key:    sharedapi.ErrorKeyMissingCredentials,
	}, problem))
}

type avatarTimeoutError struct{}

func (avatarTimeoutError) Error() string   { return "i/o timeout" }
func (avatarTimeoutError) Timeout() bool   { return true }
func (avatarTimeoutError) Temporary() bool { return true }

type avatarTimeoutBody struct{}

func (avatarTimeoutBody) Read([]byte) (int, error) {
	return 0, avatarTimeoutError{}
}

type avatarDeadlineRecorder struct {
	*httptest.ResponseRecorder
	deadlineSet bool
	deadline    time.Time
}

func (r *avatarDeadlineRecorder) SetReadDeadline(deadline time.Time) error {
	r.deadlineSet = true
	r.deadline = deadline

	return nil
}

func TestMeRoutes_PutAvatarReadTimeoutReturnsRequestTimeout(t *testing.T) {
	t.Parallel()

	userID := uuid.MustParse("0195df03-b401-7000-8000-00000000700e")
	authSvc := sharedapi.NewAuthServiceMock(t)
	authSvc.EXPECT().Authenticate(mock.Anything, authservice.AuthenticateInput{SessionToken: "unit-token"}).
		Return(authservice.AuthenticateOutput{User: domainuser.User{ID: userID}}, nil).Once()
	handler := newMeAvatarHandler(t, authSvc, meapi.NewAvatarServiceMock(t))
	req := httptest.NewRequest(http.MethodPut, "/v1/me/avatar", avatarTimeoutBody{})
	req.Header.Set("Authorization", "Bearer unit-token")
	req.Header.Set("Content-Type", "multipart/form-data; boundary=avatar")
	rec := &avatarDeadlineRecorder{ResponseRecorder: httptest.NewRecorder()}
	started := time.Now()

	handler.ServeHTTP(rec, req)

	require.Equal(t, http.StatusRequestTimeout, rec.Code)
	var problem sharedapi.ErrorModel
	require.NoError(t, json.Unmarshal(rec.Body.Bytes(), &problem))
	require.Empty(t, cmp.Diff(sharedapi.ErrorModel{
		Status: http.StatusRequestTimeout,
		Title:  "Request Timeout",
		Detail: "request body read timeout",
		Key:    sharedapi.ErrorKeyInvalidRequest,
	}, problem))
	require.True(t, rec.deadlineSet, "authenticated PUT sets a body read deadline")
	require.WithinDuration(t, started.Add(5*time.Second), rec.deadline, time.Second)
}

func TestMeRoutes_PutAvatarRejectsMultipartEnvelopeOverSixMiB(t *testing.T) {
	t.Parallel()

	userID := uuid.MustParse("0195df03-b401-7000-8000-00000000700d")
	authSvc := sharedapi.NewAuthServiceMock(t)
	authSvc.EXPECT().Authenticate(mock.Anything, authservice.AuthenticateInput{SessionToken: "unit-token"}).
		Return(authservice.AuthenticateOutput{User: domainuser.User{ID: userID}}, nil).Once()
	handler := newMeAvatarHandler(t, authSvc, meapi.NewAvatarServiceMock(t))
	payload, contentType := avatarTestMultipartWithExactSize(t, (6<<20)+1, "file", "photo.png", []byte("image"))

	resp := apitest.DoRaw(t, handler, http.MethodPut, "/v1/me/avatar", payload,
		apitest.WithHeader("Authorization", "Bearer unit-token"),
		apitest.WithHeader("Content-Type", contentType))
	require.Equal(t, http.StatusRequestEntityTooLarge, resp.StatusCode)
	body := apitest.DecodeJSON[sharedapi.ErrorModel](t, resp)
	require.Empty(t, cmp.Diff(sharedapi.ErrorModel{
		Status: http.StatusRequestEntityTooLarge,
		Title:  "Request Entity Too Large",
		Detail: "avatar request must be 6 MiB or smaller",
		Key:    sharedapi.ErrorKeyInvalidRequest,
	}, body))
}

func TestMeRoutes_PutAvatarMapsInvalidImageErrors(t *testing.T) {
	t.Parallel()

	tests := []struct {
		name   string
		err    error
		detail string
	}{
		{name: "empty", err: domainavatar.ErrEmpty, detail: "avatar file is empty"},
		{name: "too large", err: domainavatar.ErrTooLarge, detail: "avatar must be 5 MiB or smaller"},
		{name: "unsupported", err: domainavatar.ErrUnsupported, detail: "avatar must be a JPEG or PNG image"},
		{name: "too many pixels", err: domainavatar.ErrTooManyPixels, detail: "avatar must be 16 megapixels or smaller"},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()

			userID := uuid.MustParse("0195df03-b401-7000-8000-000000007004")
			authSvc := sharedapi.NewAuthServiceMock(t)
			authSvc.EXPECT().Authenticate(mock.Anything, authservice.AuthenticateInput{SessionToken: "unit-token"}).
				Return(authservice.AuthenticateOutput{User: domainuser.User{ID: userID}}, nil)
			avatarSvc := meapi.NewAvatarServiceMock(t)
			avatarSvc.EXPECT().SetAvatar(mock.Anything, mock.Anything).Return(tt.err)
			handler := newMeAvatarHandler(t, authSvc, avatarSvc)
			payload, contentType := avatarTestMultipart(t, "file", "photo.png", []byte("not an image"))

			resp := apitest.DoRaw(t, handler, http.MethodPut, "/v1/me/avatar", payload,
				apitest.WithHeader("Authorization", "Bearer unit-token"),
				apitest.WithHeader("Content-Type", contentType))
			require.Equal(t, http.StatusUnprocessableEntity, resp.StatusCode)
			body := apitest.DecodeJSON[sharedapi.ErrorModel](t, resp)
			require.Empty(t, cmp.Diff(sharedapi.ErrorModel{
				Status: http.StatusUnprocessableEntity,
				Title:  "Unprocessable Entity",
				Detail: tt.detail,
				Key:    sharedapi.ErrorKeyInvalidRequest,
			}, body))
		})
	}
}

func TestMeRoutes_PutAvatarRejectsADeletedPerson(t *testing.T) {
	t.Parallel()

	userID := uuid.MustParse("0195df03-b401-7000-8000-000000007005")
	authSvc := sharedapi.NewAuthServiceMock(t)
	authSvc.EXPECT().Authenticate(mock.Anything, authservice.AuthenticateInput{SessionToken: "unit-token"}).
		Return(authservice.AuthenticateOutput{User: domainuser.User{ID: userID}}, nil)
	avatarSvc := meapi.NewAvatarServiceMock(t)
	avatarSvc.EXPECT().SetAvatar(mock.Anything, mock.Anything).Return(domainuser.ErrUserNotFound)
	handler := newMeAvatarHandler(t, authSvc, avatarSvc)
	payload, contentType := avatarTestMultipart(t, "file", "photo.png", []byte("image"))

	resp := apitest.DoRaw(t, handler, http.MethodPut, "/v1/me/avatar", payload,
		apitest.WithHeader("Authorization", "Bearer unit-token"),
		apitest.WithHeader("Content-Type", contentType))
	require.Equal(t, http.StatusUnauthorized, resp.StatusCode)
	body := apitest.DecodeJSON[sharedapi.ErrorModel](t, resp)
	require.Empty(t, cmp.Diff(sharedapi.ErrorModel{
		Status: http.StatusUnauthorized,
		Title:  "Unauthorized",
		Detail: "invalid session",
		Key:    sharedapi.ErrorKeyInvalidSession,
	}, body))
}

func TestMeRoutes_DeleteAvatarClearsPhoto(t *testing.T) {
	t.Parallel()

	userID := uuid.MustParse("0195df03-b401-7000-8000-000000007006")
	authSvc := sharedapi.NewAuthServiceMock(t)
	authSvc.EXPECT().Authenticate(mock.Anything, authservice.AuthenticateInput{SessionToken: "unit-token"}).
		Return(authservice.AuthenticateOutput{User: domainuser.User{ID: userID}}, nil)
	avatarSvc := meapi.NewAvatarServiceMock(t)
	avatarSvc.EXPECT().DeleteAvatar(mock.Anything, avatarservice.DeleteAvatarInput{UserID: userID}).Return(nil)
	handler := newMeAvatarHandler(t, authSvc, avatarSvc)

	resp := apitest.DoRaw(t, handler, http.MethodDelete, "/v1/me/avatar", nil, apitest.WithHeader("Authorization", "Bearer unit-token"))
	apitest.AssertStatus(t, resp, http.StatusNoContent)
}

func TestMeRoutes_GetAvatarStreamsCurrentPhoto(t *testing.T) {
	t.Parallel()

	userID := uuid.MustParse("0195df03-b401-7000-8000-000000007007")
	avatarID := uuid.MustParse("0195df03-b401-7000-8000-000000007008")
	authSvc := sharedapi.NewAuthServiceMock(t)
	authSvc.EXPECT().Authenticate(mock.Anything, authservice.AuthenticateInput{SessionToken: "unit-token"}).
		Return(authservice.AuthenticateOutput{User: domainuser.User{ID: userID}}, nil)
	avatarSvc := meapi.NewAvatarServiceMock(t)
	avatarSvc.EXPECT().OpenAvatar(mock.Anything, avatarservice.OpenAvatarInput{AvatarID: avatarID}).
		Return(domainavatar.File{ContentType: "image/png", Reader: io.NopCloser(bytes.NewReader([]byte("png-bytes")))}, nil)
	handler := newMeAvatarHandler(t, authSvc, avatarSvc)

	resp := apitest.DoRaw(t, handler, http.MethodGet, "/v1/avatars/"+avatarID.String(), nil, apitest.WithHeader("Authorization", "Bearer unit-token"))
	defer func() { require.NoError(t, resp.Body.Close()) }()
	require.Equal(t, http.StatusOK, resp.StatusCode)
	require.Equal(t, "image/png", resp.Header.Get("Content-Type"))
	require.Equal(t, "private, max-age=60", resp.Header.Get("Cache-Control"))
	data, err := io.ReadAll(resp.Body)
	require.NoError(t, err)
	require.Equal(t, []byte("png-bytes"), data)
}

func TestMeRoutes_GetAvatarInvalidIDIsNotFound(t *testing.T) {
	t.Parallel()

	userID := uuid.MustParse("0195df03-b401-7000-8000-000000007009")
	authSvc := sharedapi.NewAuthServiceMock(t)
	authSvc.EXPECT().Authenticate(mock.Anything, authservice.AuthenticateInput{SessionToken: "unit-token"}).
		Return(authservice.AuthenticateOutput{User: domainuser.User{ID: userID}}, nil)
	handler := newMeAvatarHandler(t, authSvc, meapi.NewAvatarServiceMock(t))

	resp := apitest.DoRaw(t, handler, http.MethodGet, "/v1/avatars/not-a-uuid", nil, apitest.WithHeader("Authorization", "Bearer unit-token"))
	require.Equal(t, http.StatusNotFound, resp.StatusCode)
	body := apitest.DecodeJSON[sharedapi.ErrorModel](t, resp)
	require.Empty(t, cmp.Diff(sharedapi.ErrorModel{
		Status: http.StatusNotFound,
		Title:  "Not Found",
		Detail: "avatar not found",
		Key:    sharedapi.ErrorKeyNotFound,
	}, body))
}

func TestMeRoutes_GetAvatarMapsMissingPhotoToNotFound(t *testing.T) {
	t.Parallel()

	userID := uuid.MustParse("0195df03-b401-7000-8000-00000000700a")
	avatarID := uuid.MustParse("0195df03-b401-7000-8000-00000000700b")
	authSvc := sharedapi.NewAuthServiceMock(t)
	authSvc.EXPECT().Authenticate(mock.Anything, authservice.AuthenticateInput{SessionToken: "unit-token"}).
		Return(authservice.AuthenticateOutput{User: domainuser.User{ID: userID}}, nil)
	avatarSvc := meapi.NewAvatarServiceMock(t)
	avatarSvc.EXPECT().OpenAvatar(mock.Anything, avatarservice.OpenAvatarInput{AvatarID: avatarID}).
		Return(domainavatar.File{}, domainavatar.ErrNotFound)
	handler := newMeAvatarHandler(t, authSvc, avatarSvc)

	resp := apitest.DoRaw(t, handler, http.MethodGet, "/v1/avatars/"+avatarID.String(), nil, apitest.WithHeader("Authorization", "Bearer unit-token"))
	require.Equal(t, http.StatusNotFound, resp.StatusCode)
	body := apitest.DecodeJSON[sharedapi.ErrorModel](t, resp)
	require.Empty(t, cmp.Diff(sharedapi.ErrorModel{
		Status: http.StatusNotFound,
		Title:  "Not Found",
		Detail: "avatar not found",
		Key:    sharedapi.ErrorKeyNotFound,
	}, body))
}

func TestMeRoutes_AvatarRoutesRequireCredentials(t *testing.T) {
	t.Parallel()

	authSvc := sharedapi.NewAuthServiceMock(t)
	handler := newMeAvatarHandler(t, authSvc, meapi.NewAvatarServiceMock(t))

	payload, contentType := avatarTestMultipart(t, "file", "photo.png", []byte("image"))
	resp := apitest.DoRaw(t, handler, http.MethodPut, "/v1/me/avatar", payload, apitest.WithHeader("Content-Type", contentType))
	apitest.AssertStatus(t, resp, http.StatusUnauthorized)

	resp = apitest.DoRaw(t, handler, http.MethodDelete, "/v1/me/avatar", nil)
	apitest.AssertStatus(t, resp, http.StatusUnauthorized)

	resp = apitest.DoRaw(t, handler, http.MethodGet, "/v1/avatars/0195df03-b401-7000-8000-00000000700c", nil)
	apitest.AssertStatus(t, resp, http.StatusUnauthorized)
}
