package me

import (
	"bytes"
	"context"
	"errors"
	"io"
	"mime"
	"mime/multipart"
	"net"
	"net/http"
	"strings"
	"time"

	"github.com/danielgtaylor/huma/v2"
	"github.com/google/uuid"
	domainavatar "github.com/pl3lee/chipin/api/internal/domain/avatar"
	domainuser "github.com/pl3lee/chipin/api/internal/domain/user"
	"github.com/pl3lee/chipin/api/internal/errlog"
	avatarservice "github.com/pl3lee/chipin/api/internal/service/avatar"
	sharedapi "github.com/pl3lee/chipin/api/internal/transport/httpapi/shared"
)

const (
	avatarCacheControl          = "private, max-age=60"
	avatarMaxRequestBytes int64 = 6 << 20
	avatarBodyReadTimeout       = 5 * time.Second
)

var (
	errAvatarMultipartInvalid = errors.New("multipart form is invalid")
	errAvatarMultipleFiles    = errors.New("only one file is allowed")
	errAvatarFileUnreadable   = errors.New("avatar file could not be read")
)

type AvatarService interface {
	SetAvatar(ctx context.Context, input avatarservice.SetAvatarInput) error
	DeleteAvatar(ctx context.Context, input avatarservice.DeleteAvatarInput) error
	OpenAvatar(ctx context.Context, input avatarservice.OpenAvatarInput) (domainavatar.File, error)
}

type PutAvatarInput struct {
	Authorization string `header:"Authorization"`
}

type PutAvatarOutput struct{}

type DeleteAvatarInput struct {
	Authorization string `header:"Authorization"`
}

type DeleteAvatarOutput struct{}

type GetAvatarInput struct {
	Authorization string `header:"Authorization"`
	ID            string `path:"id"`
}

type avatarPutRequestKey struct{}

type avatarPutRequest struct {
	principal   sharedapi.Principal
	body        []byte
	contentType string
	err         error
}

func registerAvatarRoutes(api huma.API, h Handler) {
	putOperation := huma.Operation{
		Method:          http.MethodPut,
		Path:            "/v1/me/avatar",
		DefaultStatus:   http.StatusNoContent,
		Errors:          []int{http.StatusRequestEntityTooLarge, http.StatusRequestTimeout, http.StatusUnprocessableEntity},
		Middlewares:     huma.Middlewares{authenticateAvatarPut(h.authService)},
		RequestBody:     avatarUploadRequestBody(),
		BodyReadTimeout: avatarBodyReadTimeout,
	}
	huma.Register(api, putOperation, h.putAvatar)

	deleteOperation := huma.Operation{
		Method:        http.MethodDelete,
		Path:          "/v1/me/avatar",
		DefaultStatus: http.StatusNoContent,
	}
	huma.Register(api, deleteOperation, h.deleteAvatar)

	huma.Get(api, "/v1/avatars/{id}", h.getAvatar, documentAvatarGetResponse)
}

func avatarUploadRequestBody() *huma.RequestBody {
	return &huma.RequestBody{
		Required: true,
		Content: map[string]*huma.MediaType{
			"multipart/form-data": {
				Schema: &huma.Schema{
					Type: "object",
					Properties: map[string]*huma.Schema{
						"file": {
							Type:            "string",
							Format:          "binary",
							ContentEncoding: "binary",
						},
					},
					Required: []string{"file"},
				},
				Encoding: map[string]*huma.Encoding{
					"file": {ContentType: "application/octet-stream"},
				},
			},
		},
	}
}

func documentAvatarGetResponse(operation *huma.Operation) {
	operation.Responses = map[string]*huma.Response{
		"200": {
			Description: "OK",
			Content: map[string]*huma.MediaType{
				"image/jpeg": {Schema: &huma.Schema{Type: "string", Format: "binary"}},
				"image/png":  {Schema: &huma.Schema{Type: "string", Format: "binary"}},
			},
		},
	}
}

