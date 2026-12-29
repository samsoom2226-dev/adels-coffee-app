import { MAX_SCHEDULE_DAYS, PREP_CUTOFF_MIN } from "@/lib/config";
import { requireShop } from "@/lib/server/auth";
import { mutate } from "@/lib/server/db";
import { ApiError, cleanText, handle, readBody, uid } from "@/lib/server/http";
import { reserveFree } from "@/lib/server/loyalty";
import { createOrderRecord } from "@/lib/server/orders";
import { materializeRecurring, protectTodayAfterChange, recurringView } from "@/lib/server/recurring";
import { validateDays, validateTime } from "@/lib/server/validate";
import { isValidDateStr, isValidTimeStr, zonedToUtc } from "@/lib/time";
import { ORDER_TYPES, SUGAR_LEVELS, type OrderLine, type OrderType, type RecurringOrder, type SugarLevel } from "@/lib/types";

/** Shop's order history (also lazily generates due recurring orders). */
export async function GET(req: Request) {
  return handle(() =>
    mutate((db) => {
      const shop = requireShop(req, db);
      materializeRecurring(db);
      const orders = db.orders
        .filter((o) => o.shopId === shop.id && !o.hiddenByShop)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        .slice(0, 60);
      return { orders };
    })
  );
}

/** Clear finished (delivered / cancelled) orders from this shop's history. */
export async function DELETE(req: Request) {
  return handle(() =>
    mutate((db) => {
      const shop = requireShop(req, db);
      let deleted = 0;
      for (const o of db.orders) {
        if (o.shopId === shop.id && !o.hiddenByShop && (o.status === "delivered" || o.status === "cancelled")) {
          o.hiddenByShop = true;
          deleted++;
        }
      }
      return { deleted };
    })
  );
}

interface Body {
  type: OrderType;
  lines: { productId: string; qty: number; freeQty?: number; sugar?: SugarLevel }[];
  scheduledDate?: string;
  scheduledTime?: string;
  recurring?: { timeOfDay: string; days: number[] };
  note?: string;
}

export async function POST(req: Request) {
  return handle(async () => {
    const b = await readBody<Body>(req);
    return mutate((db) => {
      const shop = requireShop(req, db);
      materializeRecurring(db);
      if (!ORDER_TYPES.includes(b.type)) throw new ApiError(400, "نوع الطلب غير صحيح");
      if (!shop.locationNote?.trim()) throw new ApiError(400, "أضف وصف موقع التوصيل من صفحة الحساب");
      if (!Array.isArray(b.lines) || !b.lines.length) throw new ApiError(400, "السلة فارغة");

      // Merge duplicate (productId + sugar) lines and validate quantities.
      const merged = new Map<string, { productId: string; qty: number; freeQty: number; sugar: SugarLevel }>();
      for (const l of b.lines) {
        const qty = Math.floor(Number(l.qty));
        const free = Math.floor(Number(l.freeQty ?? 0));
        if (!Number.isFinite(qty) || qty < 1 || qty > 100) throw new ApiError(400, "الكمية غير صحيحة");
        if (!Number.isFinite(free) || free < 0) throw new ApiError(400, "عدد الأكواب المجانية غير صحيح");
        const sugar: SugarLevel = l.sugar && SUGAR_LEVELS.includes(l.sugar) ? l.sugar : "medium";
        const key = `${l.productId}:${sugar}`;
        const m = merged.get(key) ?? { productId: l.productId, qty: 0, freeQty: 0, sugar };
        m.qty += qty;
        m.freeQty += free;
        merged.set(key, m);
      }

      // Validate against the CURRENT menu (handles edited / removed / out-of-stock items).
      const lines: OrderLine[] = [];
      for (const m of merged.values()) {
        const p = db.products.find((x) => x.id === m.productId);
        if (!p || p.isArchived) throw new ApiError(409, "أحد الأصناف لم يعد في القائمة — حدّث السلة");
        if (!p.isAvailable) throw new ApiError(409, `«${p.nameAr}» نفد حالياً — أزله من السلة`);
        if (m.freeQty > m.qty) throw new ApiError(400, "الأكواب المجانية أكثر من الكمية");
        lines.push({
          productId: p.id,
          nameAr: p.nameAr,
          nameEn: p.nameEn,
          unitPrice: p.price,
          qty: m.qty,
          freeQty: b.type === "recurring" ? 0 : m.freeQty,
          loyaltyThreshold: p.loyaltyThreshold,
          sugar: m.sugar,
        });
      }
      const note = cleanText(b.note, 200);

      if (b.type === "recurring") {
        const now = new Date().toISOString();
        const rec: RecurringOrder = {
          id: uid("r_"),
          shopId: shop.id,
          lines: lines.map((l) => ({ productId: l.productId, qty: l.qty, nameAr: l.nameAr, sugar: l.sugar })),
          timeOfDay: validateTime(b.recurring?.timeOfDay),
          days: validateDays(b.recurring?.days),
          paused: false,
          skipDates: [],
          lastGeneratedDate: null,
          lastSkipReason: null,
          note,
          createdAt: now,
          updatedAt: now,
        };
        const startsFrom = protectTodayAfterChange(db, rec);
        db.recurring.push(rec);
        const createdNow = materializeRecurring(db) > 0;
        return { recurring: recurringView(db, rec), startsFrom, createdNow };
      }

      let scheduledFor: string | null = null;
      if (b.type === "scheduled") {
        if (!isValidDateStr(b.scheduledDate) || !isValidTimeStr(b.scheduledTime)) {
          throw new ApiError(400, "حدد تاريخ ووقت التوصيل");
        }
        const at = zonedToUtc(b.scheduledDate, b.scheduledTime).getTime();
        if (at < Date.now() + PREP_CUTOFF_MIN * 60000) {
          throw new ApiError(400, `الموعد يجب أن يكون بعد ${PREP_CUTOFF_MIN} دقيقة على الأقل من الآن`);
        }
        if (at > Date.now() + MAX_SCHEDULE_DAYS * 86400000) {
          throw new ApiError(400, `يمكن الجدولة حتى ${MAX_SCHEDULE_DAYS} يوماً فقط`);
        }
        scheduledFor = new Date(at).toISOString();
      }

      reserveFree(db, shop.id, lines);
      const order = createOrderRecord(db, shop, { type: b.type, scheduledFor, lines, note });
      return { order };
    });
  });
}
