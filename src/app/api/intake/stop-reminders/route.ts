// Intake Manager calls this when a lead is closed (and whenever it stops SMS follow-up).
// Reminders stop only when that phone's lead is actually closed. An open lead is left alone.
// A signed client loses contract reminders and keeps HIPAA / SAR / disbursement reminders.

import { NextResponse } from "next/server";
import { z } from "zod";
import { intakeTokenOk } from "@/lib/auth/intake-token";
import { isContract, reminderStopForPhone } from "@/server/lead-sync";
import { stopRemindersByPhone } from "@/server/signing-workflow";

export const dynamic = "force-dynamic";

const schema = z.object({
  phone: z.string().min(7),
  actor: z.string().max(200).optional(),
});

export async function POST(req: Request) {
  if (!intakeTokenOk(req)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const json = await req.json().catch(() => null);
  const parsed = schema.safeParse(json);
  if (!parsed.success) return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });

  try {
    const scope = await reminderStopForPhone(parsed.data.phone);
    if (scope === "none") return NextResponse.json({ ok: true, stopped: 0, reason: "lead_open" });
    const updated = await stopRemindersByPhone(parsed.data.phone, "lead_closed", {
      actor: parsed.data.actor || "intake-manager",
      include: scope === "contracts" ? isContract : undefined,
    });
    return NextResponse.json({ ok: true, stopped: updated.length, scope });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Failed" }, { status: 400 });
  }
}
