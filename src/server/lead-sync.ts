import { isPracticeTestPhone, reminderStopScopeForLead, type ReminderStopScope } from "@/lib/closed-lead-reminders";
import type { SigningRequest } from "@/types/models";

// Sign Flow stays on Firestore. When a contract is sent, reminded, or signed,
// the same phone is updated on the shared Docket lead so Intake Manager can
// show it. No-op until LEADS_SUPABASE_URL and a server secret are set.
// Prefer LEADS_SUPABASE_SECRET_KEY (sb_secret_…) over the legacy
// LEADS_SUPABASE_SERVICE_ROLE_KEY (JWT). Do not use the publishable /
// anon key here — lead writes bypass RLS and need a secret key.

type LeadRow = {
  id: string;
  lead_name: string | null;
  signed_case: boolean;
  lead_status: string;
  agreement_status: string | null;
  agreement_sent_at: string | null;
  agreement_reminder_count: number | null;
  agreement_next_reminder_at: string | null;
  agreement_via_sms: boolean | null;
  agreement_via_email: boolean | null;
  callrail_tags: string[] | null;
  close_reason: string | null;
  case_id: string | null;
  identity_status: string | null;
  created_at: string | null;
};

const CLOSED_LEAD = new Set(["Lost", "Referred", "Promoted", "Signed"]);

function officialName(value: string | null | undefined): string | null {
  const name = String(value || "").replace(/\s+/g, " ").trim();
  if (name.length < 3 || /^(null|undefined|unknown|client|n\/a|na)$/i.test(name)) return null;
  return name;
}

function nameTokens(value: string): string[] {
  return value
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z\s]/g, " ")
    .split(/\s+/)
    .filter((part) => part.length > 1);
}

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * A contract finished before this lead existed belongs to an earlier matter.
 * A return call from a client who already signed must stay movable to not-a-lead.
 * Same-day leads still pick up a contract sent shortly before the row was created.
 */
export function contractPredatesLead(
  leadCreatedAt: string | null | undefined,
  sentAt: string | null | undefined,
  completedAt: string | null | undefined,
): boolean {
  const opened = Date.parse(String(leadCreatedAt || ""));
  if (!Number.isFinite(opened)) return false;
  const moments = [sentAt, completedAt]
    .map((value) => Date.parse(String(value || "")))
    .filter((value) => Number.isFinite(value));
  if (!moments.length) return false;
  return opened - Math.min(...moments) > DAY_MS;
}

/** A short staff name ("Britt") still matches the contract ("Britt Udemi"). A different first name does not. */
export function sameClientName(left: string | null | undefined, right: string | null | undefined): boolean {
  const a = nameTokens(officialName(left) || "");
  const b = nameTokens(officialName(right) || "");
  if (!a.length || !b.length) return false;
  const [shorter, longer] = a.length <= b.length ? [a, b] : [b, a];
  const pool = new Set(longer);
  return shorter.every((token) => pool.has(token));
}

function unresponsiveTags(tags: string[] | null): string[] {
  const next = (tags ?? []).filter((tag) => tag !== "QUALIFIED YES");
  if (!next.includes("QUALIFIED NO")) next.push("QUALIFIED NO");
  if (!next.includes("NQ: Unresponsive")) next.push("NQ: Unresponsive");
  return next;
}

function deliveryFlags(req: SigningRequest): { sms: boolean; email: boolean } {
  if (req.sentViaSms || req.sentViaEmail) {
    return { sms: Boolean(req.sentViaSms), email: Boolean(req.sentViaEmail) };
  }
  if (!req.reminderEnabled) return { sms: false, email: false };
  return { sms: Boolean(req.phone?.trim()), email: Boolean(req.email) };
}

let backfilled = false;

/** Docket Supabase server key: new `sb_secret_…` or legacy `service_role` JWT. */
function leadsSupabaseSecretKey(): string {
  return (
    process.env.LEADS_SUPABASE_SECRET_KEY?.trim() ||
    process.env.LEADS_SUPABASE_SERVICE_ROLE_KEY?.trim() ||
    ""
  );
}

export function leadsSyncConfigured(): boolean {
  return Boolean(process.env.LEADS_SUPABASE_URL?.trim() && leadsSupabaseSecretKey());
}

function toE164(phone: string | null | undefined): string | null {
  const digits = String(phone || "").replace(/\D/g, "");
  if (digits.length === 10) return `+1${digits}`;
  if (digits.length === 11 && digits.startsWith("1")) return `+${digits}`;
  return null;
}

