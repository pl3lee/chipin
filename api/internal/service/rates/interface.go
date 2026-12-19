package rates

import (
	"context"

	domainfx "github.com/pl3lee/chipin/api/internal/domain/fx"
	"github.com/pl3lee/chipin/api/internal/domain/money"
)

type Gateway interface {
	GetRates(ctx context.Context, base money.Currency) (domainfx.Rates, error)
}
