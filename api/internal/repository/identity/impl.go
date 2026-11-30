package identity

import (
	"context"
	"database/sql"
	"errors"
	"fmt"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	domainidentity "github.com/pl3lee/chipin/api/internal/domain/identity"
	domainuser "github.com/pl3lee/chipin/api/internal/domain/user"
	repositorydb "github.com/pl3lee/chipin/api/internal/repository/db"
	sqlc "github.com/pl3lee/chipin/api/internal/repository/db/sqlc"
)

// SignInRepositoryImpl stores every way a person signs in and resolves a
// verified sign-in into the person who owns it.
type SignInRepositoryImpl struct {
	queries    *sqlc.Queries
	transactor repositorydb.Transactor
}

func NewSignInRepository(queries *sqlc.Queries, transactor repositorydb.Transactor) *SignInRepositoryImpl {
	return &SignInRepositoryImpl{queries: queries, transactor: transactor}
}

func (r *SignInRepositoryImpl) GetUserByIdentity(ctx context.Context, input domainidentity.Identity) (domainuser.User, error) {
	row, err := r.queries.GetUserByIdentity(ctx, sqlc.GetUserByIdentityParams{
		Provider: string(input.NormalizedProvider()),
		Subject:  input.NormalizedSubject(),
	})
	if err != nil {
		if isNoRows(err) {
			return domainuser.User{}, fmt.Errorf("get person by identity: %w", domainuser.ErrUserNotFound)
		}

		return domainuser.User{}, fmt.Errorf("get person by identity: %w", err)
	}

	return toDomainUser(row.ID, row.Email, row.HasIdentity, row.Name, row.AvatarUrl, row.DefaultCurrency, row.CreatedByUserID, row.CreatedAt, row.UpdatedAt, row.DeletedAt), nil
}

// GetUserByAuthoritativeEmail returns the member whose stored identity was
// recorded as authoritative for this address. It is what makes both providers
// agree: a sign-in links only when its own claim is authoritative and the
// member's earlier one was too.
func (r *SignInRepositoryImpl) GetUserByAuthoritativeEmail(ctx context.Context, input domainidentity.Identity) (domainuser.User, error) {
	row, err := r.queries.GetUserByAuthoritativeEmail(ctx, sqlc.GetUserByAuthoritativeEmailParams{
		Email:    input.NormalizedEmail(),
		Provider: string(input.NormalizedProvider()),
	})
	if err != nil {
		if isNoRows(err) {
			return domainuser.User{}, fmt.Errorf("get person by authoritative email: %w", domainuser.ErrUserNotFound)
		}

		return domainuser.User{}, fmt.Errorf("get person by authoritative email: %w", err)
	}

	return toDomainUser(row.ID, row.Email, row.HasIdentity, row.Name, row.AvatarUrl, row.DefaultCurrency, row.CreatedByUserID, row.CreatedAt, row.UpdatedAt, row.DeletedAt), nil
}

func (r *SignInRepositoryImpl) ListIdentitiesByUser(ctx context.Context, userID uuid.UUID) ([]domainidentity.Identity, error) {
	rows, err := r.queries.ListSignInIdentitiesByUser(ctx, pgtypeUUID(userID))
	if err != nil {
		return nil, fmt.Errorf("list identities by user: %w", err)
	}

	identities := make([]domainidentity.Identity, 0, len(rows))
	for _, row := range rows {
		identities = append(identities, toDomainIdentity(sqlc.SignInIdentity(row)))
	}

	return identities, nil
}