export function isContract(req: SigningRequest): boolean {
  if (
    req.formKind === "hipaa" ||
    req.formKind === "sar" ||
    req.formKind === "disbursement" ||
    req.formKind === "adhoc"
  ) {
    return false;
  }
  if (req.formKind === "contract") return true;
  if (/hipaa|disbursement|\bsar\b|^\s*Adhoc\b/i.test(req.templateName || "")) return false;
  if (/contract|retainer|contingency/i.test(req.templateName || "")) return true;
  // Older requests have no form kind. They are the representation contract.
  return !req.formKind;
}

function sameInstant(left: string | null | undefined, right: string | null | undefined): boolean {
  if (!left && !right) return true;
  if (!left || !right) return false;
  const a = Date.parse(left);
  const b = Date.parse(right);
  if (Number.isNaN(a) || Number.isNaN(b)) return left === right;
  return a === b;
}

function baseUrl(): string {
  return String(process.env.LEADS_SUPABASE_URL || "").replace(/\/$/, "");
}

async function rest(path: string, init?: RequestInit): Promise<Response> {
  const key = leadsSupabaseSecretKey();
  return fetch(`${baseUrl()}/rest/v1/${path}`, {
    ...init,
    headers: {
      apikey: key,
      Authorization: `Bearer ${key}`,
      "Content-Type": "application/json",
      ...(init?.headers ?? {}),
    },
  });
}

const LEAD_SELECT =
  "id,lead_name,signed_case,lead_status,close_reason,case_id,identity_status,created_at,agreement_status,agreement_sent_at,agreement_reminder_count,agreement_next_reminder_at,agreement_via_sms,agreement_via_email,callrail_tags";

function pickLead(rows: LeadRow[]): LeadRow | null {
  if (!rows.length) return null;
  const open = rows.find(
    (row) =>
      !row.signed_case &&
      !["Lost", "Referred", "Promoted", "Signed"].includes(row.lead_status),
  );
  return open ?? rows[0];
}

async function findLeadByPhone(phone: string): Promise<LeadRow | null> {
  const response = await rest(
    `leads?phone_e164=eq.${encodeURIComponent(phone)}&select=${LEAD_SELECT}&order=created_at.desc&limit=8`,
  );
  if (!response.ok) {
    const detail = await response.text();
    throw new Error(`Lead lookup failed (${response.status}): ${detail.slice(0, 180)}`);
  }
  return pickLead((await response.json()) as LeadRow[]);
}

async function findLeadByEmail(email: string): Promise<LeadRow | null> {
  const normalized = email.trim().toLowerCase();
  if (!normalized || !normalized.includes("@")) return null;
  const response = await rest(
    `leads?email=ilike.${encodeURIComponent(normalized)}&select=${LEAD_SELECT}&order=created_at.desc&limit=8`,
  );
  if (!response.ok) {
    const detail = await response.text();
    throw new Error(`Lead email lookup failed (${response.status}): ${detail.slice(0, 180)}`);
  }
  return pickLead((await response.json()) as LeadRow[]);
}

/** Phone first (SMS path). Email-only contracts fall back to the lead email. */
async function findLeadForRequest(req: SigningRequest): Promise<LeadRow | null> {
  const phone = toE164(req.phone);
  if (phone) {
    const byPhone = await findLeadByPhone(phone);
    if (byPhone) return byPhone;
  }
  if (req.email?.trim()) return findLeadByEmail(req.email);
  return null;
}

/** Closed leads do not get another signing text. Open leads, and numbers with no lead, still do. */
export async function reminderStopForSigningRequest(req: SigningRequest): Promise<ReminderStopScope> {
  if (isPracticeTestPhone(req.phone)) return "none";
  if (!leadsSyncConfigured()) return "none";
  try {
    const lead = await findLeadForRequest(req);
    return reminderStopScopeForLead(lead);
  } catch (error) {
    console.error(
      "[lead-sync] Could not check whether the lead is closed",
      error instanceof Error ? error.message : error,
    );
    return "none";
  }
}

export async function reminderStopForPhone(phone: string): Promise<ReminderStopScope> {
  if (isPracticeTestPhone(phone)) return "none";
  if (!leadsSyncConfigured()) return "none";
  const e164 = toE164(phone);
  if (!e164) return "none";
  try {
    const lead = await findLeadByPhone(e164);
    return reminderStopScopeForLead(lead);
  } catch (error) {
    console.error(
      "[lead-sync] Could not check whether the lead is closed",
      error instanceof Error ? error.message : error,
    );
    return "none";
  }
}

