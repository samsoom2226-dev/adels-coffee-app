import "server-only";
import { PREP_CUTOFF_MIN, RECURRING_GRACE_MIN } from "../config";
import { addDaysToDateStr, localDateStr, weekdayOfDateStr, zonedToUtc } from "../time";
import type { DB, OrderLine, RecurringOrder, RecurringView } from "../types";
import { createOrderRecord } from "./orders";

const CUT_MS = PREP_CUTOFF_MIN * 60000;

export const dueMs = (rec: RecurringOrder, dateStr: string) => zonedToUtc(dateStr, rec.timeOfDay).getTime();

/**
 * Lazily turns recurring templates into real orders once today's prep cutoff
 * is reached (e.g. 30 min before the delivery time). Called by every polling
 * endpoint, so no cron job is required. From that moment today's instance is
 * locked: customer edits/skips apply from tomorrow.
 */
export function materializeRecurring(db: DB, now = Date.now()) {
  const today = localDateStr(new Date(now));
  const wd = weekdayOfDateStr(today);
  let created = 0;

  for (const rec of db.recurring) {
    if (rec.paused || !rec.days.includes(wd)) continue;
    if (rec.lastGeneratedDate === today || rec.skipDates.includes(today)) continue;
    const due = dueMs(rec, today);
    if (now < due - CUT_MS) continue;

    rec.lastGeneratedDate = today;
    if (now > due + RECURRING_GRACE_MIN * 60000) {
      rec.lastSkipReason = "فات موعد طلب اليوم دون إنشائه";
      continue;
    }
    const shop = db.shops.find((s) => s.id === rec.shopId);
    if (!shop) continue;

    const lines: OrderLine[] = [];
    const warnings: string[] = [];
    for (const l of rec.lines) {
      const p = db.products.find((x) => x.id === l.productId);
      if (!p || p.isArchived) warnings.push(`«${l.nameAr}» لم يعد في القائمة — تم تخطيه`);
      else if (!p.isAvailable) warnings.push(`«${p.nameAr}» غير متوفر حالياً — تم تخطيه`);
      else
        lines.push({
          productId: p.id,
          nameAr: p.nameAr,
          nameEn: p.nameEn,
          unitPrice: p.price,
          qty: l.qty,
          freeQty: 0,
          loyaltyThreshold: p.loyaltyThreshold,
          sugar: l.sugar,
        });
    }
    if (!lines.length) {
      rec.lastSkipReason = "تم تخطي طلب اليوم: كل الأصناف غير متوفرة";
      continue;
    }
    rec.lastSkipReason = null;
    createOrderRecord(db, shop, {
      type: "recurring",
      scheduledFor: new Date(due).toISOString(),
      lines,
      note: rec.note,
      recurringId: rec.id,
      warnings,
    });
    created++;
  }
  // prune skip dates in the past
  for (const rec of db.recurring) rec.skipDates = rec.skipDates.filter((d) => d >= today);
  return created;
}

/**
 * If a new or edited recurring schedule's time for today has already passed
 * (or today's instance was already generated), start from tomorrow so we never
 * fire a stale past order. If today's time is still in the future, allow today.
 */
export function protectTodayAfterChange(rec: RecurringOrder, now = Date.now()) {
  const today = localDateStr(new Date(now));
  if (rec.lastGeneratedDate === today) return "tomorrow" as const;
  if (rec.days.includes(weekdayOfDateStr(today)) && now >= dueMs(rec, today)) {
    rec.lastGeneratedDate = today;
    return "tomorrow" as const;
  }
  return "today" as const;
}

export function recurringView(db: DB, rec: RecurringOrder, now = Date.now()): RecurringView {
  const today = localDateStr(new Date(now));
  const shop = db.shops.find((s) => s.id === rec.shopId);
  const activeDay = rec.days.includes(weekdayOfDateStr(today));
  const todayDue = dueMs(rec, today);

  let next: RecurringView["next"] = null;
  if (!rec.paused) {
    for (let i = 0; i <= 7 && !next; i++) {
      const d = addDaysToDateStr(today, i);
      if (!rec.days.includes(weekdayOfDateStr(d)) || rec.skipDates.includes(d)) continue;
      if (i === 0 && (rec.lastGeneratedDate === today || now >= todayDue)) continue;
      const due = dueMs(rec, d);
      next = { date: d, dueAt: new Date(due).toISOString(), locked: now >= due - CUT_MS };
    }
  }

  return {
    ...rec,
    shopName: shop?.name ?? "محل محذوف",
    shopPhone: shop?.phone ?? "",
    locationNote: shop?.locationNote ?? "",
    next,
    today: {
      date: today,
      activeDay,
      skipped: rec.skipDates.includes(today),
      generated: rec.lastGeneratedDate === today,
      locked: now >= todayDue - CUT_MS,
    },
    lineInfo: rec.lines.map((l) => {
      const p = db.products.find((x) => x.id === l.productId);
      return {
        productId: l.productId,
        qty: l.qty,
        nameAr: p?.nameAr ?? l.nameAr,
        removed: !p || p.isArchived,
        available: !!p && !p.isArchived && p.isAvailable,
        price: p && !p.isArchived ? p.price : null,
        sugar: l.sugar,
      };
    }),
  };
}
