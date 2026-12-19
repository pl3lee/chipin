package csvexchange

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"

	"github.com/danielgtaylor/huma/v2"
	"github.com/google/uuid"
	"github.com/pl3lee/chipin/api/internal/errlog"
	csvexchangeservice "github.com/pl3lee/chipin/api/internal/service/csvexchange"
	expensetransport "github.com/pl3lee/chipin/api/internal/transport/httpapi/expensetransport"
	sharedapi "github.com/pl3lee/chipin/api/internal/transport/httpapi/shared"
)

// maxImportBytes keeps an uploaded export in memory but bounded.
const maxImportBytes = 10 << 20

type Handler struct {
	authService sharedapi.AuthService
	service     Service
}

type ImportPreviewBody struct {
	PeopleColumns    []string               `json:"people_columns"`
	RowCount         int                    `json:"row_count"`
	PaymentCount     int                    `json:"payment_count"`
	Currencies       []string               `json:"currencies"`
	SuggestedMapping []SuggestedMappingBody `json:"suggested_mapping"`
	SampleRows       []ImportPreviewRowBody `json:"sample_rows"`
}

type ImportPreviewRowBody struct {
	Date          string   `json:"date"`
	Description   string   `json:"description"`
	Category      string   `json:"category"`
	Cost          string   `json:"cost"`
	Currency      string   `json:"currency"`
	IsPayment     bool     `json:"is_payment"`
	PaidByColumns []string `json:"paid_by_columns"`
}

type SuggestedMappingBody struct {
	Column   string  `json:"column"`
	PersonID *string `json:"person_id"`
}

type ImportResponseBody struct {
	ImportedCount int `json:"imported_count"`
}

type ImportForm struct {
	File    huma.FormFile `form:"file"`
	Mapping string        `form:"mapping"`
}

type MappingBody struct {
	Column                string  `json:"column"`
	PersonID              *string `json:"person_id"`
	CreatePlaceholderName string  `json:"create_placeholder_name"`
}

type ExportInput struct {
	Authorization string `header:"Authorization"`
	GroupID       string `query:"group_id"`
}

type PreviewImportInput struct {
	Authorization string `header:"Authorization"`
	GroupID       string `path:"groupId" apicheck:"required,uuid_not_nil"`
	RawBody       huma.MultipartFormFiles[ImportForm]
}

type PreviewImportOutput struct {
	Body ImportPreviewBody
}

type ImportExpensesInput struct {
	Authorization string `header:"Authorization"`
	GroupID       string `path:"groupId" apicheck:"required,uuid_not_nil"`
	RawBody       huma.MultipartFormFiles[ImportForm]
}

type ImportExpensesOutput struct {
	Body ImportResponseBody
}

func RegisterRoutes(api huma.API, service Service, authService sharedapi.AuthService) {
	h := Handler{authService: authService, service: service}
	huma.Get(api, "/v1/export/expenses.csv", h.exportExpenses, exportOperation, sharedapi.WithOpenAPIExample(sharedapi.OpenAPIExample{
		Parameters: map[string]any{"group_id": "019d37b7-0001-7aaa-8aaa-000000000002"},
	}))
	huma.Post(api, "/v1/groups/{groupId}/import/preview", h.previewImport)
	huma.Post(api, "/v1/groups/{groupId}/import", h.importExpenses)
}

func exportOperation(operation *huma.Operation) {
	if operation.Responses == nil {
		operation.Responses = map[string]*huma.Response{}
	}
	operation.Responses["200"] = &huma.Response{
		Description: "Splitwise CSV export",
		Content: map[string]*huma.MediaType{
			"text/csv": {Schema: &huma.Schema{Type: "string"}},
		},
	}
}

func (h Handler) exportExpenses(ctx context.Context, input *ExportInput) (*huma.StreamResponse, error) {
	authenticated, err := sharedapi.AuthenticateMixed(ctx, h.authService, input.Authorization)
	if err != nil {
		return nil, err
	}
	groupID, parseErr := optionalGroupID(input.GroupID)
	if parseErr != nil {
		return nil, sharedapi.UnprocessableEntity(sharedapi.ErrorKeyInvalidRequest, "group_id must be a uuid")
	}
	exported, exportErr := h.service.Export(ctx, csvexchangeservice.ExportInput{
		Actor:   authenticated.User,
		GroupID: groupID,
	})
	if exportErr != nil {
		return nil, exchangeError(ctx, exportErr)
	}

	return &huma.StreamResponse{Body: func(humaContext huma.Context) {
		humaContext.SetHeader("Content-Type", "text/csv; charset=utf-8")
		humaContext.SetHeader("Content-Disposition", fmt.Sprintf("attachment; filename=%q", exported.Filename))
		humaContext.SetStatus(http.StatusOK)
		if _, writeErr := humaContext.BodyWriter().Write(exported.Content); writeErr != nil {
			errlog.LogInternalError(humaContext.Context(), writeErr)
		}
	}}, nil
}

func (h Handler) previewImport(ctx context.Context, input *PreviewImportInput) (*PreviewImportOutput, error) {
	authenticated, err := sharedapi.AuthenticateMixed(ctx, h.authService, input.Authorization)
	if err != nil {
		return nil, err
	}
	if validateErr := sharedapi.ValidateStruct(input); validateErr != nil {
		return nil, sharedapi.UnprocessableEntity(sharedapi.ErrorKeyInvalidRequest, validateErr.Error())
	}
	groupID, parseErr := expensetransport.ExpenseID(input.GroupID)
	if parseErr != nil {
		return nil, sharedapi.NotFound(sharedapi.ErrorKeyNotFound, "group not found")
	}
	file, fileErr := readImportFile(input.RawBody)
	if fileErr != nil {
		return nil, fileErr
	}
	preview, previewErr := h.service.PreviewImport(ctx, csvexchangeservice.PreviewImportInput{
		Actor:   authenticated.User,
		GroupID: groupID,
		File:    bytes.NewReader(file),
	})
	if previewErr != nil {
		return nil, exchangeError(ctx, previewErr)
	}

	return &PreviewImportOutput{Body: newImportPreviewBody(preview)}, nil
}

