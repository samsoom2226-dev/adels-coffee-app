import { requireAdmin } from "@/lib/server/auth";
import { mutate } from "@/lib/server/db";
import { ApiError, handle } from "@/lib/server/http";
import { recurringView, sendRecurringNow } from "@/lib/server/recurring";

type Ctx = { params: Promise<{ id: string }> };

/** Owner endpoint to pull today's recurring order into the active queue immediately. */
export async function POST(req: Request, { params }: Ctx) {
  const { id } = await params;
  return handle(() => {
    requireAdmin(req);
    return mutate((db) => {
      const rec = db.recurring.find((r) => r.id === id);
      if (!rec) throw new ApiError(404, "الطلب المتكرر غير موجود");
      const order = sendRecurringNow(db, rec);
      return { order, recurring: recurringView(db, rec) };
    });
  });
}
