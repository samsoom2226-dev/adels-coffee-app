import { DEFAULT_LOYALTY_THRESHOLD } from "@/lib/config";
import { requireAdmin } from "@/lib/server/auth";
import { mutate, readDb } from "@/lib/server/db";
import { handle, readBody, uid } from "@/lib/server/http";
import { validateProduct } from "@/lib/server/validate";
import type { Product } from "@/lib/types";

export async function GET(req: Request) {
  return handle(async () => {
    requireAdmin(req);
    const products = (await readDb()).products.sort((a, b) => a.sortOrder - b.sortOrder);
    return { products };
  });
}

export async function POST(req: Request) {
  return handle(async () => {
    requireAdmin(req);
    const v = validateProduct(await readBody(req), false);
    return mutate((db) => {
      const now = new Date().toISOString();
      const product: Product = {
        id: uid("p_"),
        nameAr: v.nameAr!,
        nameEn: v.nameEn ?? null,
        price: v.price!,
        category: v.category!,
        loyaltyThreshold: v.loyaltyThreshold ?? DEFAULT_LOYALTY_THRESHOLD,
        isAvailable: v.isAvailable ?? true,
        isArchived: false,
        sortOrder: Math.max(0, ...db.products.map((p) => p.sortOrder)) + 1,
        createdAt: now,
        updatedAt: now,
      };
      db.products.push(product);
      return { product };
    });
  });
}