// ResolveSignIn turns a verified sign-in into the person who owns it. The same
// rule applies to both providers: the person already linked to the subject,
// else the placeholder whose address this sign-in may claim, else the member
// whose stored identity is authoritative for the same address, else a new
// person. A sign-in that proves a non-authoritative address never links to
// someone else, and a person created that way does not keep the address.
func (r *SignInRepositoryImpl) ResolveSignIn(ctx context.Context, input domainidentity.ResolveInput) (domainidentity.Resolved, error) {
	signIn := input.Identity
	signIn.Provider = signIn.NormalizedProvider()
	signIn.Subject = signIn.NormalizedSubject()
	signIn.Email = signIn.NormalizedEmail()
	if signIn.CreatedAt.IsZero() {
		signIn.CreatedAt = input.NewUser.CreatedAt
	}
	if signIn.UpdatedAt.IsZero() {
		signIn.UpdatedAt = input.NewUser.UpdatedAt
	}
	if !signIn.IsValid() {
		return domainidentity.Resolved{}, domainidentity.ErrInvalidSubject
	}

	var resolved domainidentity.Resolved

	// Two different subjects can prove the same address at once and race on the
	// unique email; the loser resolves again and sees the winner's person.
	for attempt := 0; ; attempt++ {
		resolved = domainidentity.Resolved{}
		txErr := r.transactor.InTx(ctx, r.queries, func(queries *sqlc.Queries) error {
			if err := queries.LockSignInSubject(ctx, signIn.LockKey()); err != nil {
				return err
			}

			existing, findErr := queries.GetSignInIdentity(ctx, sqlc.GetSignInIdentityParams{
				Provider: string(signIn.Provider),
				Subject:  signIn.Subject,
			})
			switch {
			case findErr == nil:
				return r.refreshSignIn(ctx, queries, existing, signIn, &resolved)
			case !isNoRows(findErr):
				return findErr
			}

			personID, resolveErr := r.resolvePerson(ctx, queries, signIn, input.NewUser, &resolved)
			if resolveErr != nil {
				return resolveErr
			}

			created, createErr := queries.CreateSignInIdentity(ctx, sqlc.CreateSignInIdentityParams{
				ID:                 pgtypeUUID(signIn.ID),
				UserID:             pgtypeUUID(personID),
				Provider:           string(signIn.Provider),
				Subject:            signIn.Subject,
				ClientID:           signIn.ClientID,
				Email:              pgtypeText(signIn.Email),
				EmailVerified:      signIn.EmailVerified,
				EmailAuthoritative: signIn.EmailAuthoritative,
				IsPrivateEmail:     signIn.IsPrivateEmail,
				RefreshToken:       pgtypeText(signIn.RefreshToken),
				CreatedAt:          pgtypeTimestamptz(signIn.CreatedAt),
				UpdatedAt:          pgtypeTimestamptz(signIn.UpdatedAt),
			})
			if createErr != nil {
				return fmt.Errorf("create identity: %w", createErr)
			}

			resolved.Identity = toDomainIdentity(created)
			resolved.User.HasIdentity = true
			return nil
		})
		if txErr == nil {
			return resolved, nil
		}
		if isUniqueViolation(txErr) && attempt == 0 {
			continue
		}

		return domainidentity.Resolved{}, fmt.Errorf("resolve sign-in: %w", txErr)
	}
}

// refreshSignIn records a repeat sign-in: the provider proves the same subject
// again and may have refreshed what it knows about the address.
func (r *SignInRepositoryImpl) refreshSignIn(
	ctx context.Context,
	queries *sqlc.Queries,
	existing sqlc.SignInIdentity,
	signIn domainidentity.Identity,
	resolved *domainidentity.Resolved,
) error {
	person, personErr := queries.GetUserByIdentity(ctx, sqlc.GetUserByIdentityParams{
		Provider: string(signIn.Provider),
		Subject:  signIn.Subject,
	})
	if personErr != nil {
		if isNoRows(personErr) {
			return domainidentity.ErrPersonDeleted
		}

		return personErr
	}

	live, liveErr := r.lockLiveUser(ctx, queries, uuidFromPgtype(person.ID), "")
	if liveErr != nil {
		return liveErr
	}

	params := sqlc.UpdateSignInIdentityOnSignInParams{
		ID:             existing.ID,
		ClientID:       signIn.ClientID,
		IsPrivateEmail: signIn.IsPrivateEmail,
		UpdatedAt:      pgtypeTimestamptz(signIn.UpdatedAt),
	}
	if signIn.Email != "" {
		params.Email = pgtypeText(signIn.Email)
		params.EmailVerified = nullableBool(signIn.EmailVerified)
		params.EmailAuthoritative = nullableBool(signIn.EmailAuthoritative)
	}
	if signIn.RefreshToken != "" {
		params.RefreshToken = pgtypeText(signIn.RefreshToken)
	}

	updated, updateErr := queries.UpdateSignInIdentityOnSignIn(ctx, params)
	if updateErr != nil {
		if isNoRows(updateErr) {
			return domainidentity.ErrPersonDeleted
		}

		return fmt.Errorf("update sign-in identity: %w", updateErr)
	}

	resolved.User = live
	resolved.Identity = toDomainIdentity(updated)
	return nil
}

