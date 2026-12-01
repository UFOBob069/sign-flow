import { NextResponse } from "next/server";
import { requireFirmSession } from "@/lib/auth/firm-session";
import {
  buildAdhocTemplateName,
  SIGN_FLOW_ADHOC_FOLDER,
} from "@/lib/docuseal-prefill";
import { getFirmDocusealConnection } from "@/lib/firms";
import { countPdfPages } from "@/lib/pdf-page-count";
import {
  createTemplateFromPdf,
  defaultAdhocSignatureFields,
  docusealAdminTemplateUrl,
  ensureHttpUrlBase,
} from "@/services/docuseal-client";

export const maxDuration = 60;

const MAX_PDF_BYTES = 12 * 1024 * 1024; // 12 MB

/**
 * Create an isolated ad-hoc DocuSeal template from an uploaded PDF.
 * Never updates existing templates — always POST /templates/pdf into Sign Flow Adhoc.
 */
export async function POST(req: Request) {
  let firmId: string;
  try {
    ({ firmId } = await requireFirmSession());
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

  const signaturePageRaw = String(form.get("signaturePage") ?? "last").trim().toLowerCase();
  const signaturePage: "first" | "last" = signaturePageRaw === "first" ? "first" : "last";

  try {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const pageCount = countPdfPages(bytes);
    const page = signaturePage === "first" ? 1 : pageCount;
    const fileBase64 = Buffer.from(bytes).toString("base64");
    const name = buildAdhocTemplateName(clientName, fileName);
    const conn = await getFirmDocusealConnection(firmId);

    const template = await createTemplateFromPdf({
      name,
      fileBase64,
      documentName: fileName.replace(/\.pdf$/i, "") || "document",
      folderName: SIGN_FLOW_ADHOC_FOLDER,
      externalId: `signflow-adhoc-${firmId}-${Date.now()}`,
      fields: defaultAdhocSignatureFields(page),
      roles: ["First Party"],
      conn,
    });

    const adminBase = conn.adminBaseUrl?.trim() || process.env.DOCUSEAL_ADMIN_BASE_URL?.trim();
    const adminUrl =
      docusealAdminTemplateUrl(template.id, conn) ??
      (adminBase ? `${ensureHttpUrlBase(adminBase)}/templates/${template.id}` : null);

    return NextResponse.json({
      item: {
        id: template.id,
        name: template.name,
        folderName: template.folder_name ?? SIGN_FLOW_ADHOC_FOLDER,
        pageCount,
        signaturePage: page,
        adminUrl,
      },
    });
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Failed to create ad-hoc template";
    return NextResponse.json({ error: msg }, { status: 502 });
  }
}
