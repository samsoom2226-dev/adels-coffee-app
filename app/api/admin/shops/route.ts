import { publicShop, requireAdmin } from "@/lib/server/auth";
import { readDb } from "@/lib/server/db";
import { handle } from "@/lib/server/http";

export async function GET(req: Request) {
  return handle(async () => {
    requireAdmin(req);
    const db = await readDb();
    const shops = db.shops
      .map((s) => {
        const orders = db.orders.filter((o) => o.shopId === s.id);
        return {
          ...publicShop(s),
          orderCount: orders.length,
          deliveredCount: orders.filter((o) => o.status === "delivered").length,
          lastOrderAt: orders.map((o) => o.createdAt).sort().pop() ?? null,
        };
      })
      .sort((a, b) => Number(a.approved) - Number(b.approved) || b.createdAt.localeCompare(a.createdAt));
    return { shops };
  });
}
