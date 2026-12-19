package csvexchange_test

import (
	"bytes"
	"encoding/json"
	"io"
	"mime/multipart"
	"net/http"
	"testing"

	"github.com/danielgtaylor/huma/v2"
	"github.com/google/go-cmp/cmp"
	"github.com/google/uuid"
	domaingroup "github.com/pl3lee/chipin/api/internal/domain/group"
	domainuser "github.com/pl3lee/chipin/api/internal/domain/user"
	authservice "github.com/pl3lee/chipin/api/internal/service/auth"
	csvexchangeservice "github.com/pl3lee/chipin/api/internal/service/csvexchange"
	"github.com/pl3lee/chipin/api/internal/transport/httpapi/apitest"
	csvexchangeapi "github.com/pl3lee/chipin/api/internal/transport/httpapi/csvexchange"
	sharedapi "github.com/pl3lee/chipin/api/internal/transport/httpapi/shared"
	"github.com/stretchr/testify/mock"
	"github.com/stretchr/testify/require"
)

var (
	alex    = domainuser.User{ID: uuid.MustParse("0195df03-b401-7000-8000-00000000c001"), Name: "Alex Rivera", Email: "alex@example.com", HasIdentity: true}
	groupID = uuid.MustParse("0195df03-b401-7000-8000-00000000c002")
)

const (
	csvFile   = "Date,Description,Category,Cost,Currency,Alex Rivera,Jordan Blake\n" + "2026-09-02,Dinner,Dining out,60.00,EUR,40.00,-20.00\n"
	bothRows  = `[{"column":"Alex Rivera","person_id":"0195df03-b401-7000-8000-00000000c001"},{"column":"Jordan Blake","create_placeholder_name":"Jordan Blake"}]`
	csvHeader = "Date,Description,Category,Cost,Currency,Alex Rivera\n"
)

func newHandler(t *testing.T, service csvexchangeapi.Service, authService sharedapi.AuthService) http.Handler {
	t.Helper()

	return apitest.NewHumaHandler(func(api huma.API) {
		csvexchangeapi.RegisterRoutes(api, service, authService)
	})
}

func newAuth(t *testing.T) *sharedapi.AuthServiceMock {
	t.Helper()

	authService := sharedapi.NewAuthServiceMock(t)
	authService.EXPECT().Authenticate(mock.Anything, authservice.AuthenticateInput{SessionToken: "unit-token"}).
		Return(authservice.AuthenticateOutput{User: alex}, nil)

	return authService
}

func multipartBody(t *testing.T, file string, mapping string) (io.Reader, string) {
	t.Helper()

	var body bytes.Buffer
	writer := multipart.NewWriter(&body)
	part, err := writer.CreateFormFile("file", "splitwise.csv")
	require.NoError(t, err)
	_, err = part.Write([]byte(file))
	require.NoError(t, err)
	if mapping != "" {
		require.NoError(t, writer.WriteField("mapping", mapping))
	}
	require.NoError(t, writer.Close())

	return &body, writer.FormDataContentType()
}

func decodeBody(t *testing.T, resp *http.Response, out any) error {
	t.Helper()

	defer func() { require.NoError(t, resp.Body.Close()) }()

	return json.NewDecoder(resp.Body).Decode(out)
}

func TestExportExpenses(t *testing.T) {
	t.Parallel()

	authService := newAuth(t)
	service := csvexchangeapi.NewServiceMock(t)
	service.EXPECT().Export(mock.Anything, csvexchangeservice.ExportInput{Actor: alex, GroupID: groupID}).
		Return(csvexchangeservice.ExportOutput{
			Filename: "chipin-lisbon-trip-2026-11-26.csv",
			Content:  []byte(csvHeader),
		}, nil)
	handler := newHandler(t, service, authService)

	resp := apitest.DoRaw(t, handler, http.MethodGet, "/v1/export/expenses.csv?group_id="+groupID.String(), nil,
		apitest.WithHeader("Authorization", "Bearer unit-token"))
	defer func() { require.NoError(t, resp.Body.Close()) }()
	body, err := io.ReadAll(resp.Body)
	require.NoError(t, err)

	require.Equal(t, http.StatusOK, resp.StatusCode)
	require.Empty(t, cmp.Diff("text/csv; charset=utf-8", resp.Header.Get("Content-Type")))
	require.Empty(t, cmp.Diff("attachment; filename=\"chipin-lisbon-trip-2026-11-26.csv\"", resp.Header.Get("Content-Disposition")))
	require.Empty(t, cmp.Diff(csvHeader, string(body)))
}

