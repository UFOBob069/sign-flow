/**
 * Firestore-aligned domain types for Sign Flow.
 * DocuSeal is the system of record for templates, signing sessions, and signed PDFs.
 * Firestore tracks firms, lead workflow, signing request state, reminders, and communication history.
 */

/** Staff-facing firm (no secrets). Ramos James is seeded as `ramos-james`. */
export type Firm = {
  id: string;
  name: string;
  slug: string;
  logoUrl: string | null;
  /**
   * Emails and/or domains that may switch to this firm.
   * Empty on the default firm = all logged-in staff.
   * Empty on any other firm = global admins only.
   */
  memberEmails: string[];
  createdAt: string;
  updatedAt: string;
};

/** Quo/OpenPhone workspace number (imported via API; safe to show in UI). */
export type QuoPhoneNumberOption = {
  /** Quo phone number id (`PN…`). */
  id: string;
  /** E.164 number. */
  number: string;
  /** Display name from Quo. */
  name: string;
};

/** Server-only per-firm integration credentials. Never sent to the browser. */
export type FirmSecrets = {
  firmId: string;
  docusealApiUrl: string | null;
  docusealApiKey: string | null;
  docusealAdminBaseUrl: string | null;
  /**
   * Email of the DocuSeal account user that owns the API key.
   * Required to mint embedded builder JWTs (ad-hoc field placement).
   */
  docusealUserEmail: string | null;
  docusealWebhookSecret: string | null;
  quoApiKey: string | null;
  /** @deprecated Prefer imported `quoPhoneNumbers` + defaults. Kept as fallback. */
  quoFromNumber: string | null;
  /** @deprecated Prefer `quoDefaultContractPhoneNumberId` / `quoDefaultGeneralPhoneNumberId`. */
  quoPhoneNumberId: string | null;
  /** Imported Quo workspace numbers (from GET /v1/phone-numbers). */
  quoPhoneNumbers: QuoPhoneNumberOption[] | null;
  /**
   * Subset of `quoPhoneNumbers` ids staff may pick on send forms.
   * `null` = all imported (legacy until an admin narrows the list).
   */
  quoSelectablePhoneNumberIds: string[] | null;
  /** Default from-number for contract sends (`PN…`). */
  quoDefaultContractPhoneNumberId: string | null;
  /** Default from-number for HIPAA / SAR / Disbursement / other sends (`PN…`). */
  quoDefaultGeneralPhoneNumberId: string | null;
  /** Quo/OpenPhone webhook signing secret (whsec_…) for this firm’s STOP webhook. */
  quoWebhookSecret: string | null;
  updatedAt: string;
};

export type SupportedLanguage = "en" | "es";

export type LeadStatus = "new" | "signing_sent" | "signed" | "archived" | "lost";

export type Lead = {
  id: string;
  /** Missing on legacy Ramos James rows — treated as the default firm. */
  firmId?: string | null;
  clientName: string;
  phone: string | null;
  email: string | null;
  language: SupportedLanguage;
  source: string;
  createdAt: string;
  updatedAt: string;
  assignedTo: string | null;
  status: LeadStatus;
};

export type SigningStatus =
  | "draft"
  | "sent"
  | "viewed"
  | "completed"
  | "signed"
  | "expired"
  | "failed"
  | "cancelled";

export type DeliveryMethod = "sms" | "email";

export type SigningEventType =
  | "created"
  | "sms_sent"
  | "email_sent"
  | "viewed"
  | "signed"
  | "downloaded"
  | "dropbox_saved"
  | "slack_posted"
  | "reminder_sent"
  | "reminders_stopped"
  | "synced"
  | "cancelled"
  | "deleted"
  | "failed";

export type SigningFormKind = "contract" | "sar" | "hipaa" | "disbursement" | "adhoc";

export type HipaaFormPrefill = {
  lastName: string;
  firstName: string;
  middleName: string | null;
  otherName: string | null;
  /** yyyy-MM-dd */
  dateOfBirth: string | null;
  address: string | null;
  city: string | null;
  state: string | null;
  zipCode: string | null;
  phone: string | null;
  altPhone: string | null;
  email: string | null;
  legalAcknowledged: boolean;
  allHealthAcknowledged: boolean;
  isMinor: boolean;
  nameAuthorizedRepForMinor: string | null;
  minorRepParent: boolean;
  minorRepGuardian: boolean;
  minorRepOther: boolean;
};

