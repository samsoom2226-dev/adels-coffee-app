import { publicShop, requireAdmin } from "@/lib/server/auth";
import { mutate } from "@/lib/server/db";
import { ApiError, handle, readBody } from "@/lib/server/http";
import { approveShop } from "@/lib/server/orders";

export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return handle(async () => {
    requireAdmin(req);
    const b = await readBody<{ approved?: boolean; resetPin?: boolean }>(req);
    return mutate((db) => {
      const shop = db.shops.find((s) => s.id === id);
      if (!shop) throw new ApiError(404, "المحل غير موجود");
      if (b.approved !== undefined) {
        if (b.approved) approveShop(db, shop);
        else {
          shop.approved = false;
          shop.updatedAt = new Date().toISOString();
        }
      }
      if (b.resetPin) {
        shop.pinHash = null;
        shop.updatedAt = new Date().toISOString();
      }
      return { shop: publicShop(shop) };
    });
  });
}
