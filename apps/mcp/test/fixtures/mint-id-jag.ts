import { SignJWT, decodeProtectedHeader } from "jose";

/**
 * Demo fixture: mint an upstream ID-JAG for the identity_assertion registration path.
 *
 *   PUBLIC_BASE_URL=http://localhost:8080 AGENT_ID_JAG_HS256_SECRET=... \
 *     tsx test/fixtures/mint-id-jag.ts [--subject sub] [--email e] [--auth-age seconds]
 *
 * The mcp server trusts HS256 ID-JAGs signed with AGENT_ID_JAG_HS256_SECRET (falling back to
 * SESSION_SECRET), or RS256/ES256 via AGENT_ID_JAG_JWKS_URL.
 */
const args = process.argv.slice(2);
function arg(name: string, fallback: string): string {
  const index = args.indexOf(`--${name}`);
  return index >= 0 && args[index + 1] ? args[index + 1]! : fallback;
}

const base = (process.env.PUBLIC_BASE_URL ?? "http://localhost:8080").replace(/\/$/, "");
const secret = process.env.AGENT_ID_JAG_HS256_SECRET ?? process.env.SESSION_SECRET ?? "dev-only-change-me-please-32-chars-min";
const now = Math.floor(Date.now() / 1000);
const authAge = Number(arg("auth-age", "0"));
const email = arg("email", "agent-e2e@example.com");

const token = await new SignJWT({ email, email_verified: true, auth_time: now - authAge })
  .setProtectedHeader({ alg: "HS256", typ: "JWT" })
  .setIssuer(arg("issuer", "https://provider.example.com"))
  .setAudience(`${base}/`)
  .setSubject(arg("subject", "provider-subject-e2e"))
  .setJti(`jag-${Date.now()}-${Math.random().toString(36).slice(2)}`)
  .setIssuedAt(now)
  .setExpirationTime(now + 300)
  .sign(new TextEncoder().encode(secret));

if (process.argv.includes("--verbose")) {
  console.error(decodeProtectedHeader(token));
}
console.log(token);