export type SigningRequest = {
  id: string;
  /** Missing on legacy Ramos James rows — treated as the default firm. */
  firmId?: string | null;
  leadId: string;
  clientName: string;
  phone: string | null;
  email: string | null;
  language: SupportedLanguage;
  /** DocuSeal template id (integer from DocuSeal API). */
  templateId: number;
  templateName: string;
  /** Date of loss (yyyy-MM-dd) for contract pre-fill; used on RJL English/Spanish 2026 templates. */
  dateOfLoss: string | null;
  /** contract | sar | hipaa — derived from template when sent. */
  formKind: SigningFormKind | null;
  /** Stored HIPAA intake fields when formKind is hipaa. */
  hipaaPrefill: HipaaFormPrefill | null;
  docusealSubmissionId: number | null;
  docusealSubmitterId: number | null;
  /** Primary signing link (DocuSeal embed / slug URL). */
  signingUrl: string | null;
  status: SigningStatus;
  sentViaSms: boolean;
  sentViaEmail: boolean;
  /** Quo from-number id (`PN…`) used for SMS on this request (reminders reuse it). */
  quoPhoneNumberId?: string | null;
  reminderEnabled: boolean;
  reminderCount: number;
  nextReminderAt: string | null;
  lastReminderAt: string | null;
  completedAt: string | null;
  /** DocuSeal-hosted URLs (metadata only; not binary in Firestore). */
  signedPdfUrl: string | null;
  auditCertificateUrl: string | null;
  dropboxFolderPath: string | null;
  dropboxSignedPdfPath: string | null;
  dropboxAuditPath: string | null;
  /** Optional Dropbox preview/share links for staff. */
  dropboxSignedPdfLink: string | null;
  dropboxAuditLink: string | null;
  /** After automated reminder cadence ends, surface in “needs follow-up” filters. */
  manualFollowUp: boolean;
  sentAt: string | null;
  lastActivityAt: string | null;
  createdAt: string;
  updatedAt: string;
  /** Legacy soft-hide; prefer `status: "cancelled"`. Still honored when reading old rows. */
  deletedAt?: string | null;
  /** Caller's own id (e.g. inbound AI intake id) for requests created via /api/intake; enables status callbacks. */
  externalRef?: string | null;
  /** Where status changes for this request are POSTed (set by the /api/intake caller). */
  externalCallbackUrl?: string | null;
};

export type SigningEvent = {
  id: string;
  firmId?: string | null;
  signingRequestId: string;
  leadId: string;
  type: SigningEventType;
  timestamp: string;
  metadata: Record<string, unknown>;
};

/** DocuSeal template row (from API, not persisted in Firestore). */
export type DocuSealTemplateSummary = {
  id: number;
  name: string;
  slug: string | null;
  archivedAt: string | null;
  updatedAt: string | null;
  folderName: string | null;
  adminUrl: string | null;
};

/** Placeholders: `{{clientName}}`, `{{url}}`, `{{firm}}` — `{{firm}}` uses `firmName`. */
export type CommunicationTemplates = {
  /** Value substituted for `{{firm}}` in all templates (SMS, email, HTML wordmark). */
  firmName: string;
  /** Optional absolute URL to your logo image (shown in HTML emails). If empty, falls back to `/rj-logo.svg` when `SIGNFLOW_EMAIL_PUBLIC_ORIGIN` is set. */
  firmLogoUrl: string;
  signingSmsTemplate: string;
  signingEmailSubjectTemplate: string;
  signingEmailBodyTemplate: string;
  /** Plain text shown in the HTML email footer (escaped). Supports {{clientName}}, {{url}}, {{firm}}. */
  emailHtmlFooterTemplate: string;
  reminderSmsTemplate: string;
  reminderEmailSubjectTemplate: string;
  reminderEmailBodyTemplate: string;
  /** Used when signing request `language` is `es` (falls back to English if blank). */
  signingSmsTemplateEs: string;
  signingEmailSubjectTemplateEs: string;
  signingEmailBodyTemplateEs: string;
  emailHtmlFooterTemplateEs: string;
  reminderSmsTemplateEs: string;
  reminderEmailSubjectTemplateEs: string;
  reminderEmailBodyTemplateEs: string;
  /** Contract-only copy. Empty = use the general templates above. */
  signingSmsTemplateContract: string;
  signingSmsTemplateContractEs: string;
  reminderSmsTemplateContract: string;
  reminderSmsTemplateContractEs: string;
  signingEmailSubjectTemplateContract: string;
  signingEmailBodyTemplateContract: string;
  signingEmailSubjectTemplateContractEs: string;
  signingEmailBodyTemplateContractEs: string;
  reminderEmailSubjectTemplateContract: string;
  reminderEmailBodyTemplateContract: string;
  reminderEmailSubjectTemplateContractEs: string;
  reminderEmailBodyTemplateContractEs: string;
};

