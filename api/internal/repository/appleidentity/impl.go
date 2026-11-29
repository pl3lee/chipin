package appleidentity

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgtype"
	domainappleidentity "github.com/pl3lee/chipin/api/internal/domain/appleidentity"
	domainuser "github.com/pl3lee/chipin/api/internal/domain/user"
	repositorydb "github.com/pl3lee/chipin/api/internal/repository/db"
	sqlc "github.com/pl3lee/chipin/api/internal/repository/db/sqlc"
)

type AppleIdentityRepositoryImpl struct {
	queries    *sqlc.Queries
	transactor repositorydb.Transactor
}

func NewAppleIdentityRepository(queries *sqlc.Queries, transactor repositorydb.Transactor) *AppleIdentityRepositoryImpl {
	return &AppleIdentityRepositoryImpl{queries: queries, transactor: transactor}
}

// ResolveAppleAccount turns an Apple identity into the person who owns it: the
// person already linked to that subject, else the person whose email Apple
// proved and that is not a relay address, else a new member. A person created
// here carries a synthetic sign-in subject, because the schema reads a person
// without one as a placeholder, and placeholders cannot sign in.
func (r *AppleIdentityRepositoryImpl) ResolveAppleAccount(ctx context.Context, input domainappleidentity.ResolveInput) (domainappleidentity.Resolved, error) {
	subject := input.Identity.NormalizedSubject()

	var resolved domainappleidentity.Resolved

	txErr := r.transactor.InTx(ctx, r.queries, func(queries *sqlc.Queries) error {
		if err := queries.LockAppleAccount(ctx, "apple:"+subject); err != nil {
			return err
		}

		existing, findErr := queries.GetAppleIdentityBySubject(ctx, subject)
		switch {
		case findErr == nil:
			return r.refreshIdentity(ctx, queries, existing, input, &resolved)
		case !errors.Is(findErr, pgx.ErrNoRows):
			return findErr
		}

		personID, linkErr := r.linkedPersonID(ctx, queries, input)
		if linkErr != nil {
			return linkErr
		}

		if personID != uuid.Nil {
			claimed, claimErr := r.claimPerson(ctx, queries, personID, subject, input)
			if claimErr != nil {
				return claimErr
			}
			resolved.User = claimed
		}

		if personID == uuid.Nil {
			personEmail, emailErr := r.availableEmail(ctx, queries, input)
			if emailErr != nil {
				return emailErr
			}

			created, createErr := queries.CreateUser(ctx, sqlc.CreateUserParams{
				ID:              pgtypeUUID(input.NewUser.ID),
				GoogleSubject:   pgtypeText(signInSubject(subject)),
				Email:           pgtypeText(personEmail),
				Name:            input.NewUser.NormalizedName(),
				AvatarUrl:       input.NewUser.AvatarURL,
				DefaultCurrency: input.NewUser.NormalizedDefaultCurrency(),
				CreatedByUserID: pgtypeUUID(input.NewUser.CreatedByUserID),
				CreatedAt:       pgtypeTimestamptz(input.NewUser.CreatedAt),
				UpdatedAt:       pgtypeTimestamptz(input.NewUser.UpdatedAt),
			})
			if createErr != nil {
				return createErr
			}
			personID = uuidFromPgtype(created.ID)
			resolved.User = toDomainUser(created.ID, created.Email, created.GoogleSubject, created.Name, created.AvatarUrl, created.DefaultCurrency, created.CreatedByUserID, created.CreatedAt, created.UpdatedAt)
		}

		created, identityErr := queries.CreateAppleIdentity(ctx, sqlc.CreateAppleIdentityParams{
			ID:             pgtypeUUID(input.Identity.ID),
			UserID:         pgtypeUUID(personID),
			AppleSubject:   subject,
			ClientID:       input.Identity.ClientID,
			Email:          pgtypeText(input.Identity.NormalizedEmail()),
			IsPrivateEmail: input.Identity.IsPrivateEmail,
			RefreshToken:   input.Identity.RefreshToken,
			CreatedAt:      pgtypeTimestamptz(identityTime(input.Identity.CreatedAt, input.NewUser.CreatedAt)),
			UpdatedAt:      pgtypeTimestamptz(identityTime(input.Identity.UpdatedAt, input.NewUser.UpdatedAt)),
		})
		if identityErr != nil {
			return identityErr
		}
		resolved.Identity = toDomainIdentity(created)
		return nil
	})
	if txErr != nil {
		if isUniqueViolation(txErr) {
			return r.resolveAfterRace(ctx, subject, input)
		}

		return domainappleidentity.Resolved{}, fmt.Errorf("resolve apple account: %w", txErr)
	}

	return resolved, nil
}

