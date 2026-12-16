package report

import (
	"github.com/google/uuid"
	"time"
)

type Kind string

const (
	KindComment Kind = "comment"
	KindExpense Kind = "expense"
	KindPerson  Kind = "person"
	KindGroup   Kind = "group"
)

func (k Kind) Valid() bool {
	return k == KindComment || k == KindExpense || k == KindPerson || k == KindGroup
}

type Reason string

const (
	ReasonSpam       Reason = "spam"
	ReasonHarassment Reason = "harassment"
	ReasonHate       Reason = "hate"
	ReasonSexual     Reason = "sexual"
	ReasonViolence   Reason = "violence"
	ReasonOther      Reason = "other"
)

func (r Reason) Valid() bool {
	return r == ReasonSpam || r == ReasonHarassment || r == ReasonHate || r == ReasonSexual || r == ReasonViolence || r == ReasonOther
}

type Target struct {
	ReportedPersonID *uuid.UUID
	Snapshot         string
}

type Report struct {
	ID               uuid.UUID
	ReporterID       uuid.UUID
	Kind             Kind
	TargetID         uuid.UUID
	ReportedPersonID *uuid.UUID
	Reason           Reason
	Details          string
	Snapshot         string
	CreatedAt        time.Time
}
