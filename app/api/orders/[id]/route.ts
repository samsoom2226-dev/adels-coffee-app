import { requireShop } from "@/lib/server/auth";
import { mutate } from "@/lib/server/db";
import { ApiError, handle } from "@/lib/server/http";

/** Remove a single finished (delivered / cancelled) order from this shop's history. */
export async function DELETE(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return handle(() =>
    mutate((db) => {
      const shop = requireShop(req, db);
      const order = db.orders.find((o) => o.id === id && o.shopId === shop.id);
      if (!order) throw new ApiError(404, "الطلب غير موجود");
      if (order.status !== "delivered" && order.status !== "cancelled") {
        throw new ApiError(409, "لا يمكن حذف طلب جارٍ — يمكنك إلغاؤه أولاً");
      }
      order.hiddenByShop = true;
      return { ok: true };
    })
  );
}
