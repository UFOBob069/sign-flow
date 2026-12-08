/**
 * Closing a lead stops outbound texts. Contract reminders stop for every close,
 * including signed. Other documents (HIPAA, SAR, disbursement) keep reminding
 * a signed client, and stop when the file is lost or referred.
 */

export type ReminderStopScope = "none" | "contracts" | "all";

const PRACTICE_TEST_TAIL = "7654183805";

export function isPracticeTestPhone(phone: string | null | undefined): boolean {
  const digits = String(phone || "").replace(/\D/g, "");
  return digits.endsWith(PRACTICE_TEST_TAIL);
}

export function reminderStopScopeForLead(
  lead: {
    signed_case?: boolean | null;
    case_id?: string | null;
    lead_status?: string | null;
    close_reason?: string | null;
  } | null,
): ReminderStopScope {
  if (!lead) return "none";
  const status = String(lead.lead_status || "");
  const lostOrReferred = status === "Lost" || status === "Referred";
  const signedClient =
    Boolean(lead.signed_case || lead.case_id) || status === "Signed" || status === "Promoted";
  const closed = lostOrReferred || signedClient || Boolean(lead.close_reason);
  if (!closed) return "none";
  if (lostOrReferred || (Boolean(lead.close_reason) && lead.close_reason !== "signed" && !signedClient)) {
    return "all";
  }
  return "contracts";
}
