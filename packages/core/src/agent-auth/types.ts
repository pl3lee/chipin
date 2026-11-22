import type { TokenResponseBody } from "./tokens";
import { issueAccessToken } from "./tokens";
import type { Registration } from "./repo";

export interface ClaimCeremony {
  user_code: string;
  /** Seconds until the user code expires. */
  expires_in: number;
  verification_uri: string;
  interval: number;
}

export interface TokenGrantSuccess {
  body: TokenResponseBody;
  registration: Registration;
  userId: string;
}

export interface RegistrationResponse {
  registration_id: string;
  registration_type: Registration["type"];
  identity_assertion?: string;
  assertion_expires?: string;
  pre_claim_scopes?: string[];
  post_claim_scopes?: string[];
  /** Present on the no-confirmation identity_assertion response. */
  scopes?: string[];
  claim_url?: string;
  claim_token?: string;
  claim_token_expires?: string;
  claim?: ClaimCeremony;
}

export interface InteractionRequiredBody {
  error: "interaction_required";
  error_description: string;
  registration_id: string;
  registration_type: Registration["type"];
  claim_url: string;
  claim_token: string;
  claim_token_expires: string;
  post_claim_scopes: string[];
  claim: ClaimCeremony;
}

export interface LoginRequiredBody {
  error: "login_required";
  error_description: string;
  max_age: number;
}

export type RegisterResult =
  | { kind: "registered"; body: RegistrationResponse }
  | { kind: "interaction_required"; body: InteractionRequiredBody }
  | { kind: "login_required"; body: LoginRequiredBody };

export type ClaimPollResult =
  | ({ kind: "token" } & TokenGrantSuccess)
  | { kind: "authorization_pending"; interval: number }
  | { kind: "slow_down"; interval: number }
  | { kind: "expired_token"; message: string };
