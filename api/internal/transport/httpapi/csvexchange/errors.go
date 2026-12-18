package csvexchange

import (
	"context"
	"errors"
	"strings"
	"unicode"

	domainexpense "github.com/pl3lee/chipin/api/internal/domain/expense"
	domaingroup "github.com/pl3lee/chipin/api/internal/domain/group"
	"github.com/pl3lee/chipin/api/internal/domain/splitwisecsv"
	csvexchangeservice "github.com/pl3lee/chipin/api/internal/service/csvexchange"
	sharedapi "github.com/pl3lee/chipin/api/internal/transport/httpapi/shared"
)

const (
	fileRecovery    = "Fix the file and choose it again. Nothing was imported."
	mappingRecovery = "Review the mapping and try again. Nothing was imported."
)

func exchangeError(ctx context.Context, err error) error {
	switch {
	case errors.Is(err, domaingroup.ErrGroupNotFound):
		return sharedapi.NotFound(sharedapi.ErrorKeyNotFound, "group not found")
	case errors.Is(err, domainexpense.ErrImportMembershipChanged):
		return sharedapi.UnprocessableEntityWithRecovery(
			sharedapi.ErrorKeyInvalidRequest,
			"A mapped person is no longer available.",
			mappingRecovery,
		)
	case errors.Is(err, csvexchangeservice.ErrInvalidMapping),
		errors.Is(err, csvexchangeservice.ErrPersonNotMember),
		errors.Is(err, csvexchangeservice.ErrPersonDeleted):
		return sharedapi.UnprocessableEntityWithRecovery(
			sharedapi.ErrorKeyInvalidRequest,
			headlineOf(err),
			mappingRecovery,
		)
	case errors.Is(err, csvexchangeservice.ErrInvalidRow),
		errors.Is(err, splitwisecsv.ErrInvalidRow),
		errors.Is(err, splitwisecsv.ErrInvalidHeader):
		return sharedapi.UnprocessableEntityWithRecovery(
			sharedapi.ErrorKeyInvalidRequest,
			headlineOf(err),
			fileRecovery,
		)
	case errors.Is(err, csvexchangeservice.ErrNothingToExport):
		return sharedapi.UnprocessableEntity(sharedapi.ErrorKeyInvalidRequest, headlineOf(err))
	default:
		return sharedapi.InternalError(ctx, err)
	}
}

func headlineOf(err error) string {
	return sentenceOf(detailOf(err))
}

func sentenceOf(detail string) string {
	detail = strings.TrimSuffix(detail, ".") + "."
	runes := []rune(detail)
	if len(runes) == 0 {
		return detail
	}
	runes[0] = unicode.ToUpper(runes[0])

	return string(runes)
}

// detailOf drops the sentinel that marks a rule error, in front or behind the
// sentence that names the rule, so the 422 detail reads like a sentence.
func detailOf(err error) string {
	detail := err.Error()
	for _, sentinel := range []error{
		csvexchangeservice.ErrInvalidMapping,
		csvexchangeservice.ErrPersonNotMember,
		csvexchangeservice.ErrPersonDeleted,
		splitwisecsv.ErrInvalidHeader,
		splitwisecsv.ErrInvalidRow,
	} {
		detail = strings.TrimPrefix(detail, sentinel.Error()+": ")
		detail = strings.TrimSuffix(detail, ": "+sentinel.Error())
	}

	return detail
}
