package csvexchange_test

import (
	"fmt"
	"net/http"
	"testing"

	"github.com/google/go-cmp/cmp"
	"github.com/pl3lee/chipin/api/internal/domain/expense"
	"github.com/pl3lee/chipin/api/internal/domain/splitwisecsv"
	csvexchangeservice "github.com/pl3lee/chipin/api/internal/service/csvexchange"
	"github.com/pl3lee/chipin/api/internal/transport/httpapi/apitest"
	csvexchangeapi "github.com/pl3lee/chipin/api/internal/transport/httpapi/csvexchange"
	sharedapi "github.com/pl3lee/chipin/api/internal/transport/httpapi/shared"
	"github.com/stretchr/testify/mock"
	"github.com/stretchr/testify/require"
)

func TestImportReportsMembershipChanged(t *testing.T) {
	t.Parallel()

	authService := newAuth(t)
	service := csvexchangeapi.NewServiceMock(t)
	service.EXPECT().Import(mock.Anything, mock.Anything).
		Return(csvexchangeservice.ImportOutput{}, fmt.Errorf("import expenses: %w", expense.ErrImportMembershipChanged))
	handler := newHandler(t, service, authService)

	body, contentType := multipartBody(t, csvFile, bothRows)
	path := "/v1/groups/" + groupID.String() + "/import"
	resp := apitest.DoRaw(t, handler, http.MethodPost, path, body,
		apitest.WithHeader("Authorization", "Bearer unit-token"),
		apitest.WithHeader("Content-Type", contentType))

	var problem sharedapi.ErrorModel
	require.NoError(t, decodeBody(t, resp, &problem))
	require.Equal(t, http.StatusUnprocessableEntity, resp.StatusCode)
	require.Empty(t, cmp.Diff(sharedapi.ErrorModel{
		Status:   http.StatusUnprocessableEntity,
		Title:    "Unprocessable Entity",
		Detail:   "A mapped person is no longer available.",
		Recovery: "Review the mapping and try again. Nothing was imported.",
		Key:      sharedapi.ErrorKeyInvalidRequest,
	}, problem))
}

func TestImportReportsStaleMapping(t *testing.T) {
	t.Parallel()

	authService := newAuth(t)
	service := csvexchangeapi.NewServiceMock(t)
	service.EXPECT().Import(mock.Anything, mock.Anything).
		Return(csvexchangeservice.ImportOutput{}, fmt.Errorf("%w: column \"Sam Rivera\" maps to a person who is not a current member of this group", csvexchangeservice.ErrPersonNotMember))
	handler := newHandler(t, service, authService)

	body, contentType := multipartBody(t, csvFile, bothRows)
	path := "/v1/groups/" + groupID.String() + "/import"
	resp := apitest.DoRaw(t, handler, http.MethodPost, path, body,
		apitest.WithHeader("Authorization", "Bearer unit-token"),
		apitest.WithHeader("Content-Type", contentType))

	var problem sharedapi.ErrorModel
	require.NoError(t, decodeBody(t, resp, &problem))
	require.Equal(t, http.StatusUnprocessableEntity, resp.StatusCode)
	require.Empty(t, cmp.Diff(sharedapi.ErrorModel{
		Status:   http.StatusUnprocessableEntity,
		Title:    "Unprocessable Entity",
		Detail:   "Column \"Sam Rivera\" maps to a person who is not a current member of this group.",
		Recovery: "Review the mapping and try again. Nothing was imported.",
		Key:      sharedapi.ErrorKeyInvalidRequest,
	}, problem))
}

func TestPreviewImportReportsMalformedFile(t *testing.T) {
	t.Parallel()

	authService := newAuth(t)
	service := csvexchangeapi.NewServiceMock(t)
	service.EXPECT().PreviewImport(mock.Anything, mock.Anything).
		Return(csvexchangeservice.ImportPreview{}, fmt.Errorf("Row 1: header is [\"nope\"], want Date: %w", splitwisecsv.ErrInvalidHeader))
	handler := newHandler(t, service, authService)

	body, contentType := multipartBody(t, "nope", "")
	path := "/v1/groups/" + groupID.String() + "/import/preview"
	resp := apitest.DoRaw(t, handler, http.MethodPost, path, body,
		apitest.WithHeader("Authorization", "Bearer unit-token"),
		apitest.WithHeader("Content-Type", contentType))

	var problem sharedapi.ErrorModel
	require.NoError(t, decodeBody(t, resp, &problem))
	require.Equal(t, http.StatusUnprocessableEntity, resp.StatusCode)
	require.Empty(t, cmp.Diff(sharedapi.ErrorModel{
		Status:   http.StatusUnprocessableEntity,
		Title:    "Unprocessable Entity",
		Detail:   "Row 1: header is [\"nope\"], want Date.",
		Recovery: "Fix the file and choose it again. Nothing was imported.",
		Key:      sharedapi.ErrorKeyInvalidRequest,
	}, problem))
}
