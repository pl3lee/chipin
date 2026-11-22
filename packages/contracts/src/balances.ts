import type { MemberRef } from "./common";
import type { TransferDTO } from "./groups";

/** Signed-in user's aggregate position: owed and owing are independent figures. */
export interface BalanceSummaryDTO {
  currency: string;
  youAreOwedMinor: number;
  youOweMinor: number;
  netMinor: number;
  netThisMonthMinor: number;
}

export interface BalanceMemberDTO extends MemberRef {
  /** Positive means this member is owed money, negative means they owe. */
  amountMinor: number;
  /** Set for guests and per-group rows; null when aggregated across groups. */
  groupId?: string | null;
}

export interface BalanceGroupDTO {
  groupId: string;
  name: string;
  emoji: string;
  currency: string;
  members: BalanceMemberDTO[];
  transfers: TransferDTO[];
}

export interface BalancesDTO extends BalanceSummaryDTO {
  /** Global rows: registered people keyed by userId, guests by group-scoped member id. */
  members: BalanceMemberDTO[];
  transfers: TransferDTO[];
  groups: BalanceGroupDTO[];
}
