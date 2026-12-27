import { hashPin, publicShop, requireShop, validatePin } from "@/lib/server/auth";
import { mutate, readDb } from "@/lib/server/db";
import { ApiError, cleanText, handle, optionalCoord, readBody } from "@/lib/server/http";

export async function GET(req: Request) {
  return handle(async () => ({ shop: publicShop(requireShop(req, await readDb())) }));
}

/** Update shop profile / delivery location / PIN. */
export async function PATCH(req: Request) {
  return handle(async () => {
    const b = await readBody(req);
    return mutate((db) => {
      const shop = requireShop(req, db);
      if (b.name !== undefined) {
        const v = cleanText(b.name, 60);
        if (!v) throw new ApiError(400, "اسم المحل مطلوب");
        shop.name = v;
      }
      if (b.locationNote !== undefined) {
        const v = cleanText(b.locationNote, 200);
        if (!v || v.length < 4) throw new ApiError(400, "وصف موقع التوصيل مطلوب");
        shop.locationNote = v;
      }
      if (b.lat !== undefined) shop.lat = optionalCoord(b.lat, -90, 90);
      if (b.lng !== undefined) shop.lng = optionalCoord(b.lng, -180, 180);
      if (b.removePin) shop.pinHash = null;
      else if (b.pin) shop.pinHash = hashPin(shop.phone, validatePin(b.pin)!);
      shop.updatedAt = new Date().toISOString();
      return { shop: publicShop(shop) };
    });
  });
}