// resolvePerson links a first sign-in to an existing person or creates one.
func (r *SignInRepositoryImpl) resolvePerson(
	ctx context.Context,
	queries *sqlc.Queries,
	signIn domainidentity.Identity,
	newUser domainuser.User,
	resolved *domainidentity.Resolved,
) (uuid.UUID, error) {
	if email := signIn.ClaimableEmail(); email != "" {
		claimed, claimErr := queries.ClaimPlaceholder(ctx, sqlc.ClaimPlaceholderParams{
			Email:     pgtypeText(email),
			Name:      pgtypeText(newUser.NormalizedName()),
			AvatarUrl: pgtypeText(newUser.AvatarURL),
			UpdatedAt: pgtypeTimestamptz(newUser.UpdatedAt),
		})
		switch {
		case claimErr == nil:
			resolved.User = toDomainUser(claimed.ID, claimed.Email, true, claimed.Name, claimed.AvatarUrl, claimed.DefaultCurrency, claimed.CreatedByUserID, claimed.CreatedAt, claimed.UpdatedAt, claimed.DeletedAt)
			return uuidFromPgtype(claimed.ID), nil
		case !isNoRows(claimErr):
			return uuid.Nil, claimErr
		}
	}

	if signIn.EmailAuthoritative && signIn.Email != "" {
		owner, ownerErr := queries.GetUserByAuthoritativeEmail(ctx, sqlc.GetUserByAuthoritativeEmailParams{
			Email:    signIn.Email,
			Provider: string(signIn.Provider),
		})
		switch {
		case ownerErr == nil:
			live, liveErr := r.lockLiveUser(ctx, queries, uuidFromPgtype(owner.ID), signIn.Email, signIn.Provider)
			switch {
			case errors.Is(liveErr, domainidentity.ErrPersonDeleted):
				// The candidate was deleted while this sign-in waited for its
				// lock; resolve as a new person below.
			case liveErr != nil:
				return uuid.Nil, liveErr
			case live.ID != uuid.Nil:
				resolved.User = live
				return live.ID, nil
			}
		case !isNoRows(ownerErr):
			return uuid.Nil, ownerErr
		}
	}

	personEmail := ""
	if signIn.EmailVerified && !signIn.IsPrivateEmail {
		personEmail = signIn.Email
	}
	if personEmail != "" {
		_, ownerErr := queries.GetUserByEmail(ctx, pgtypeText(personEmail))
		switch {
		case ownerErr == nil:
			personEmail = ""
		case !isNoRows(ownerErr):
			return uuid.Nil, ownerErr
		}
	}

	created, createErr := queries.CreateUser(ctx, sqlc.CreateUserParams{
		ID:              pgtypeUUID(newUser.ID),
		Email:           pgtypeText(personEmail),
		Name:            newUser.NormalizedName(),
		AvatarUrl:       newUser.AvatarURL,
		DefaultCurrency: newUser.NormalizedDefaultCurrency(),
		CreatedByUserID: pgtypeUUID(newUser.CreatedByUserID),
		CreatedAt:       pgtypeTimestamptz(newUser.CreatedAt),
		UpdatedAt:       pgtypeTimestamptz(newUser.UpdatedAt),
	})
	if createErr != nil {
		return uuid.Nil, fmt.Errorf("create person: %w", createErr)
	}

	resolved.User = toDomainUser(created.ID, created.Email, false, created.Name, created.AvatarUrl, created.DefaultCurrency, created.CreatedByUserID, created.CreatedAt, created.UpdatedAt, created.DeletedAt)
	return uuidFromPgtype(created.ID), nil
}

// lockLiveUser takes the person's row lock and rechecks the person under it.
// The read after the lock must still show an undeleted person, and the expected
// email when one is given.
func (r *SignInRepositoryImpl) lockLiveUser(ctx context.Context, queries *sqlc.Queries, userID uuid.UUID, email string, provider ...domainidentity.Provider) (domainuser.User, error) {
	locked, lockErr := queries.LockUserForSignIn(ctx, pgtypeUUID(userID))
	if lockErr != nil {
		if isNoRows(lockErr) {
			return domainuser.User{}, domainidentity.ErrPersonDeleted
		}

		return domainuser.User{}, fmt.Errorf("lock user for sign-in: %w", lockErr)
	}

	person, readErr := queries.GetUserByID(ctx, locked)
	if readErr != nil {
		if isNoRows(readErr) {
			return domainuser.User{}, domainidentity.ErrPersonDeleted
		}

		return domainuser.User{}, fmt.Errorf("read user after lock: %w", readErr)
	}
	if person.DeletedAt.Valid {
		return domainuser.User{}, domainidentity.ErrPersonDeleted
	}
	if email != "" && textFromPgtype(person.Email) != email {
		return domainuser.User{}, nil
	}
	if len(provider) > 0 {
		has, hasErr := queries.UserHasIdentityOfProvider(ctx, sqlc.UserHasIdentityOfProviderParams{
			UserID:   locked,
			Provider: string(provider[0]),
		})
		if hasErr != nil {
			return domainuser.User{}, hasErr
		}
		if has {
			return domainuser.User{}, nil
		}
	}

	return toDomainUser(person.ID, person.Email, person.HasIdentity, person.Name, person.AvatarUrl, person.DefaultCurrency, person.CreatedByUserID, person.CreatedAt, person.UpdatedAt, person.DeletedAt), nil
}

// pgxpool wraps a no-rows result in a proxy error, so match both forms.
func isNoRows(err error) bool {
	return errors.Is(err, pgx.ErrNoRows) || errors.Is(err, sql.ErrNoRows)
}

func isUniqueViolation(err error) bool {
	var pgErr *pgconn.PgError

	return errors.As(err, &pgErr) && pgErr.Code == "23505"
}