func authenticateAvatarPut(authService sharedapi.AuthService) func(huma.Context, func(huma.Context)) {
	return func(ctx huma.Context, next func(huma.Context)) {
		principal, err := sharedapi.AuthenticateMixed(ctx.Context(), authService, ctx.Header("Authorization"))
		if err != nil {
			next(huma.WithValue(ctx, avatarPutRequestKey{}, avatarPutRequest{err: err}))
			return
		}
		if timeout := ctx.Operation().BodyReadTimeout; timeout > 0 {
			_ = ctx.SetReadDeadline(time.Now().Add(timeout))
		} else if timeout < 0 {
			_ = ctx.SetReadDeadline(time.Time{})
		}
		body, readErr := readAvatarRequestBody(ctx.BodyReader())
		if readErr != nil {
			next(huma.WithValue(ctx, avatarPutRequestKey{}, avatarPutRequest{err: readErr}))
			return
		}
		next(huma.WithValue(ctx, avatarPutRequestKey{}, avatarPutRequest{
			principal:   principal,
			body:        body,
			contentType: ctx.Header("Content-Type"),
		}))
	}
}

func readAvatarRequestBody(reader io.Reader) ([]byte, error) {
	if reader == nil {
		return nil, nil
	}
	body, err := io.ReadAll(io.LimitReader(reader, avatarMaxRequestBytes+1))
	if err != nil {
		timeout := errors.Is(err, context.DeadlineExceeded)
		var netErr net.Error
		if errors.As(err, &netErr) && netErr.Timeout() {
			timeout = true
		}
		if timeout {
			return nil, sharedapi.RequestTimeout(sharedapi.ErrorKeyInvalidRequest, "request body read timeout")
		}
		return nil, sharedapi.UnprocessableEntity(sharedapi.ErrorKeyInvalidRequest, "avatar file could not be read")
	}
	if int64(len(body)) > avatarMaxRequestBytes {
		return nil, sharedapi.RequestEntityTooLarge(sharedapi.ErrorKeyInvalidRequest, "avatar request must be 6 MiB or smaller")
	}

	return body, nil
}

func (h Handler) putAvatar(ctx context.Context, input *PutAvatarInput) (*PutAvatarOutput, error) {
	request, ok := ctx.Value(avatarPutRequestKey{}).(avatarPutRequest)
	if !ok {
		return nil, sharedapi.InternalError(ctx, errors.New("avatar request context is missing"))
	}
	if request.err != nil {
		return nil, request.err
	}
	data, present, parseErr := avatarUploadData(request.contentType, request.body)
	if parseErr != nil {
		if errors.Is(parseErr, domainavatar.ErrTooLarge) {
			return nil, avatarError(ctx, parseErr)
		}
		return nil, sharedapi.UnprocessableEntity(sharedapi.ErrorKeyInvalidRequest, parseErr.Error())
	}
	if !present {
		return nil, sharedapi.UnprocessableEntity(sharedapi.ErrorKeyInvalidRequest, "file is required")
	}
	if setErr := h.avatarService.SetAvatar(ctx, avatarservice.SetAvatarInput{UserID: request.principal.User.ID, Data: data}); setErr != nil {
		return nil, avatarError(ctx, setErr)
	}

	return &PutAvatarOutput{}, nil
}