func TestExportExpensesWithoutGroup(t *testing.T) {
	t.Parallel()

	authService := newAuth(t)
	service := csvexchangeapi.NewServiceMock(t)
	service.EXPECT().Export(mock.Anything, csvexchangeservice.ExportInput{Actor: alex}).
		Return(csvexchangeservice.ExportOutput{
			Filename: "chipin-all-2026-11-26.csv",
			Content:  []byte(csvHeader),
		}, nil)
	handler := newHandler(t, service, authService)

	resp := apitest.DoRaw(t, handler, http.MethodGet, "/v1/export/expenses.csv", nil,
		apitest.WithHeader("Authorization", "Bearer unit-token"))
	apitest.AssertStatus(t, resp, http.StatusOK)
	require.Empty(t, cmp.Diff("attachment; filename=\"chipin-all-2026-11-26.csv\"", resp.Header.Get("Content-Disposition")))
}

func TestExportExpensesGroupNotFound(t *testing.T) {
	t.Parallel()

	authService := newAuth(t)
	service := csvexchangeapi.NewServiceMock(t)
	service.EXPECT().Export(mock.Anything, mock.Anything).Return(csvexchangeservice.ExportOutput{}, domaingroup.ErrGroupNotFound)
	handler := newHandler(t, service, authService)

	var body sharedapi.ErrorModel
	resp := apitest.DoJSON(t, handler, http.MethodGet, "/v1/export/expenses.csv?group_id="+groupID.String(), nil, &body,
		apitest.WithHeader("Authorization", "Bearer unit-token"))
	require.Equal(t, http.StatusNotFound, resp.StatusCode)
	require.Empty(t, cmp.Diff(sharedapi.ErrorModel{
		Status: http.StatusNotFound,
		Title:  "Not Found",
		Detail: "group not found",
		Key:    sharedapi.ErrorKeyNotFound,
	}, body))
}

func TestPreviewImport(t *testing.T) {
	t.Parallel()

	authService := newAuth(t)
	service := csvexchangeapi.NewServiceMock(t)
	service.EXPECT().PreviewImport(mock.Anything, mock.MatchedBy(func(input csvexchangeservice.PreviewImportInput) bool {
		content, err := io.ReadAll(input.File)
		if err != nil {
			t.Errorf("read uploaded file: %v", err)
			return false
		}

		return input.Actor.ID == alex.ID && input.GroupID == groupID && string(content) == csvFile
	})).Return(csvexchangeservice.ImportPreview{
		PeopleColumns: []string{"Alex Rivera", "Jordan Blake"},
		RowCount:      1,
		PaymentCount:  0,
		Currencies:    []string{"EUR"},
		SuggestedMapping: []csvexchangeservice.SuggestedMapping{
			{Column: "Alex Rivera", PersonID: alex.ID},
			{Column: "Jordan Blake"},
		},
	}, nil)
	handler := newHandler(t, service, authService)

	body, contentType := multipartBody(t, csvFile, "")
	path := "/v1/groups/" + groupID.String() + "/import/preview"
	resp := apitest.DoRaw(t, handler, http.MethodPost, path, body,
		apitest.WithHeader("Authorization", "Bearer unit-token"),
		apitest.WithHeader("Content-Type", contentType))

	var preview csvexchangeapi.ImportPreviewBody
	require.NoError(t, decodeBody(t, resp, &preview))
	personID := alex.ID.String()
	require.Equal(t, http.StatusOK, resp.StatusCode)
	require.Empty(t, cmp.Diff(csvexchangeapi.ImportPreviewBody{
		PeopleColumns: []string{"Alex Rivera", "Jordan Blake"},
		RowCount:      1,
		PaymentCount:  0,
		Currencies:    []string{"EUR"},
		SuggestedMapping: []csvexchangeapi.SuggestedMappingBody{
			{Column: "Alex Rivera", PersonID: &personID},
			{Column: "Jordan Blake"},
		},
		SampleRows: []csvexchangeapi.ImportPreviewRowBody{},
	}, preview))
}

