// Command review-account administers the one App Review person a server
// started with REVIEW_ACCOUNT_EMAIL and REVIEW_ACCOUNT_PASSWORD_HASH lets in
// with a password.
//
//	review-account hash < password.txt   print the bcrypt hash to set as the setting
//	review-account seed                  make the person, if absent, and its sample data
//	review-account reset [--yes]         print what a reset deletes, and delete it with --yes
//
// It reads the same environment as the API and ships in the API image.
package main

import (
	"context"
	"errors"
	"flag"
	"fmt"
	domainanalytics "github.com/pl3lee/chipin/api/internal/domain/analytics"
	"io"
	"log"
	"os"
	"strings"
	"time"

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
	ledgerentriesrepo "github.com/pl3lee/chipin/api/internal/repository/ledgerentries"
	peoplerepo "github.com/pl3lee/chipin/api/internal/repository/people"
	recurringrepo "github.com/pl3lee/chipin/api/internal/repository/recurring"
	reviewaccountrepo "github.com/pl3lee/chipin/api/internal/repository/reviewaccount"
	userrepo "github.com/pl3lee/chipin/api/internal/repository/user"
	"github.com/pl3lee/chipin/api/internal/seed"
	balanceservice "github.com/pl3lee/chipin/api/internal/service/balance"
	conversionservice "github.com/pl3lee/chipin/api/internal/service/conversion"
	expenseservice "github.com/pl3lee/chipin/api/internal/service/expense"
	groupservice "github.com/pl3lee/chipin/api/internal/service/group"
	"github.com/redis/go-redis/v9"
	"golang.org/x/crypto/bcrypt"
)

// bcryptCost is what the API refuses below.
const bcryptCost = 12

// maxPasswordBytes is bcrypt's own input limit.
const maxPasswordBytes = 72

func main() {
	if len(os.Args) < 2 {
		usage()
		os.Exit(1)
	}

	switch os.Args[1] {
	case "hash":
		runHash()
	case "seed":
		runSeed(os.Args[2:])
	case "reset":
		runReset(os.Args[2:])
	default:
		usage()
		os.Exit(1)
	}
}

func usage() {
	fmt.Fprint(os.Stderr, `usage:
  review-account hash < password          print the line for an env_file: REVIEW_ACCOUNT_PASSWORD_HASH='<bcrypt hash>'
  review-account seed                     make the review person, if absent, and its sample data
  review-account reset [--yes]            print what a reset deletes, and delete it with --yes
`)
}

func runHash() {
	hash, err := hashPassword(os.Stdin)
	if err != nil {
		log.Fatalf("hash the password from stdin: %v", err)
	}

	fmt.Println(envLine(hash))
}

// envLine is the line to paste into an env_file: single-quoted, because Compose
// reads that file as a shell file and would drop an unquoted hash's $ signs.
func envLine(hash string) string {
	return "REVIEW_ACCOUNT_PASSWORD_HASH='" + hash + "'"
}

func hashPassword(input io.Reader) (string, error) {
	raw, err := io.ReadAll(io.LimitReader(input, maxPasswordBytes+2))
	if err != nil {
		return "", err
	}

	password := strings.TrimSuffix(strings.TrimSuffix(string(raw), "\n"), "\r")
	if password == "" {
		return "", errors.New("the input was empty")
	}
	if len(password) > maxPasswordBytes {
		return "", fmt.Errorf("use at most %d bytes, bcrypt ignores the rest", maxPasswordBytes)
	}

	hash, err := bcrypt.GenerateFromPassword([]byte(password), bcryptCost)
	if err != nil {
		return "", err
	}

	return string(hash), nil
}