func avatarUploadData(contentType string, body []byte) ([]byte, bool, error) {
	mediaType, params, err := mime.ParseMediaType(contentType)
	if err != nil || mediaType != "multipart/form-data" || params["boundary"] == "" {
		return nil, false, errAvatarMultipartInvalid
	}
	reader := multipart.NewReader(bytes.NewReader(body), params["boundary"])
	var (
		data  []byte
		found bool
	)
	for {
		part, nextErr := reader.NextPart()
		if errors.Is(nextErr, io.EOF) {
			break
		}
		if nextErr != nil {
			return nil, false, errAvatarMultipartInvalid
		}
		if part.FormName() != "file" || part.FileName() == "" {
			if closeErr := part.Close(); closeErr != nil {
				return nil, false, errAvatarFileUnreadable
			}
			continue
		}
		if found {
			_ = part.Close()
			return nil, false, errAvatarMultipleFiles
		}
		fileData, readErr := io.ReadAll(io.LimitReader(part, domainavatar.MaxBytes+1))
		closeErr := part.Close()
		if readErr != nil || closeErr != nil {
			return nil, false, errAvatarFileUnreadable
		}
		if int64(len(fileData)) > domainavatar.MaxBytes {
			return nil, false, domainavatar.ErrTooLarge
		}
		found = true
		data = fileData
	}
	if !found {
		return nil, false, nil
	}

	return data, true, nil
}

func (h Handler) deleteAvatar(ctx context.Context, input *DeleteAvatarInput) (*DeleteAvatarOutput, error) {
	authenticated, authErr := sharedapi.AuthenticateMixed(ctx, h.authService, input.Authorization)
	if authErr != nil {
		return nil, authErr
	}
	if deleteErr := h.avatarService.DeleteAvatar(ctx, avatarservice.DeleteAvatarInput{UserID: authenticated.User.ID}); deleteErr != nil {
		return nil, avatarError(ctx, deleteErr)
	}

	return &DeleteAvatarOutput{}, nil
}

func (h Handler) getAvatar(ctx context.Context, input *GetAvatarInput) (*huma.StreamResponse, error) {
	if _, authErr := sharedapi.AuthenticateMixed(ctx, h.authService, input.Authorization); authErr != nil {
		return nil, authErr
	}
	avatarID, parseErr := uuid.Parse(strings.TrimSpace(input.ID))
	if parseErr != nil || avatarID == uuid.Nil {
		return nil, sharedapi.NotFound(sharedapi.ErrorKeyNotFound, "avatar not found")
	}
	file, openErr := h.avatarService.OpenAvatar(ctx, avatarservice.OpenAvatarInput{AvatarID: avatarID})
	if openErr != nil {
		return nil, avatarError(ctx, openErr)
	}

	return &huma.StreamResponse{Body: func(humaContext huma.Context) {
		defer func() { _ = file.Reader.Close() }()
		humaContext.SetHeader("Content-Type", file.ContentType)
		humaContext.SetHeader("Cache-Control", avatarCacheControl)
		if _, copyErr := io.Copy(humaContext.BodyWriter(), file.Reader); copyErr != nil {
			errlog.LogInternalError(humaContext.Context(), copyErr)
		}
	}}, nil
}

func avatarError(ctx context.Context, err error) error {
	switch {
	case errors.Is(err, domainavatar.ErrEmpty):
		return sharedapi.UnprocessableEntity(sharedapi.ErrorKeyInvalidRequest, "avatar file is empty")
	case errors.Is(err, domainavatar.ErrTooLarge):
		return sharedapi.UnprocessableEntity(sharedapi.ErrorKeyInvalidRequest, "avatar must be 5 MiB or smaller")
	case errors.Is(err, domainavatar.ErrUnsupported):
		return sharedapi.UnprocessableEntity(sharedapi.ErrorKeyInvalidRequest, "avatar must be a JPEG or PNG image")
	case errors.Is(err, domainavatar.ErrTooManyPixels):
		return sharedapi.UnprocessableEntity(sharedapi.ErrorKeyInvalidRequest, "avatar must be 16 megapixels or smaller")
	case errors.Is(err, domainavatar.ErrNotFound):
		return sharedapi.NotFound(sharedapi.ErrorKeyNotFound, "avatar not found")
	case errors.Is(err, domainuser.ErrUserNotFound):
		return sharedapi.Unauthorized(sharedapi.ErrorKeyInvalidSession, "invalid session")
	default:
		return sharedapi.InternalError(ctx, err)
	}
}