func TestPreviewImportRejectsMissingFile(t *testing.T) {
	t.Parallel()

	authService := newAuth(t)
	service := csvexchangeapi.NewServiceMock(t)
	handler := newHandler(t, service, authService)

	var body bytes.Buffer
	writer := multipart.NewWriter(&body)
	require.NoError(t, writer.WriteField("mapping", "[]"))
	require.NoError(t, writer.Close())

	path := "/v1/groups/" + groupID.String() + "/import/preview"
	resp := apitest.DoRaw(t, handler, http.MethodPost, path, &body,
		apitest.WithHeader("Authorization", "Bearer unit-token"),
		apitest.WithHeader("Content-Type", writer.FormDataContentType()))

	var problem sharedapi.ErrorModel
	require.NoError(t, decodeBody(t, resp, &problem))
	require.Equal(t, http.StatusUnprocessableEntity, resp.StatusCode)
	require.Empty(t, cmp.Diff(sharedapi.ErrorModel{
		Status:   http.StatusUnprocessableEntity,
		Title:    "Unprocessable Entity",
		Detail:   "File is required.",
		Recovery: "Fix the file and choose it again. Nothing was imported.",
		Key:      sharedapi.ErrorKeyInvalidRequest,
	}, problem))
}

func TestImportExpensesRejectsOversizedFile(t *testing.T) {
	t.Parallel()

	authService := newAuth(t)
	service := csvexchangeapi.NewServiceMock(t)
	handler := newHandler(t, service, authService)

	body, contentType := multipartBody(t, string(make([]byte, (10<<20)+1)), bothRows)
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
		Detail:   "File must be 10 MB or smaller.",
		Recovery: "Fix the file and choose it again. Nothing was imported.",
		Key:      sharedapi.ErrorKeyInvalidRequest,
	}, problem))
}

func TestImportExpenses(t *testing.T) {
	t.Parallel()

	authService := newAuth(t)
	service := csvexchangeapi.NewServiceMock(t)
	service.EXPECT().Import(mock.Anything, mock.MatchedBy(func(input csvexchangeservice.ImportInput) bool {
		return input.Actor.ID == alex.ID &&
			input.GroupID == groupID &&
			input.FileName == "splitwise.csv" &&
			cmp.Equal([]csvexchangeservice.ColumnMapping{
				{Column: "Alex Rivera", PersonID: alex.ID},
				{Column: "Jordan Blake", CreatePlaceholderName: "Jordan Blake"},
			}, input.Mapping)
	})).Return(csvexchangeservice.ImportOutput{ImportedCount: 2}, nil)
	handler := newHandler(t, service, authService)

	body, contentType := multipartBody(t, csvFile, bothRows)
	path := "/v1/groups/" + groupID.String() + "/import"
	resp := apitest.DoRaw(t, handler, http.MethodPost, path, body,
		apitest.WithHeader("Authorization", "Bearer unit-token"),
		apitest.WithHeader("Content-Type", contentType))

	var imported csvexchangeapi.ImportResponseBody
	require.NoError(t, decodeBody(t, resp, &imported))
	require.Equal(t, http.StatusOK, resp.StatusCode)
	require.Empty(t, cmp.Diff(csvexchangeapi.ImportResponseBody{ImportedCount: 2}, imported))
}

func TestImportExpensesRejectsBrokenMapping(t *testing.T) {
	t.Parallel()

	authService := newAuth(t)
	service := csvexchangeapi.NewServiceMock(t)
	handler := newHandler(t, service, authService)

	cases := []struct {
		name    string
		mapping string
		detail  string
	}{
		{name: "missing mapping", mapping: "", detail: "Mapping is required."},
		{name: "not json", mapping: "nope", detail: "Mapping must be a JSON list of columns."},
		{
			name:    "bad person id",
			mapping: `[{"column":"Alex Rivera","person_id":"nobody"}]`,
			detail:  "Mapping column \"Alex Rivera\" has an invalid person_id.",
		},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			t.Parallel()

			body, contentType := multipartBody(t, csvFile, tc.mapping)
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
				Detail:   tc.detail,
				Recovery: "Review the mapping and try again. Nothing was imported.",
				Key:      sharedapi.ErrorKeyInvalidRequest,
			}, problem))
		})
	}
}

func TestImportExpensesReportsRowError(t *testing.T) {
	t.Parallel()

	authService := newAuth(t)
	service := csvexchangeapi.NewServiceMock(t)
	service.EXPECT().Import(mock.Anything, mock.Anything).
		Return(csvexchangeservice.ImportOutput{}, &csvexchangeservice.RowError{Line: 2, Reason: "currency \"EURO\" is not an ISO 4217 code"})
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
		Detail:   "Row 2: currency \"EURO\" is not an ISO 4217 code.",
		Recovery: "Fix the file and choose it again. Nothing was imported.",
		Key:      sharedapi.ErrorKeyInvalidRequest,
	}, problem))
}
