import { SignJWT } from "jose";
import { ensureHttpUrlBase, type DocusealConnection } from "@/services/docuseal-client";

export type DocusealBuilderTokenInput = {
  /** DocuSeal account email that owns the API key. */
  userEmail: string;
  /** Sign Flow staff email (or placeholder). */
  integrationEmail: string;
  templateId: number;
  templateName?: string;
  folderName?: string;
  apiKey: string;
};

/** HS256 JWT signed with the DocuSeal API key — required by `<DocusealBuilder />`. */
export async function signDocusealBuilderToken(input: DocusealBuilderTokenInput): Promise<string> {
  const userEmail = input.userEmail.trim();
  const apiKey = input.apiKey.trim();
  if (!userEmail) throw new Error("DocuSeal account email is not configured for this firm.");
  if (!apiKey) throw new Error("DocuSeal API key is not configured for this firm.");

  const payload: Record<string, unknown> = {
    user_email: userEmail,
    integration_email: input.integrationEmail.trim() || userEmail,
    template_id: input.templateId,
  };
  if (input.templateName?.trim()) payload.name = input.templateName.trim();
  if (input.folderName?.trim()) payload.folder_name = input.folderName.trim();

  const key = new TextEncoder().encode(apiKey);
  return await new SignJWT(payload)
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime("2h")
    .sign(key);
}

/**
 * Host for on-prem / EU embeds. Cloud (api.docuseal.com) omits host.
 * Pass the browser-facing DocuSeal hostname (admin URL preferred).
 */
export function docusealEmbedHost(conn?: DocusealConnection): string | undefined {
  const raw =
    conn?.adminBaseUrl?.trim() ||
    process.env.DOCUSEAL_ADMIN_BASE_URL?.trim() ||
    conn?.apiUrl?.trim() ||
    process.env.DOCUSEAL_API_URL?.trim() ||
    "";
  if (!raw) return undefined;
  try {
    const host = new URL(ensureHttpUrlBase(raw)).hostname.toLowerCase();
    if (!host || host === "api.docuseal.com" || host === "docuseal.com") return undefined;
    if (host === "api.docuseal.eu") return "docuseal.eu";
    return host;
  } catch {
    return undefined;
  }
}

export function resolveDocusealUserEmail(opts: {
  firmUserEmail?: string | null;
}): string | null {
  const firm = opts.firmUserEmail?.trim();
  if (firm) return firm;
  const env = process.env.DOCUSEAL_USER_EMAIL?.trim();
  return env || null;
}