func (r *AppleIdentityRepositoryImpl) GetUserByAppleSubject(ctx context.Context, input domainappleidentity.Identity) (domainuser.User, error) {
	row, err := r.queries.GetUserByAppleSubject(ctx, input.NormalizedSubject())
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return domainuser.User{}, fmt.Errorf("get user by apple subject: %w", domainuser.ErrUserNotFound)
		}

		return domainuser.User{}, fmt.Errorf("get user by apple subject: %w", err)
	}

	return toDomainUser(row.ID, row.Email, row.GoogleSubject, row.Name, row.AvatarUrl, row.DefaultCurrency, row.CreatedByUserID, row.CreatedAt, row.UpdatedAt), nil
}

func (r *AppleIdentityRepositoryImpl) ListAppleIdentitiesByUser(ctx context.Context, input domainappleidentity.Identity) ([]domainappleidentity.Identity, error) {
	rows, err := r.queries.ListAppleIdentitiesByUser(ctx, pgtypeUUID(input.UserID))
	if err != nil {
		return nil, fmt.Errorf("list apple identities: %w", err)
	}

	identities := make([]domainappleidentity.Identity, 0, len(rows))
	for _, row := range rows {
		identities = append(identities, toDomainIdentity(row))
	}

	return identities, nil
}

// availableEmail is the email a new person may take. An address that already
// belongs to someone stays with them: signing in with Apple never moves another
// person's email, so the new member is created without one.
func (r *AppleIdentityRepositoryImpl) availableEmail(ctx context.Context, queries *sqlc.Queries, input domainappleidentity.ResolveInput) (string, error) {
	email := input.NewUser.NormalizedEmail()
	if email == "" {
		return "", nil
	}

	_, err := queries.GetUserByEmail(ctx, pgtypeText(email))
	switch {
	case err == nil:
		return "", nil
	case errors.Is(err, pgx.ErrNoRows):
		return email, nil
	default:
		return "", err
	}
}

// claimPerson attaches the Apple sign-in subject to the person a first sign-in
// linked, which is how a placeholder becomes a member. A person who already has
// a sign-in subject keeps it, so signing in with Apple never disturbs a Google
// account.
func (r *AppleIdentityRepositoryImpl) claimPerson(ctx context.Context, queries *sqlc.Queries, personID uuid.UUID, subject string, input domainappleidentity.ResolveInput) (domainuser.User, error) {
	claimed, err := queries.ClaimApplePlaceholder(ctx, sqlc.ClaimApplePlaceholderParams{
		GoogleSubject: pgtypeText(signInSubject(subject)),
		Name:          pgtypeText(input.NewUser.NormalizedName()),
		UpdatedAt:     pgtypeTimestamptz(input.NewUser.UpdatedAt),
		ID:            pgtypeUUID(personID),
	})
	if err == nil {
		return toDomainUser(claimed.ID, claimed.Email, claimed.GoogleSubject, claimed.Name, claimed.AvatarUrl, claimed.DefaultCurrency, claimed.CreatedByUserID, claimed.CreatedAt, claimed.UpdatedAt), nil
	}
	if !errors.Is(err, pgx.ErrNoRows) {
		return domainuser.User{}, err
	}

	person, err := queries.GetUserByID(ctx, pgtypeUUID(personID))
	if err != nil {
		return domainuser.User{}, err
	}

	return toDomainUser(person.ID, person.Email, person.GoogleSubject, person.Name, person.AvatarUrl, person.DefaultCurrency, person.CreatedByUserID, person.CreatedAt, person.UpdatedAt), nil
}

