import { NextResponse } from "next/server";
import { requireFirmSession } from "@/lib/auth/firm-session";
import {
  buildAdhocTemplateName,
  SIGN_FLOW_ADHOC_FOLDER,
} from "@/lib/docuseal-prefill";
import {
  docusealEmbedHost,
  resolveDocusealUserEmail,
  signDocusealBuilderToken,
} from "@/lib/docuseal-builder-token";
import { getFirmDocusealConnection } from "@/lib/firms";
import { countPdfPages } from "@/lib/pdf-page-count";
import {
  createTemplateFromPdf,
  docusealAdminTemplateUrl,
  docusealBaseUrl,
  ensureHttpUrlBase,
} from "@/services/docuseal-client";

export const maxDuration = 60;

const MAX_PDF_BYTES = 12 * 1024 * 1024; // 12 MB

/**
 * Create an isolated ad-hoc DocuSeal template from an uploaded PDF (no auto fields).
 * Returns a builder JWT so staff can place Signature / Name / Date before send.
 */
export async function POST(req: Request) {
  let firmId: string;
  let user: { email?: string; name: string };
  try {
    ({ firmId, user } = await requireFirmSession());
  } catch {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return NextResponse.json({ error: "Expected multipart form data with a PDF file." }, { status: 400 });
  }

  const clientName = String(form.get("clientName") ?? "").trim();
  if (!clientName) {
    return NextResponse.json({ error: "Client name is required." }, { status: 400 });
  }

  const file = form.get("file");
  if (!(file instanceof File)) {
    return NextResponse.json({ error: "PDF file is required." }, { status: 400 });
  }
  const fileName = file.name || "document.pdf";
  if (!/\.pdf$/i.test(fileName) && file.type && file.type !== "application/pdf") {
    return NextResponse.json({ error: "Only PDF files are supported." }, { status: 400 });
  }
  if (file.size <= 0) {
    return NextResponse.json({ error: "PDF file is empty." }, { status: 400 });
  }
  if (file.size > MAX_PDF_BYTES) {
    return NextResponse.json({ error: "PDF must be 12 MB or smaller." }, { status: 400 });
  }

  try {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const pageCount = countPdfPages(bytes);
    const fileBase64 = Buffer.from(bytes).toString("base64");
    const name = buildAdhocTemplateName(clientName, fileName);
    const conn = await getFirmDocusealConnection(firmId);
    const apiKey = conn.apiKey?.trim() || process.env.DOCUSEAL_API_KEY?.trim() || "";
    const userEmail = resolveDocusealUserEmail({ firmUserEmail: conn.userEmail });
    if (!userEmail) {
      return NextResponse.json(
        {
          error:
            "DocuSeal account email is required for field placement. Set it under Admin → Firms (DocuSeal account email) or DOCUSEAL_USER_EMAIL.",
        },
        { status: 400 },
      );
    }
    if (!apiKey) {
      return NextResponse.json({ error: "DocuSeal API key is not configured for this firm." }, { status: 400 });
    }

    const externalId = `signflow-adhoc-${firmId}-${Date.now()}`;
    const template = await createTemplateFromPdf({
      name,
      fileBase64,
      documentName: fileName.replace(/\.pdf$/i, "") || "document",
      folderName: SIGN_FLOW_ADHOC_FOLDER,
      externalId,
      // Staff place fields in the embedded builder — do not auto-drop signature boxes.
      fields: [],
      roles: ["First Party"],
      conn: {
        apiUrl: conn.apiUrl,
        apiKey,
        adminBaseUrl: conn.adminBaseUrl,
      },
    });

    const builderToken = await signDocusealBuilderToken({
      userEmail,
      integrationEmail: user.email?.trim() || `${user.name.replace(/\s+/g, ".").toLowerCase()}@signflow.local`,
      templateId: template.id,
      templateName: template.name,
      folderName: SIGN_FLOW_ADHOC_FOLDER,
      apiKey,
    });

    const adminBase = conn.adminBaseUrl?.trim() || process.env.DOCUSEAL_ADMIN_BASE_URL?.trim();
    const adminUrl =
      docusealAdminTemplateUrl(template.id, {
        apiUrl: conn.apiUrl,
        apiKey,
        adminBaseUrl: conn.adminBaseUrl,
      }) ?? (adminBase ? `${ensureHttpUrlBase(adminBase)}/templates/${template.id}` : null);

    return NextResponse.json({
      item: {
        id: template.id,
        name: template.name,
        folderName: template.folder_name ?? SIGN_FLOW_ADHOC_FOLDER,
        pageCount,
        adminUrl,
        builderToken,
        builderHost: docusealEmbedHost({
          apiUrl: conn.apiUrl ?? docusealBaseUrl(conn),
          adminBaseUrl: conn.adminBaseUrl,
        }),
      },
    });
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Failed to create ad-hoc template";
    return NextResponse.json({ error: msg }, { status: 502 });
  }
}
