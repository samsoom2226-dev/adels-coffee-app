import "server-only";
import { DEFAULT_LOYALTY_THRESHOLD } from "../config";
import { isValidTimeStr } from "../time";
import { SUGAR_LEVELS, type DB, type Product, type RecurringLine, type SugarLevel } from "../types";
import { ApiError, cleanText } from "./http";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Input = Record<string, any>;

/** Validate admin product input. `partial` = PATCH semantics. */
export function validateProduct(b: Input, partial: boolean): Partial<Product> {
  const out: Partial<Product> = {};
  if (!partial || b.nameAr !== undefined) {
    const v = cleanText(b.nameAr, 60);
    if (!v) throw new ApiError(400, "اسم الصنف بالعربي مطلوب");
    out.nameAr = v;
  }
  if (b.nameEn !== undefined) out.nameEn = cleanText(b.nameEn, 60);
  if (!partial || b.price !== undefined) {
    const n = Number(b.price);
    if (!Number.isFinite(n) || n < 0 || n > 10000) throw new ApiError(400, "السعر غير صحيح");
    out.price = Math.round(n * 1000) / 1000;
  }
  if (!partial || b.category !== undefined) {
    const v = cleanText(b.category, 40);
    if (!v) throw new ApiError(400, "التصنيف مطلوب");
    out.category = v;
  }
  if (!partial || b.loyaltyThreshold !== undefined) {
    const raw = b.loyaltyThreshold ?? DEFAULT_LOYALTY_THRESHOLD;
    const n = Math.floor(Number(raw === "" ? DEFAULT_LOYALTY_THRESHOLD : raw));
    if (!Number.isFinite(n) || n < 1 || n > 100) throw new ApiError(400, "عدد أكواب الولاء يجب أن يكون بين 1 و 100");
    out.loyaltyThreshold = n;
  }
  if (b.isAvailable !== undefined) out.isAvailable = !!b.isAvailable;
  if (b.isArchived !== undefined) out.isArchived = !!b.isArchived;
  if (b.sortOrder !== undefined && Number.isFinite(Number(b.sortOrder))) out.sortOrder = Number(b.sortOrder);
  return out;
}

export function validateDays(days: unknown): number[] {
  if (!Array.isArray(days)) throw new ApiError(400, "اختر أيام الطلب");
  const set = [...new Set(days.map(Number))].filter((d) => Number.isInteger(d) && d >= 0 && d <= 6).sort();
  if (!set.length) throw new ApiError(400, "اختر يوماً واحداً على الأقل");
  return set;
}

export function validateTime(t: unknown): string {
  if (!isValidTimeStr(t)) throw new ApiError(400, "الوقت غير صحيح");
  return t;
}

export function validateRecurringLines(db: DB, lines: unknown): RecurringLine[] {
  if (!Array.isArray(lines) || !lines.length) throw new ApiError(400, "أضف صنفاً واحداً على الأقل");
  const merged = new Map<string, RecurringLine>();
  for (const l of lines) {
    const p = db.products.find((x) => x.id === l?.productId);
    if (!p || p.isArchived) throw new ApiError(409, "أحد الأصناف لم يعد في القائمة");
    const qty = Math.floor(Number(l.qty));
    if (!Number.isFinite(qty) || qty < 1 || qty > 100) throw new ApiError(400, "الكمية غير صحيحة");
    const sugar: SugarLevel | undefined = l.sugar && SUGAR_LEVELS.includes(l.sugar) ? l.sugar : undefined;
    const key = `${p.id}:${sugar ?? "default"}`;
    const prev = merged.get(key);
    merged.set(key, { productId: p.id, nameAr: p.nameAr, qty: (prev?.qty ?? 0) + qty, sugar });
  }
  return [...merged.values()];
}
