/**
 * Best-effort PDF page count without a heavy dependency.
 * Counts `/Type /Page` objects (not `/Type /Pages`). Falls back to 1.
 */
export function countPdfPages(pdfBytes: Uint8Array | Buffer): number {
  const text = Buffer.from(pdfBytes).toString("latin1");
  const matches = text.match(/\/Type\s*\/Page(?!\s*s)\b/g);
  const n = matches?.length ?? 0;
  return n > 0 ? n : 1;
}
