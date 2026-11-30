package identity

import (
	"context"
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
		if errors.Is(err, pgx.ErrNoRows) {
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
	row, err := r.queries.GetUserByAuthoritativeEmail(ctx, input.NormalizedEmail())
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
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
			case !errors.Is(findErr, pgx.ErrNoRows):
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
				return createErr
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
		if errors.Is(personErr, pgx.ErrNoRows) {
			return domainidentity.ErrPersonDeleted
		}

		return personErr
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
		return updateErr
	}

	resolved.User = toDomainUser(person.ID, person.Email, person.HasIdentity, person.Name, person.AvatarUrl, person.DefaultCurrency, person.CreatedByUserID, person.CreatedAt, person.UpdatedAt, person.DeletedAt)
	resolved.Identity = toDomainIdentity(updated)
	return nil
}

// resolvePerson finds or creates the person a first sign-in belongs to, and
// returns the id the identity row points at.
func (r *SignInRepositoryImpl) resolvePerson(
	ctx context.Context,
	queries *sqlc.Queries,
	signIn domainidentity.Identity,
	newUser domainuser.User,
	resolved *domainidentity.Resolved,
) (uuid.UUID, error) {
	if email := claimableEmail(signIn); email != "" {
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
		case !errors.Is(claimErr, pgx.ErrNoRows):
			return uuid.Nil, claimErr
		}
	}

	if signIn.EmailAuthoritative && signIn.Email != "" {
		owner, ownerErr := queries.GetUserByAuthoritativeEmail(ctx, signIn.Email)
		switch {
		case ownerErr == nil:
			resolved.User = toDomainUser(owner.ID, owner.Email, true, owner.Name, owner.AvatarUrl, owner.DefaultCurrency, owner.CreatedByUserID, owner.CreatedAt, owner.UpdatedAt, owner.DeletedAt)
			return uuidFromPgtype(owner.ID), nil
		case !errors.Is(ownerErr, pgx.ErrNoRows):
			return uuid.Nil, ownerErr
		}
	}

	personEmail := ""
	if signIn.EmailAuthoritative {
		personEmail = signIn.Email
	}
	if personEmail != "" {
		_, ownerErr := queries.GetUserByEmail(ctx, pgtypeText(personEmail))
		switch {
		case ownerErr == nil:
			// The address belongs to someone whose identity is not authoritative
			// for it; it cannot become this new person's address either.
			personEmail = ""
		case !errors.Is(ownerErr, pgx.ErrNoRows):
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
		return uuid.Nil, createErr
	}

	resolved.User = toDomainUser(created.ID, created.Email, false, created.Name, created.AvatarUrl, created.DefaultCurrency, created.CreatedByUserID, created.CreatedAt, created.UpdatedAt, created.DeletedAt)
	return uuidFromPgtype(created.ID), nil
}

// claimableEmail is the address this provider may claim a placeholder by:
// Google keeps its present rule (the verified address), Apple needs an address
// it verified and the person did not hide.
func claimableEmail(signIn domainidentity.Identity) string {
	if signIn.Email == "" {
		return ""
	}
	if signIn.Provider == domainidentity.ProviderApple && !signIn.EmailAuthoritative {
		return ""
	}

	return signIn.Email
}

func isUniqueViolation(err error) bool {
	var pgErr *pgconn.PgError

	return errors.As(err, &pgErr) && pgErr.Code == "23505"
}
