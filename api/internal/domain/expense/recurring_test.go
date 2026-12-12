package expense_test

import (
	"testing"
	"time"

	"github.com/google/uuid"
	domainexpense "github.com/pl3lee/chipin/api/internal/domain/expense"
	"github.com/stretchr/testify/require"
)

func TestNextUnplayedOccurrence(t *testing.T) {
	t.Parallel()

	day := func(year int, month time.Month, d int) time.Time {
		return time.Date(year, month, d, 0, 0, 0, 0, time.UTC)
	}
	tests := []struct {
		name       string
		repeat     domainexpense.Repeat
		start      time.Time
		lastPlayed time.Time
		floor      time.Time
		want       time.Time
	}{
		{
			name:   "nothing played and no floor keeps the start",
			repeat: domainexpense.RepeatMonthly,
			start:  day(2026, time.December, 20),
			want:   day(2026, time.December, 20),
		},
		{
			name:       "played period pushes past its end",
			repeat:     domainexpense.RepeatMonthly,
			start:      day(2027, time.January, 5),
			lastPlayed: day(2026, time.December, 20),
			want:       day(2027, time.February, 5),
		},
		{
			name:       "occurrence on the floor day is kept",
			repeat:     domainexpense.RepeatMonthly,
			start:      day(2026, time.December, 20),
			lastPlayed: day(2026, time.November, 20),
			floor:      day(2026, time.December, 20),
			want:       day(2026, time.December, 20),
		},
		{
			name:   "occurrences before the floor are skipped",
			repeat: domainexpense.RepeatMonthly,
			start:  day(2026, time.December, 20),
			floor:  day(2026, time.December, 25),
			want:   day(2027, time.January, 20),
		},
		{
			name:   "weekly steps by week",
			repeat: domainexpense.RepeatWeekly,
			start:  day(2026, time.November, 27),
			floor:  day(2026, time.December, 20),
			want:   day(2026, time.December, 25),
		},
		{
			name:   "inactive repeat returns the start date",
			repeat: domainexpense.RepeatNone,
			start:  day(2026, time.December, 20),
			floor:  day(2027, time.January, 1),
			want:   day(2026, time.December, 20),
		},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()

			require.Equal(t, tt.want, domainexpense.NextUnplayedOccurrence(tt.repeat, tt.start, tt.lastPlayed, tt.floor))
		})
	}
}

func TestNewTemplateSchedule(t *testing.T) {
	t.Parallel()

	templateID := uuid.MustParse("0195df03-b401-7000-8000-000000008201")
	actorID := uuid.MustParse("0195df03-b401-7000-8000-000000008202")
	date := time.Date(2026, time.November, 20, 0, 0, 0, 0, time.UTC)
	now := time.Date(2026, time.November, 20, 10, 0, 0, 0, time.UTC)

	schedule, err := domainexpense.NewTemplateSchedule(templateID, actorID, domainexpense.RepeatMonthly, date, now)
	require.NoError(t, err)
	require.NotEqual(t, "00000000-0000-0000-0000-000000000000", schedule.ID.String())
	require.Equal(t, templateID, schedule.TemplateExpenseID)
	require.Equal(t, domainexpense.RepeatMonthly, schedule.Frequency)
	require.Equal(t, time.Date(2026, time.December, 20, 0, 0, 0, 0, time.UTC), schedule.NextDate)
	require.Equal(t, actorID, schedule.CreatedByUserID)
	require.Equal(t, now, schedule.CreatedAt)
}
