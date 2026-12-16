package report

import "errors"

var ErrNotFound = errors.New("report target not found")
var ErrCannotReportSelf = errors.New("cannot report self")
var ErrInvalid = errors.New("invalid report")