func runSeed(args []string) {
	flags := flag.NewFlagSet("seed", flag.ExitOnError)
	if err := flags.Parse(args); err != nil {
		log.Fatal(err)
	}

	ctx := context.Background()
	cfg := mustConfig()
	if !cfg.ReviewAccountConfigured() {
		log.Fatal("seed needs REVIEW_ACCOUNT_EMAIL and REVIEW_ACCOUNT_PASSWORD_HASH, the same settings the API runs with")
	}

	pool := mustPool(ctx, cfg)
	defer pool.Close()

	redisClient := redis.NewClient(&redis.Options{Addr: cfg.RedisAddr, Password: cfg.RedisPass})
	defer func() { _ = redisClient.Close() }()

	queries := sqlc.New(pool)
	transactor := repositorydb.NewPgxTransactor(pool)
	repo := reviewaccountrepo.NewReviewAccountRepository(queries, transactor)
	person, err := repo.EnsurePerson(ctx, reviewaccountrepo.EnsureInput{
		Email:           cfg.ReviewAccountEmail,
		Name:            seed.ReviewPersonName,
		DefaultCurrency: domainuser.DefaultCurrency,
		Now:             time.Now().UTC(),
	})
	if errors.Is(err, reviewaccountrepo.ErrEmailOwnedByAnotherPerson) {
		log.Fatalf("refusing to seed: another person already owns %s; a review account never takes over a person", cfg.ReviewAccountEmail)
	}
	if err != nil {
		log.Fatalf("make the review person: %v", err)
	}

	if person.NeedsOnboarding() {
		completed, completeErr := userrepo.NewUserRepository(queries).CompleteOnboarding(ctx, domainuser.User{ID: person.ID, OnboardedAt: time.Now().UTC()})
		if completeErr != nil {
			log.Fatalf("complete the review person's onboarding: %v", completeErr)
		}
		person = completed
	}

	activities := activityrepo.NewActivityRepository(queries, transactor)
	peopleRepository := peoplerepo.NewPeopleRepository(queries, transactor)
	groupRepository := grouprepo.NewGroupRepository(queries, transactor, activities)
	ledgerEntries := ledgerentriesrepo.NewLedgerEntryRepository(queries)
	groupService := groupservice.NewGroupService(groupRepository, peopleRepository, balanceservice.NewBalanceService(ledgerEntries, nil), domainanalytics.Noop{})
	expenseRepository := expenserepo.NewExpenseRepository(queries, transactor, activities)
	recurringRepository := recurringrepo.NewRecurringRepository(queries, transactor, expenseRepository)
	expenseService := expenseservice.NewExpenseService(expenseRepository, recurringRepository, receiptstore.NewReceiptStore(cfg.UploadDir), nil, domainanalytics.Noop{})
	conversionRepository := conversionrepo.NewConversionRepository(queries, transactor, activities, ledgerEntries)
	conversionService := conversionservice.NewConversionService(
		ledgerEntries,
		conversionRepository,
		fxgateway.NewFXGateway(cfg.FXBaseURL, cfg.FXFallbackBaseURLs, redisClient, nil),
	)

	report, err := seed.RunReview(ctx, seed.Deps{
		Groups:      groupService,
		Expenses:    expenseService,
		Conversions: conversionService,
	}, person)
	if errors.Is(err, seed.ErrAlreadySeeded) {
		log.Fatalf("%s already has data; run review-account reset first", cfg.ReviewAccountEmail)
	}
	if err != nil {
		log.Fatalf("seed the review account: %v", err)
	}

	fmt.Printf(
		"seeded %d groups, %d expenses, %d payments, %d comments, %d schedules and %d conversions for %s\n",
		report.Groups, report.Expenses, report.Payments, report.Comments, report.Schedules, report.Conversions, cfg.ReviewAccountEmail,
	)
}

func runReset(args []string) {
	flags := flag.NewFlagSet("reset", flag.ExitOnError)
	yes := flags.Bool("yes", false, "delete the data the plan lists")
	if err := flags.Parse(args); err != nil {
		log.Fatal(err)
	}

	ctx := context.Background()
	cfg := mustConfig()
	pool := mustPool(ctx, cfg)
	defer pool.Close()

	queries := sqlc.New(pool)
	repo := reviewaccountrepo.NewReviewAccountRepository(queries, repositorydb.NewPgxTransactor(pool))
	plan, err := repo.Reset(ctx, reviewaccountrepo.ResetInput{Apply: *yes})
	var refusal *reviewaccountrepo.ResetRefusal
	switch {
	case errors.As(err, &refusal):
		fmt.Fprintf(os.Stderr, "refusing to reset: %v\n", refusal)
		fmt.Fprintln(os.Stderr, "The review account shares data with another person. Nothing was deleted.")
		os.Exit(1)
	case errors.Is(err, reviewaccountrepo.ErrPersonNotFound):
		log.Fatal("no review account person; run review-account seed first")
	case err != nil:
		log.Fatalf("reset the review account: %v", err)
	}

	printPlan(plan, *yes)

	if *yes {
		deleteReceipts(ctx, receiptstore.NewReceiptStore(cfg.UploadDir), plan.ReceiptPaths)
	}
}

func deleteReceipts(ctx context.Context, receipts *receiptstore.ReceiptStoreImpl, paths []string) {
	for _, path := range paths {
		if err := receipts.Delete(ctx, path); err != nil {
			log.Printf("delete receipt %s: %v", path, err)
		}
	}
}

func printPlan(plan reviewaccountrepo.ResetPlan, applied bool) {
	heading := "The reset would delete:"
	if applied {
		heading = "The reset deleted:"
	}

	fmt.Println(heading)
	fmt.Printf("  %d groups\n", len(plan.Groups))
	for _, group := range plan.Groups {
		fmt.Printf("    %s  %s\n", group.ID, group.Name)
	}
	fmt.Printf("  %d direct expenses\n", len(plan.DirectExpenses))
	for _, expense := range plan.DirectExpenses {
		fmt.Printf("    %s  %s\n", expense.ID, expense.Description)
	}
	fmt.Printf("  %d direct conversions\n", len(plan.DirectConversions))
	for _, id := range plan.DirectConversions {
		fmt.Printf("    %s\n", id)
	}
	fmt.Printf("  %d placeholders they made\n", len(plan.PlaceholderIDs))
	for _, id := range plan.PlaceholderIDs {
		fmt.Printf("    %s\n", id)
	}
	fmt.Printf("  %d activities about them\n", plan.Activities)
	fmt.Printf("  %d api keys\n", plan.APIKeys)
	fmt.Printf("  %d agent registrations\n", plan.AgentRegistrations)
	fmt.Printf("  %d receipt files\n", len(plan.ReceiptPaths))

	if !applied {
		fmt.Println("Nothing was deleted. Run again with --yes to delete it.")
	}
}

func mustConfig() config.Config {
	cfg, err := config.Load()
	if err != nil {
		log.Fatalf("load config: %v", err)
	}

	return cfg
}

func mustPool(ctx context.Context, cfg config.Config) *pgxpool.Pool {
	pool, err := pgxpool.New(ctx, cfg.PostgresDSN)
	if err != nil {
		log.Fatalf("connect to postgres: %v", err)
	}

	return pool
}
