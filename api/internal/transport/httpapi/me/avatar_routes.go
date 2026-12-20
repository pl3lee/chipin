package me

import (
	"context"
	"errors"
	"io"
	"net/http"
	"strings"

	"github.com/danielgtaylor/huma/v2"
	"github.com/google/uuid"
	domainavatar "github.com/pl3lee/chipin/api/internal/domain/avatar"
	domainuser "github.com/pl3lee/chipin/api/internal/domain/user"
	"github.com/pl3lee/chipin/api/internal/errlog"
	avatarservice "github.com/pl3lee/chipin/api/internal/service/avatar"
	sharedapi "github.com/pl3lee/chipin/api/internal/transport/httpapi/shared"
)

const avatarCacheControl = "private, max-age=60"

type AvatarService interface {
	SetAvatar(ctx context.Context, input avatarservice.SetAvatarInput) error
	DeleteAvatar(ctx context.Context, input avatarservice.DeleteAvatarInput) error
	OpenAvatar(ctx context.Context, input avatarservice.OpenAvatarInput) (domainavatar.File, error)
}

type AvatarForm struct {
	File huma.FormFile `form:"file"`
}

type PutAvatarInput struct {
	Authorization string `header:"Authorization"`
	RawBody       huma.MultipartFormFiles[AvatarForm]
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

func registerAvatarRoutes(api huma.API, h Handler) {
	putOperation := huma.Operation{
		Method:        http.MethodPut,
		Path:          "/v1/me/avatar",
		DefaultStatus: http.StatusNoContent,
	}
	huma.Register(api, putOperation, h.putAvatar)

	deleteOperation := huma.Operation{
		Method:        http.MethodDelete,
		Path:          "/v1/me/avatar",
		DefaultStatus: http.StatusNoContent,
	}
	huma.Register(api, deleteOperation, h.deleteAvatar)

	huma.Get(api, "/v1/avatars/{id}", h.getAvatar)
}

func (h Handler) putAvatar(ctx context.Context, input *PutAvatarInput) (*PutAvatarOutput, error) {
	authenticated, authErr := sharedapi.AuthenticateMixed(ctx, h.authService, input.Authorization)
	if authErr != nil {
		return nil, authErr
	}
	form := input.RawBody.Data()
	if form == nil || !form.File.IsSet {
		return nil, sharedapi.UnprocessableEntity(sharedapi.ErrorKeyInvalidRequest, "file is required")
	}
	if form.File.Size > domainavatar.MaxBytes {
		return nil, avatarError(ctx, domainavatar.ErrTooLarge)
	}
	data, readErr := io.ReadAll(io.LimitReader(form.File, domainavatar.MaxBytes+1))
	if readErr != nil {
		return nil, sharedapi.UnprocessableEntity(sharedapi.ErrorKeyInvalidRequest, "avatar file could not be read")
	}
	if int64(len(data)) > domainavatar.MaxBytes {
		return nil, avatarError(ctx, domainavatar.ErrTooLarge)
	}
	if setErr := h.avatarService.SetAvatar(ctx, avatarservice.SetAvatarInput{UserID: authenticated.User.ID, Data: data}); setErr != nil {
		return nil, avatarError(ctx, setErr)
	}

	return &PutAvatarOutput{}, nil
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
