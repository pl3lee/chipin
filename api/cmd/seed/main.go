// Command seed fills the local auth bypass user's account with sample groups,
// expenses and payments for development.
//
// It writes through the services, so every row it creates has the activity,
// members and ledger entries the app would produce. Without -reset it refuses
// to run a second time; -reset first deletes the dev user's groups, direct
// expenses and placeholders and restores their name and default currency.
// -review writes the App Review sample data in place of the development data.
package main

import (
	"context"
	"errors"
	"flag"
	"fmt"
	domainanalytics "github.com/pl3lee/chipin/api/internal/domain/analytics"
	"log"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/pl3lee/chipin/api/internal/config"
	domainuser "github.com/pl3lee/chipin/api/internal/domain/user"
	fxgateway "github.com/pl3lee/chipin/api/internal/gateway/fx"
	receiptstore "github.com/pl3lee/chipin/api/internal/gateway/receiptstore"
	activityrepo "github.com/pl3lee/chipin/api/internal/repository/activity"
	conversionrepo "github.com/pl3lee/chipin/api/internal/repository/conversion"
	repositorydb "github.com/pl3lee/chipin/api/internal/repository/db"
	sqlc "github.com/pl3lee/chipin/api/internal/repository/db/sqlc"
	expenserepo "github.com/pl3lee/chipin/api/internal/repository/expense"
	grouprepo "github.com/pl3lee/chipin/api/internal/repository/group"
	identityrepo "github.com/pl3lee/chipin/api/internal/repository/identity"
	ledgerentriesrepo "github.com/pl3lee/chipin/api/internal/repository/ledgerentries"
	peoplerepo "github.com/pl3lee/chipin/api/internal/repository/people"
	recurringrepo "github.com/pl3lee/chipin/api/internal/repository/recurring"
	userrepo "github.com/pl3lee/chipin/api/internal/repository/user"
	"github.com/pl3lee/chipin/api/internal/seed"
	authservice "github.com/pl3lee/chipin/api/internal/service/auth"
	balanceservice "github.com/pl3lee/chipin/api/internal/service/balance"
	conversionservice "github.com/pl3lee/chipin/api/internal/service/conversion"
	expenseservice "github.com/pl3lee/chipin/api/internal/service/expense"
	groupservice "github.com/pl3lee/chipin/api/internal/service/group"
	"github.com/redis/go-redis/v9"
)

func main() {
	reset := flag.Bool("reset", false, "delete the dev user's groups, direct expenses and placeholders and restore their name and default currency before seeding")
	needsOnboarding := flag.Bool("needs-onboarding", false, "leave the dev user unfinished")
	review := flag.Bool("review", false, "write the App Review sample data instead of the development sample data")
	flag.Parse()

	ctx := context.Background()

	cfg, err := config.Load()
	if err != nil {
		log.Fatalf("load config: %v", err)
	}
	if !cfg.LocalAuthBypass {
		log.Fatal("seed only writes local development data; run it with LOCAL_AUTH_BYPASS=1")
	}

	pool, err := pgxpool.New(ctx, cfg.PostgresDSN)
	if err != nil {
		log.Fatalf("connect to postgres: %v", err)
	}
	defer pool.Close()

	if err := run(ctx, pool, cfg, options{reset: *reset, needsOnboarding: *needsOnboarding, review: *review}); err != nil {
		log.Fatalf("seed local development data: %v", err)
	}
}

type options struct {
	reset           bool
	needsOnboarding bool
	review          bool
}

