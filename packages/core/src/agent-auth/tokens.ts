import { sha256, randomToken } from "../crypto";
import { signIdentityAssertion } from "./assertions";
import { ACCESS_TOKEN_TTL_SECONDS } from "./config";
import { createAccessToken, setIdentityAssertionJti, touchRegistration, type Registration } from "./repo";

export interface TokenResponseBody {
  access_token: string;
  token_type: "Bearer";
  expires_in: number;
  scope: string;
  identity_assertion?: string;
  assertion_expires?: string;
}

export interface IssuedToken {
  accessToken: string;
  expiresIn: number;
  scopes: string[];
  expiresAt: Date;
}

/**
 * Mint an opaque access token: 32 random bytes handed back once, stored only as a SHA-256 hash,
 * one hour TTL.
 */
export async function issueAccessToken(input: {
  registration: Registration;
  userId: string | null;
  scopes: string[];
}): Promise<IssuedToken> {
  const accessToken = randomToken(32);
  const expiresAt = new Date(Date.now() + ACCESS_TOKEN_TTL_SECONDS * 1000);
  await createAccessToken({
    registrationId: input.registration.id,
    userId: input.userId,
    tokenHash: sha256(accessToken),
    scopes: input.scopes,
    expiresAt,
  });
  await touchRegistration(input.registration.id);
  return { accessToken, expiresIn: ACCESS_TOKEN_TTL_SECONDS, scopes: input.scopes, expiresAt };
}

/** Sign an identity assertion for a registration and remember its `jti` (only the newest is valid). */
export async function mintIdentityAssertion(
  registration: Registration,
  options: { scopes: string[]; emailVerified?: boolean; authTime?: number },
) {
  const signed = await signIdentityAssertion(registration, options);
  await setIdentityAssertionJti(registration.id, signed.jti);
  return signed;
}

export function tokenResponse(input: {
  issued: IssuedToken;
  assertion?: { assertion: string; expiresAt: Date };
}): TokenResponseBody {
  return {
    access_token: input.issued.accessToken,
    token_type: "Bearer",
    expires_in: input.issued.expiresIn,
    scope: input.issued.scopes.join(" "),
    ...(input.assertion
      ? {
          identity_assertion: input.assertion.assertion,
          assertion_expires: input.assertion.expiresAt.toISOString(),
        }
      : {}),
  };
}