export async function syncSigningRequestToLead(req: SigningRequest): Promise<void> {
  if (!leadsSyncConfigured() || !isContract(req)) return;
  const meaningful = Boolean(req.sentAt) || req.status === "signed" || req.status === "completed";
  if (!meaningful) return;
  const phone = toE164(req.phone);
  if (!phone && !req.email?.trim()) return;

  const lead = await findLeadForRequest(req);
  if (!lead) return;
  if (contractPredatesLead(lead.created_at, req.sentAt, req.completedAt)) return;

  const incomingSent = req.sentAt;
  const storedSent = lead.agreement_sent_at;
  const incomingIsOlder =
    Boolean(storedSent && incomingSent && Date.parse(storedSent) > Date.parse(incomingSent));
  const incomingSigned = req.status === "signed" || req.status === "completed";
  const official = officialName(req.clientName);
  // Staff confirmed this client's name. A contract for someone else on the same
  // phone must not rename them or undo a signature they already completed.
  const differentConfirmedClient = Boolean(
    lead.identity_status === "confirmed" &&
      official &&
      officialName(lead.lead_name) &&
      !sameClientName(official, lead.lead_name),
  );
  const signedNameMatchesLead = Boolean(
    lead.identity_status === "confirmed" && official && sameClientName(official, lead.lead_name),
  );
  // A later contract for a different person can leave agreement_sent_at newer than
  // this signature. Still close the lead when the signed name is the confirmed client.
  const reapplyMatchingSignature = Boolean(
    incomingIsOlder && incomingSigned && !lead.signed_case && signedNameMatchesLead,
  );
  // An older completed request (wrong-name signature, then corrected send) must not
  // re-close a lead staff unmarked — or overwrite a newer unsigned contract.
  if (incomingIsOlder && !incomingSigned) return;
  if (incomingIsOlder && incomingSigned && !lead.signed_case && !reapplyMatchingSignature) return;

  const nextStatus = req.status;
  const nextCount = req.reminderCount ?? 0;
  const nextReminder = req.nextReminderAt;
  const via = deliveryFlags(req);
  const nameNeedsUpdate = Boolean(official && (lead.lead_name || "").replace(/\s+/g, " ").trim() !== official);
  const leadAgreement = (lead.agreement_status || "").toLowerCase();
  if (
    differentConfirmedClient &&
    (lead.signed_case || leadAgreement === "signed" || leadAgreement === "completed")
  ) {
    return;
  }
  const remindersFinished = !req.nextReminderAt && nextCount > 0;
  const seriesStillOpen = req.status === "sent" || req.status === "viewed";
  const seriesCancelled = req.status === "cancelled" || req.status === "expired";
  // Staff reopened after this series already finished — do not keep slamming Lost.
  const seriesAlreadySettledOnLead =
    leadAgreement === "reopened" ||
    (["cancelled", "expired"].includes(leadAgreement) &&
      (lead.agreement_reminder_count ?? 0) >= 6 &&
      !lead.agreement_next_reminder_at);
  const seriesDone =
    !incomingSigned &&
    remindersFinished &&
    !lead.signed_case &&
    !CLOSED_LEAD.has(lead.lead_status) &&
    !seriesAlreadySettledOnLead &&
    ((seriesStillOpen && Boolean(req.manualFollowUp)) || (seriesCancelled && nextCount >= 6));
  // Corrected contract sent after a prior completion — void the old signature on the lead.
  const newerSendSupersedesSignature = Boolean(
    !differentConfirmedClient &&
      !incomingSigned &&
      seriesStillOpen &&
      lead.signed_case &&
      incomingSent &&
      storedSent &&
      Date.parse(incomingSent) > Date.parse(storedSent),
  );
  const unchanged =
    lead.agreement_status === nextStatus &&
    (lead.agreement_reminder_count ?? 0) === nextCount &&
    sameInstant(lead.agreement_next_reminder_at, nextReminder) &&
    sameInstant(lead.agreement_sent_at, incomingSent) &&
    lead.agreement_via_sms === via.sms &&
    lead.agreement_via_email === via.email &&
    !nameNeedsUpdate &&
    !seriesDone &&
    !newerSendSupersedesSignature &&
    (!incomingSigned || lead.signed_case);

  if (unchanged) return;

  const patch: Record<string, unknown> = {};
  if (!incomingIsOlder || reapplyMatchingSignature) {
    // Keep "reopened" so an old cancelled series cannot overwrite staff reopen.
    if (!(leadAgreement === "reopened" && seriesCancelled && !incomingSigned)) {
      patch.agreement_status = nextStatus;
    }
    patch.agreement_sent_at = incomingSent;
    patch.agreement_last_reminder_at = req.lastReminderAt;
    patch.agreement_next_reminder_at = nextReminder;
    patch.agreement_reminder_count = nextCount;
    patch.agreement_signing_url = req.signingUrl;
    patch.agreement_via_sms = via.sms;
    patch.agreement_via_email = via.email;
    if (official && nameNeedsUpdate && !differentConfirmedClient) patch.lead_name = official;
  }
  const practiceTest = phone === "+17654183805";
  if (seriesDone && !practiceTest) {
    patch.lead_status = "Lost";
    patch.close_reason = "no_response";
    patch.follow_up = false;
    patch.sequence = "stop";
    patch.qualified = false;
    patch.close_suggestion = null;
    patch.callrail_tags = unresponsiveTags(lead.callrail_tags);
  }
  if (newerSendSupersedesSignature && !practiceTest) {
    patch.signed_case = false;
    patch.signed_at = null;
    patch.date_signed = null;
    patch.follow_up = true;
    patch.sequence = null;
    patch.callrail_tags = (lead.callrail_tags ?? []).filter((tag) => tag !== "CVR SIGNED");
    if (lead.lead_status === "Signed") {
      patch.lead_status = "Working";
      patch.close_reason = null;
    }
  } else if (incomingSigned && !lead.signed_case && !practiceTest) {
    patch.signed_case = true;
    patch.signed_at = req.completedAt || req.updatedAt;
    patch.follow_up = false;
    patch.form_fill_closed_at = req.completedAt || req.updatedAt;
    if (lead.lead_status !== "Promoted") patch.lead_status = "Signed";
    const signedOn = req.completedAt || req.updatedAt;
    if (signedOn) patch.date_signed = signedOn.slice(0, 10);
  }
  if (!Object.keys(patch).length) return;

  const saved = await rest(`leads?id=eq.${lead.id}`, {
    method: "PATCH",
    headers: { Prefer: "return=minimal" },
    body: JSON.stringify(patch),
  });
  if (!saved.ok) {
    const detail = await saved.text();
    throw new Error(`Lead update failed (${saved.status}): ${detail.slice(0, 180)}`);
  }

  const eventType = incomingSigned
    ? "agreement_signed"
    : seriesDone
      ? "no_response"
      : nameNeedsUpdate && lead.agreement_status === nextStatus
        ? "name_corrected"
        : nextCount > (lead.agreement_reminder_count ?? 0)
          ? "agreement_reminder"
          : "agreement_sent";
  const noted = await rest("lead_events", {
    method: "POST",
    headers: { Prefer: "return=minimal" },
    body: JSON.stringify({
      lead_id: lead.id,
      event_type: eventType,
      actor: "sign-flow",
      payload: {
        signing_request_id: req.id,
        status: nextStatus,
        reminder_count: nextCount,
        next_reminder_at: nextReminder,
        last_reminder_at: req.lastReminderAt,
        via_sms: via.sms,
        via_email: via.email,
        lead_name: official,
      },
    }),
  });
  if (!noted.ok) {
    const detail = await noted.text();
    console.error(`[lead-sync] Event was not saved (${noted.status}): ${detail.slice(0, 180)}`);
  }

  if ((incomingSigned && !lead.signed_case) || seriesDone) {
    await rest(`lead_jobs?lead_id=eq.${lead.id}&status=eq.pending`, {
      method: "PATCH",
      headers: { Prefer: "return=minimal" },
      body: JSON.stringify({
        status: "skipped",
        detail: seriesDone ? "Sign Flow reminder series finished with no signature." : "Client signed in Sign Flow.",
      }),
    });
  }
}

export async function syncContractSignals(requests: SigningRequest[]): Promise<void> {
  if (!leadsSyncConfigured() || backfilled) return;
  backfilled = true;
  const contracts = requests
    .filter((req) => isContract(req) && (req.sentAt || req.status === "signed" || req.status === "completed"))
    .sort((a, b) => String(a.updatedAt || "").localeCompare(String(b.updatedAt || "")));
  let mirrored = 0;
  for (const req of contracts) {
    try {
      await syncSigningRequestToLead(req);
      mirrored += 1;
    } catch (error) {
      console.error("[lead-sync] Could not mirror a contract", req.id, error instanceof Error ? error.message : error);
    }
  }
  if (mirrored) console.log(`[lead-sync] Checked ${mirrored} contract requests against the lead table`);
}
