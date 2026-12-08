import { getSignFlowStore } from "@/lib/db";
import { isActiveSigningRequest } from "@/lib/signing-request-active";
import { isContract, reminderStopForSigningRequest, syncContractSignals } from "@/server/lead-sync";
import { runReminderForRequest, stopRemindersForRequest } from "@/server/signing-workflow";

export type ProcessDueRemindersResult = {
  due: number;
  processed: number;
  deferred: number;
  stopped: number;
  errors: { id: string; error: string }[];
};

/** Send SMS/email reminders for all signing requests past `nextReminderAt` (within 7 AM–8 PM US Central). */
export async function processDueReminders(): Promise<ProcessDueRemindersResult> {
  const store = getSignFlowStore();
  const items = await store.listSigningRequests();
  const now = Date.now();
  const due = items.filter(
    (r) =>
      isActiveSigningRequest(r) &&
      r.reminderEnabled &&
      r.nextReminderAt &&
      new Date(r.nextReminderAt).getTime() <= now,
  );

  let processed = 0;
  let deferred = 0;
  let stopped = 0;
  const errors: { id: string; error: string }[] = [];
  for (const r of due) {
    try {
      const scope = await reminderStopForSigningRequest(r);
      if (scope === "all" || (scope === "contracts" && isContract(r))) {
        await stopRemindersForRequest(r.id, "lead_closed", { actor: "intake-lead-closed" });
        r.reminderEnabled = false;
        r.nextReminderAt = null;
        stopped += 1;
        continue;
      }
      const out = await runReminderForRequest(r);
      if (out === "deferred") deferred += 1;
      else if (out) processed += 1;
    } catch (e) {
      errors.push({ id: r.id, error: e instanceof Error ? e.message : String(e) });
    }
  }

  void syncContractSignals(items).catch((error) => {
    console.error("[lead-sync]", error instanceof Error ? error.message : error);
  });

  return { due: due.length, processed, deferred, stopped, errors };
}
