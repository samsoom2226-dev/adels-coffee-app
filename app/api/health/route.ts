import { readDb, storageMode } from "@/lib/server/db";
import { handle } from "@/lib/server/http";

/** Quick check for Vercel: confirms whether Supabase or local file storage is active and reachable. */
export async function GET() {
  return handle(async () => {
    const db = await readDb();
    return {
      ok: true,
      storage: storageMode(),
      products: db.products.filter((p) => !p.isArchived).length,
      shops: db.shops.length,
    };
  });
}