func (h Handler) importExpenses(ctx context.Context, input *ImportExpensesInput) (*ImportExpensesOutput, error) {
	authenticated, err := sharedapi.AuthenticateMixed(ctx, h.authService, input.Authorization)
	if err != nil {
		return nil, err
	}
	if validateErr := sharedapi.ValidateStruct(input); validateErr != nil {
		return nil, sharedapi.UnprocessableEntity(sharedapi.ErrorKeyInvalidRequest, validateErr.Error())
	}
	groupID, parseErr := expensetransport.ExpenseID(input.GroupID)
	if parseErr != nil {
		return nil, sharedapi.NotFound(sharedapi.ErrorKeyNotFound, "group not found")
	}
	form := input.RawBody.Data()
	if form == nil {
		return nil, sharedapi.UnprocessableEntityWithRecovery(sharedapi.ErrorKeyInvalidRequest, sentenceOf("file and mapping are required"), mappingRecovery)
	}
	file, fileErr := readImportFile(input.RawBody)
	if fileErr != nil {
		return nil, fileErr
	}
	mapping, mappingErr := parseMapping(form.Mapping)
	if mappingErr != nil {
		return nil, sharedapi.UnprocessableEntityWithRecovery(sharedapi.ErrorKeyInvalidRequest, sentenceOf(mappingErr.Error()), mappingRecovery)
	}
	imported, importErr := h.service.Import(ctx, csvexchangeservice.ImportInput{
		Actor:    authenticated.User,
		ViaAgent: authenticated.ViaAgent(),
		GroupID:  groupID,
		File:     bytes.NewReader(file),
		FileName: form.File.Filename,
		Mapping:  mapping,
	})
	if importErr != nil {
		return nil, exchangeError(ctx, importErr)
	}

	return &ImportExpensesOutput{Body: ImportResponseBody{ImportedCount: imported.ImportedCount}}, nil
}

func newImportPreviewBody(preview csvexchangeservice.ImportPreview) ImportPreviewBody {
	body := ImportPreviewBody{
		PeopleColumns:    append([]string{}, preview.PeopleColumns...),
		RowCount:         preview.RowCount,
		PaymentCount:     preview.PaymentCount,
		Currencies:       append([]string{}, preview.Currencies...),
		SuggestedMapping: make([]SuggestedMappingBody, 0, len(preview.SuggestedMapping)),
	}
	body.SampleRows = make([]ImportPreviewRowBody, 0, len(preview.SampleRows))
	for _, row := range preview.SampleRows {
		body.SampleRows = append(body.SampleRows, ImportPreviewRowBody{
			Date: row.Date, Description: row.Description, Category: row.Category,
			Cost: row.Cost, Currency: row.Currency, IsPayment: row.IsPayment, PaidByColumns: row.PaidByColumns,
		})
	}
	for _, suggested := range preview.SuggestedMapping {
		entry := SuggestedMappingBody{Column: suggested.Column}
		if suggested.PersonID != uuid.Nil {
			personID := suggested.PersonID.String()
			entry.PersonID = &personID
		}
		body.SuggestedMapping = append(body.SuggestedMapping, entry)
	}

	return body
}

func readImportFile(rawBody huma.MultipartFormFiles[ImportForm]) ([]byte, error) {
	form := rawBody.Data()
	if form == nil || !form.File.IsSet {
		return nil, sharedapi.UnprocessableEntityWithRecovery(sharedapi.ErrorKeyInvalidRequest, sentenceOf("file is required"), fileRecovery)
	}
	file, readErr := io.ReadAll(io.LimitReader(form.File, maxImportBytes+1))
	if readErr != nil {
		return nil, sharedapi.UnprocessableEntityWithRecovery(sharedapi.ErrorKeyInvalidRequest, sentenceOf("file could not be read"), fileRecovery)
	}
	if len(file) > maxImportBytes {
		return nil, sharedapi.UnprocessableEntityWithRecovery(sharedapi.ErrorKeyInvalidRequest, sentenceOf("file must be 10 MB or smaller"), fileRecovery)
	}

	return file, nil
}

func parseMapping(raw string) ([]csvexchangeservice.ColumnMapping, error) {
	if raw == "" {
		return nil, fmt.Errorf("mapping is required")
	}
	var entries []MappingBody
	if err := json.Unmarshal([]byte(raw), &entries); err != nil {
		return nil, fmt.Errorf("mapping must be a JSON list of columns")
	}
	mapping := make([]csvexchangeservice.ColumnMapping, 0, len(entries))
	for _, entry := range entries {
		column := csvexchangeservice.ColumnMapping{
			Column:                entry.Column,
			CreatePlaceholderName: entry.CreatePlaceholderName,
		}
		if entry.PersonID != nil {
			personID, err := uuid.Parse(*entry.PersonID)
			if err != nil || personID == uuid.Nil {
				return nil, fmt.Errorf("mapping column %q has an invalid person_id", entry.Column)
			}
			column.PersonID = personID
		}
		mapping = append(mapping, column)
	}

	return mapping, nil
}

func optionalGroupID(raw string) (uuid.UUID, error) {
	if raw == "" {
		return uuid.Nil, nil
	}

	return expensetransport.ExpenseID(raw)
}
