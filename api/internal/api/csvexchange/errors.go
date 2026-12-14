package csvexchange

import (
	"context"
	"errors"
	"strings"

	sharedapi "github.com/pl3lee/chipin/api/internal/api/shared"
	domainexpense "github.com/pl3lee/chipin/api/internal/domain/expense"
	domaingroup "github.com/pl3lee/chipin/api/internal/domain/group"
	"github.com/pl3lee/chipin/api/internal/domain/splitwisecsv"
	csvexchangeservice "github.com/pl3lee/chipin/api/internal/service/csvexchange"
)

func exchangeError(ctx context.Context, err error, importing bool) error {
	switch {
	case errors.Is(err, domaingroup.ErrGroupNotFound):
		return sharedapi.NotFound(sharedapi.ErrorKeyNotFound, "group not found")
	case errors.Is(err, domainexpense.ErrImportMembershipChanged):
		return sharedapi.UnprocessableEntity(sharedapi.ErrorKeyInvalidRequest, "A mapped person is no longer available. Review the mapping and try again. Nothing was imported.")
	case errors.Is(err, csvexchangeservice.ErrInvalidRow),
		errors.Is(err, splitwisecsv.ErrInvalidRow),
		errors.Is(err, splitwisecsv.ErrInvalidHeader),
		errors.Is(err, csvexchangeservice.ErrInvalidMapping),
		errors.Is(err, csvexchangeservice.ErrPersonNotMember),
		errors.Is(err, csvexchangeservice.ErrPersonDeleted),
		errors.Is(err, csvexchangeservice.ErrNothingToExport):
		detail := detailOf(err)
		if importing {
			detail = strings.TrimSuffix(detail, ".") + ". Nothing was imported. Fix the CSV or mapping, then try again."
		}
		return sharedapi.UnprocessableEntity(sharedapi.ErrorKeyInvalidRequest, detail)
	default:
		return sharedapi.InternalError(ctx, err)
	}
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
