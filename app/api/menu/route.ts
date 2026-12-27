import { readDb } from "@/lib/server/db";
import { handle } from "@/lib/server/http";

/** Public customer menu: everything not archived (out-of-stock items are shown as unavailable). */
export async function GET() {
  return handle(async () => {
    const db = await readDb();
    const products = db.products
      .filter((p) => !p.isArchived)
      .sort((a, b) => a.sortOrder - b.sortOrder || a.createdAt.localeCompare(b.createdAt));
    return { products };
  });
}
