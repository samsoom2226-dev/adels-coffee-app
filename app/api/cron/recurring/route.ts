import { mutate } from "@/lib/server/db";
import { handle } from "@/lib/server/http";
import { materializeRecurring } from "@/lib/server/recurring";

/** Safe, idempotent endpoint for external cron pingers (e.g. cron-job.org every 5 min) to trigger due daily orders. */
export async function GET() {
  return handle(() =>
    mutate((db) => ({
      ok: true,
      created: materializeRecurring(db),
      at: new Date().toISOString(),
    }))
  );
}
