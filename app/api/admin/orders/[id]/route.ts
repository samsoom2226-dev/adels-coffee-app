import { requireAdmin } from "@/lib/server/auth";
import { mutate } from "@/lib/server/db";
import { ApiError, handle, readBody } from "@/lib/server/http";
import { accrueLoyalty, refundFree } from "@/lib/server/loyalty";
import { approveShop, setStatus } from "@/lib/server/orders";
import { ORDER_STATUSES, type OrderStatus } from "@/lib/types";

/** One-click status update. `delivered` accrues loyalty and approves first-time shops. */
export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return handle(async () => {
    requireAdmin(req);
    const b = await readBody<{ status: OrderStatus }>(req);
    return mutate((db) => {
      const order = db.orders.find((o) => o.id === id);
      if (!order) throw new ApiError(404, "الطلب غير موجود");
      if (!ORDER_STATUSES.includes(b.status) || b.status === "pending_approval") {
        throw new ApiError(400, "حالة غير صحيحة");
      }
      if (order.status === b.status) return { order, earned: [], shopApproved: false };
      if (order.status === "delivered" || order.status === "cancelled") {
        throw new ApiError(409, "لا يمكن تغيير حالة طلب مُسلَّم أو ملغى");
      }

      setStatus(order, b.status);
      let earned: string[] = [];
      let shopApproved = false;
      if (b.status === "delivered") {
        earned = accrueLoyalty(db, order);
        const shop = db.shops.find((s) => s.id === order.shopId);
        if (shop && !shop.approved) {
          approveShop(db, shop);
          shopApproved = true;
        }
      }
      if (b.status === "cancelled") refundFree(db, order);
      return { order, earned, shopApproved };
    });
  });
}

/** Delete a single finished (delivered / cancelled) order from owner history. */
export async function DELETE(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return handle(() => {
    requireAdmin(req);
    return mutate((db) => {
      const idx = db.orders.findIndex((o) => o.id === id);
      if (idx === -1) throw new ApiError(404, "الطلب غير موجود");
      const order = db.orders[idx];
      if (order.status !== "delivered" && order.status !== "cancelled") {
        throw new ApiError(409, "لا يمكن حذف طلب جارٍ — قم بتسليمه أو إلغائه أولاً");
      }
      db.orders.splice(idx, 1);
      return { ok: true };
    });
  });
}