func run(ctx context.Context, pool *pgxpool.Pool, cfg config.Config, opts options) error {
	queries := sqlc.New(pool)
	transactor := repositorydb.NewPgxTransactor(pool)
	activities := activityrepo.NewActivityRepository(queries, transactor)
	signInRepository := identityrepo.NewSignInRepository(queries, transactor)
	userRepository := userrepo.NewUserRepository(queries)

	dev, err := authservice.EnsureLocalBypassUser(ctx, signInRepository)
	if err != nil {
		return fmt.Errorf("resolve local bypass user: %w", err)
	}

	if opts.needsOnboarding {
		if !dev.NeedsOnboarding() {
			if resetErr := resetOnboarding(ctx, pool, dev.ID); resetErr != nil {
				return resetErr
			}
			dev.OnboardedAt = time.Time{}
		}
	} else if dev.NeedsOnboarding() {
		completed, completeErr := userRepository.CompleteOnboarding(ctx, domainuser.User{ID: dev.ID, OnboardedAt: time.Now().UTC()})
		if completeErr != nil {
			return fmt.Errorf("complete the dev person's onboarding: %w", completeErr)
		}
		dev = completed
	}

	if opts.reset {
		if err := resetDevData(ctx, pool, dev.ID); err != nil {
			return err
		}
		dev.Name = authservice.LocalBypassName
		dev.DefaultCurrency = domainuser.DefaultCurrency
		dev.UpdatedAt = time.Now().UTC()
		dev, err = userRepository.UpdateUser(ctx, dev)
		if err != nil {
			return fmt.Errorf("reset dev profile: %w", err)
		}
	}

	peopleRepository := peoplerepo.NewPeopleRepository(queries, transactor)
	groupRepository := grouprepo.NewGroupRepository(queries, transactor, activities)
	ledgerEntries := ledgerentriesrepo.NewLedgerEntryRepository(queries)
	groupService := groupservice.NewGroupService(groupRepository, peopleRepository, balanceservice.NewBalanceService(ledgerEntries, nil), domainanalytics.Noop{})
	expenseRepository := expenserepo.NewExpenseRepository(queries, transactor, activities)
	recurringRepository := recurringrepo.NewRecurringRepository(queries, transactor, expenseRepository)
	expenseService := expenseservice.NewExpenseService(expenseRepository, recurringRepository, receiptstore.NewReceiptStore(cfg.UploadDir), nil, domainanalytics.Noop{})

	deps := seed.Deps{
		Groups:   groupService,
		Expenses: expenseService,
	}
	runSample := seed.RunDev
	if opts.review {
		redisClient := redis.NewClient(&redis.Options{Addr: cfg.RedisAddr, Password: cfg.RedisPass})
		defer func() { _ = redisClient.Close() }()
		deps.Conversions = conversionservice.NewConversionService(
			ledgerEntries,
			conversionrepo.NewConversionRepository(queries, transactor, activities, ledgerEntries),
			fxgateway.NewFXGateway(cfg.FXBaseURL, cfg.FXFallbackBaseURLs, redisClient, nil),
		)
		runSample = seed.RunReview
	}

	report, err := runSample(ctx, deps, dev)
	if errors.Is(err, seed.ErrAlreadySeeded) {
		log.Printf("local development data already seeded for %s", dev.Email)
		return nil
	}
	if err != nil {
		return err
	}

	log.Printf(
		"seeded %d groups, %d expenses, %d payments and %d comments for %s",
		report.Groups, report.Expenses, report.Payments, report.Comments, dev.Email,
	)

	return nil
}

// resetOnboarding leaves the dev person unfinished.
func resetOnboarding(ctx context.Context, pool *pgxpool.Pool, devID uuid.UUID) error {
	if _, err := pool.Exec(ctx, `
		UPDATE users
		SET onboarded_at = NULL
		WHERE id = $1
		  AND deleted_at IS NULL
	`, devID); err != nil {
		return fmt.Errorf("reset onboarding: %w", err)
	}

	return nil
}

func resetDevData(ctx context.Context, pool *pgxpool.Pool, devID uuid.UUID) error {
	tx, err := pool.Begin(ctx)
	if err != nil {
		return fmt.Errorf("begin reset: %w", err)
	}
	defer func() {
		_ = tx.Rollback(ctx)
	}()

	statements := []struct {
		what string
		sql  string
	}{
		{
			what: "direct expenses",
			sql: `
				DELETE FROM expenses e
				WHERE e.group_id IS NULL
				  AND (
					e.created_by_user_id = $1
					OR EXISTS (SELECT 1 FROM expense_payers p WHERE p.expense_id = e.id AND p.user_id = $1)
					OR EXISTS (SELECT 1 FROM expense_shares s WHERE s.expense_id = e.id AND s.user_id = $1)
				  )
			`,
		},
		{
			what: "groups",
			sql: `
				DELETE FROM groups g
				WHERE EXISTS (
					SELECT 1 FROM group_members gm
					WHERE gm.group_id = g.id AND gm.user_id = $1 AND gm.removed_at IS NULL
				)
			`,
		},
		{
			what: "placeholders",
			sql: `
				DELETE FROM users u
				WHERE u.created_by_user_id = $1
				  AND NOT EXISTS (SELECT 1 FROM sign_in_identities si WHERE si.user_id = u.id)
				  AND NOT EXISTS (SELECT 1 FROM group_members gm WHERE gm.user_id = u.id)
				  AND NOT EXISTS (SELECT 1 FROM expense_payers p WHERE p.user_id = u.id)
				  AND NOT EXISTS (SELECT 1 FROM expense_shares s WHERE s.user_id = u.id)
				  AND NOT EXISTS (SELECT 1 FROM expense_item_assignees ia WHERE ia.user_id = u.id)
				  AND NOT EXISTS (SELECT 1 FROM expense_comments c WHERE c.user_id = u.id)
				  AND NOT EXISTS (SELECT 1 FROM groups g WHERE g.created_by_user_id = u.id)
				  AND NOT EXISTS (SELECT 1 FROM recurring_schedules rs WHERE rs.created_by_user_id = u.id)
			`,
		},
	}

	for _, statement := range statements {
		tag, execErr := tx.Exec(ctx, statement.sql, devID)
		if execErr != nil {
			return fmt.Errorf("reset %s: %w", statement.what, execErr)
		}
		log.Printf("reset removed %d %s", tag.RowsAffected(), statement.what)
	}

	if err := tx.Commit(ctx); err != nil {
		return fmt.Errorf("commit reset: %w", err)
	}

	return nil
}
