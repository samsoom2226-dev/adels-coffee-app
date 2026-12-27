import { normalizePhone } from "@/lib/server/auth";
import { readDb } from "@/lib/server/db";
import { handle, readBody } from "@/lib/server/http";

/** Step 1 of sign-in: does this phone already have a shop? (no OTP in MVP) */
export async function POST(req: Request) {
  return handle(async () => {
    const b = await readBody(req);
    const phone = normalizePhone(b.phone);
    const shop = (await readDb()).shops.find((s) => s.phone === phone);
    return { exists: !!shop, hasPin: !!shop?.pinHash, shopName: shop?.name ?? null };
  });
}