// refreshIdentity records a repeat sign-in on the identity that already exists:
// Apple proves the same subject again, and may have rotated the refresh token or
// changed the address it shares.
func (r *AppleIdentityRepositoryImpl) refreshIdentity(ctx context.Context, queries *sqlc.Queries, existing sqlc.AppleIdentity, input domainappleidentity.ResolveInput, resolved *domainappleidentity.Resolved) error {
	updated, updateErr := queries.UpdateAppleIdentityOnSignIn(ctx, sqlc.UpdateAppleIdentityOnSignInParams{
		ID:             existing.ID,
		ClientID:       input.Identity.ClientID,
		Email:          pgtypeText(input.Identity.NormalizedEmail()),
		IsPrivateEmail: input.Identity.IsPrivateEmail,
		RefreshToken:   pgtypeText(input.Identity.RefreshToken),
		UpdatedAt:      pgtypeTimestamptz(identityTime(input.Identity.UpdatedAt, input.NewUser.UpdatedAt)),
	})
	if updateErr != nil {
		return updateErr
	}

	person, personErr := queries.GetUserByID(ctx, existing.UserID)
	if personErr != nil {
		return personErr
	}

	resolved.Identity = toDomainIdentity(updated)
	resolved.User = toDomainUser(person.ID, person.Email, person.GoogleSubject, person.Name, person.AvatarUrl, person.DefaultCurrency, person.CreatedByUserID, person.CreatedAt, person.UpdatedAt)
	return nil
}

// linkedPersonID is the person a first sign-in takes over: the one whose email
// Apple proved, when the caller allows linking and the address is not a relay.
func (r *AppleIdentityRepositoryImpl) linkedPersonID(ctx context.Context, queries *sqlc.Queries, input domainappleidentity.ResolveInput) (uuid.UUID, error) {
	email := input.Identity.NormalizedEmail()
	if !input.LinkByEmail || email == "" {
		return uuid.Nil, nil
	}

	person, err := queries.GetUserByEmail(ctx, pgtypeText(email))
	switch {
	case err == nil:
		return uuidFromPgtype(person.ID), nil
	case errors.Is(err, pgx.ErrNoRows):
		return uuid.Nil, nil
	default:
		return uuid.Nil, err
	}
}

// resolveAfterRace reads the identity a concurrent sign-in just created, which
// is the row that made this transaction lose the unique constraint.
func (r *AppleIdentityRepositoryImpl) resolveAfterRace(ctx context.Context, subject string, input domainappleidentity.ResolveInput) (domainappleidentity.Resolved, error) {
	existing, err := r.queries.GetAppleIdentityBySubject(ctx, subject)
	if err != nil {
		return domainappleidentity.Resolved{}, fmt.Errorf("resolve apple account: %w", err)
	}

	person, err := r.queries.GetUserByID(ctx, existing.UserID)
	if err != nil {
		return domainappleidentity.Resolved{}, fmt.Errorf("resolve apple account: %w", err)
	}

	return domainappleidentity.Resolved{
		Identity: toDomainIdentity(existing),
		User:     toDomainUser(person.ID, person.Email, person.GoogleSubject, person.Name, person.AvatarUrl, person.DefaultCurrency, person.CreatedByUserID, person.CreatedAt, person.UpdatedAt),
	}, nil
}

func signInSubject(subject string) string {
	return "apple:" + strings.TrimSpace(subject)
}

func identityTime(primary time.Time, fallback time.Time) time.Time {
	if !primary.IsZero() {
		return primary
	}

	return fallback
}

func toDomainIdentity(row sqlc.AppleIdentity) domainappleidentity.Identity {
	return domainappleidentity.Identity{
		ID:             uuidFromPgtype(row.ID),
		UserID:         uuidFromPgtype(row.UserID),
		Subject:        row.AppleSubject,
		ClientID:       row.ClientID,
		Email:          textFromPgtype(row.Email),
		IsPrivateEmail: row.IsPrivateEmail,
		RefreshToken:   row.RefreshToken,
		CreatedAt:      timeFromPgtype(row.CreatedAt),
		UpdatedAt:      timeFromPgtype(row.UpdatedAt),
	}
}

func toDomainUser(id pgtype.UUID, email pgtype.Text, googleSubject pgtype.Text, name string, avatarURL string, defaultCurrency string, createdByUserID pgtype.UUID, createdAt pgtype.Timestamptz, updatedAt pgtype.Timestamptz) domainuser.User {
	return domainuser.User{
		ID:              uuidFromPgtype(id),
		Email:           textFromPgtype(email),
		GoogleSubject:   textFromPgtype(googleSubject),
		Name:            name,
		AvatarURL:       avatarURL,
		DefaultCurrency: defaultCurrency,
		CreatedByUserID: uuidFromPgtype(createdByUserID),
		CreatedAt:       timeFromPgtype(createdAt),
		UpdatedAt:       timeFromPgtype(updatedAt),
	}
}

func isUniqueViolation(err error) bool {
	var pgErr *pgconn.PgError
	return errors.As(err, &pgErr) && pgErr.Code == "23505"
}
