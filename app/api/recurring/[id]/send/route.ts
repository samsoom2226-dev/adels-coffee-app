import { requireShop } from "@/lib/server/auth";
import { mutate } from "@/lib/server/db";
import { ApiError, handle } from "@/lib/server/http";
import { recurringView, sendRecurringNow } from "@/lib/server/recurring";

type Ctx = { params: Promise<{ id: string }> };

/** Send today's recurring order immediately (e.g. if missed or wanted early). */
export async function POST(req: Request, { params }: Ctx) {
  const { id } = await params;
  return handle(() =>
    mutate((db) => {
      const shop = requireShop(req, db);
      const rec = db.recurring.find((r) => r.id === id && r.shopId === shop.id);
      if (!rec) throw new ApiError(404, "الطلب المتكرر غير موجود");
      const order = sendRecurringNow(db, rec);
      return { order, recurring: recurringView(db, rec) };
    })
  );
}