/** Sent when DocuSeal marks a submission completed. Editable in Admin → Messages. */
export type CompletionNotificationSettings = {
  thankYouSmsEnabled: boolean;
  thankYouSmsTemplate: string;
  /** Used when request `language` is `es` (falls back to English if blank). */
  thankYouSmsTemplateEs: string;
  /** Comma- or newline-separated team inboxes notified on completion. */
  teamNotificationEmails: string;
  teamCompletedEmailSubjectTemplate: string;
  teamCompletedEmailBodyTemplate: string;
};

/** Client-facing signing link delivery (initial send, resend, reminders). Not completion/team notifications. */
export type OutboundDeliverySettings = {
  signingSmsEnabled: boolean;
  signingEmailEnabled: boolean;
};

/**
 * One step in the automated follow-up sequence.
 * Step 0 is the day-0 nudge (uses `minutesAfterSend`); steps 1+ use `day` + `hour`.
 */
export type ReminderStep = {
  /** Calendar day offset from the send date. 0 = same day (uses `minutesAfterSend` instead of `hour`). */
  day: number;
  /** US Central hour (7–20) to send on for day ≥ 1 steps. Ignored for day 0. */
  hour: number;
  /** Minutes after send (day-0 step only). Ignored for day ≥ 1. */
  minutesAfterSend?: number;
  /** SMS template for this step (English). Supports {{clientName}}, {{url}}, {{firm}}. Empty = use default reminder template. */
  smsTemplate: string;
  /** SMS template for this step (Spanish). Empty = use English. */
  smsTemplateEs: string;
};

/** Drives `computeNextReminderAt` when present on `AppSettings`. */
export type ReminderScheduleSettings = {
  /** Day-0 follow-up: minutes after the initial send (second text the same day). */
  firstReminderAfterSendMinutes: number;
  /** Local hour US Central (7–20) for calendar-day follow-ups (default for steps without explicit hour). */
  secondReminderLocalHour: number;
  /**
   * Calendar days after the send day for reminders after the day-0 short delay.
   * Example `[1, 2, 3, 5, 7]` → texts on day 1, 2, 3, 5, and 7 at `secondReminderLocalHour`.
   */
  followUpDaysAfterSend: number[];
  /**
   * @deprecated Ignored when `followUpDaysAfterSend` is set. Kept so older Firestore docs still merge cleanly.
   */
  thirdReminderHoursAfterSecond?: number;
  /** Cap on automated reminders after the initial send (includes the day-0 short delay). */
  maxAutoReminders: number;
  /** General sequence (HIPAA, SAR, disbursement, and any non-contract). */
  steps?: ReminderStep[];
  /** Contract-only sequence. Falls back to `steps` until saved separately. */
  contractSteps?: ReminderStep[];
};

export type AppSettings = {
  /** Firm id. Legacy singleton used `"default"` (mapped to Ramos James). */
  id: string;
  docusealConfigured: boolean;
  smsConfigured: boolean;
  dropboxConfigured: boolean;
  slackWebhookConfigured: boolean;
  emailConfigured: boolean;
  updatedAt: string;
  /** Editable from Admin → Messages & reminders; merged with code defaults when absent. */
  communicationTemplates?: CommunicationTemplates | null;
  reminderSchedule?: ReminderScheduleSettings | null;
  completionNotifications?: CompletionNotificationSettings | null;
  /** Admin toggles for SMS/email when sending signing requests to clients. */
  outboundDelivery?: OutboundDeliverySettings | null;
  /**
   * Auto-cancel unsigned signing requests this many days after `sentAt`.
   * Applies to contracts, HIPAA, SAR, disbursement, and other sends.
   * `null` / `0` / omitted = disabled.
   */
  autoCancelUnsignedAfterDays?: number | null;
  /**
   * @deprecated Use `autoCancelUnsignedAfterDays`. Kept so older Firestore docs still load.
   */
  autoCancelUnsignedContractsAfterDays?: number | null;
};
