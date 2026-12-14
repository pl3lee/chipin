package csvexchange_test

import (
	"fmt"
	"net/http"
	"testing"

	"github.com/google/go-cmp/cmp"
	"github.com/pl3lee/chipin/api/internal/api/apitest"
	csvexchangeapi "github.com/pl3lee/chipin/api/internal/api/csvexchange"
	sharedapi "github.com/pl3lee/chipin/api/internal/api/shared"
	"github.com/pl3lee/chipin/api/internal/domain/expense"
	"github.com/pl3lee/chipin/api/internal/domain/splitwisecsv"
	csvexchangeservice "github.com/pl3lee/chipin/api/internal/service/csvexchange"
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
		Status: http.StatusUnprocessableEntity,
		Title:  "Unprocessable Entity",
		Detail: "A mapped person is no longer available. Review the mapping and try again. Nothing was imported.",
		Key:    sharedapi.ErrorKeyInvalidRequest,
	}, problem))
}

func TestPreviewImportReportsMalformedFile(t *testing.T) {
	t.Parallel()

	authService := newAuth(t)
	service := csvexchangeapi.NewServiceMock(t)
	service.EXPECT().PreviewImport(mock.Anything, mock.Anything).
		Return(csvexchangeservice.ImportPreview{}, fmt.Errorf("line 1: header is [\"nope\"], want Date: %w", splitwisecsv.ErrInvalidHeader))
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
		Status: http.StatusUnprocessableEntity,
		Title:  "Unprocessable Entity",
		Detail: "line 1: header is [\"nope\"], want Date",
		Key:    sharedapi.ErrorKeyInvalidRequest,
	}, problem))
}
