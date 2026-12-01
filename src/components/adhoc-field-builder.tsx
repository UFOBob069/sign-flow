"use client";

import dynamic from "next/dynamic";
import type { DocusealBuilderField } from "@docuseal/react";

const DocusealBuilder = dynamic(() => import("@docuseal/react").then((m) => m.DocusealBuilder), {
  ssr: false,
  loading: () => (
    <div className="flex min-h-[420px] items-center justify-center rounded-xl border border-slate-200 bg-slate-50 text-sm text-slate-600">
      Loading field editor…
    </div>
  ),
});

const ADHOC_FIELDS: DocusealBuilderField[] = [
  { name: "Signature", type: "signature", role: "First Party", required: true },
  { name: "Full Name", type: "text", role: "First Party", required: true },
  { name: "Date", type: "date", role: "First Party", required: true },
];

type Props = {
  token: string;
  host?: string | null;
  clientName: string;
  onReady?: () => void;
  onSaved?: () => void;
  onError?: (message: string) => void;
};

/** Embedded DocuSeal builder for placing Signature / Full Name / Date on an ad-hoc PDF. */
export function AdhocFieldBuilder({ token, host, clientName, onReady, onSaved, onError }: Props) {
  const fields: DocusealBuilderField[] = ADHOC_FIELDS.map((f) =>
    f.name === "Full Name" && clientName.trim()
      ? { ...f, default_value: clientName.trim() }
      : f,
  );

  return (
    <DocusealBuilder
      token={token}
      host={host || undefined}
      roles={["First Party"]}
      fieldTypes={["signature", "date", "text", "initials"]}
      fields={fields}
      requiredFields={fields}
      onlyDefinedFields
      withCustomFieldsTab
      drawFieldType="signature"
      withSendButton={false}
      withSignYourselfButton={false}
      withUploadButton={false}
      withRecipientsButton={false}
      autosave
      className="min-h-[520px] w-full overflow-hidden rounded-xl border border-slate-200"
      onLoad={() => onReady?.()}
      onSave={() => onSaved?.()}
      onChange={() => onSaved?.()}
      onError={(err) => onError?.(err?.message || "DocuSeal builder error")}
    />
  );
}
