import "server-only";
import { PREP_CUTOFF_MIN, RECURRING_GRACE_MIN } from "../config";
import { addDaysToDateStr, localDateStr, weekdayOfDateStr, zonedToUtc } from "../time";
import type { DB, Order, OrderLine, RecurringOrder, RecurringView } from "../types";
import { ApiError } from "./http";
import { createOrderRecord } from "./orders";

const CUT_MS = PREP_CUTOFF_MIN * 60000;
const GRACE_MS = RECURRING_GRACE_MIN * 60000;

export const dueMs = (rec: RecurringOrder, dateStr: string) => zonedToUtc(dateStr, rec.timeOfDay).getTime();

/** Find the actual Order in db.orders generated for this recurring template on `dateStr`. */
export function findOrderForDate(db: DB, recId: string, dateStr: string): Order | undefined {
  return db.orders.find(
    (o) =>
      o.recurringId === recId &&
      ((o.scheduledFor && localDateStr(new Date(o.scheduledFor)) === dateStr) ||
        (!o.scheduledFor && localDateStr(new Date(o.createdAt)) === dateStr))
  );
}

/** Build validated order lines from a recurring template against the current live menu. */
function buildRecurringLines(db: DB, rec: RecurringOrder) {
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
  return { lines, warnings };
}

/**
 * Manually send today's recurring order into the owner's queue immediately
 * (for missed orders, or when customer/owner wants today's daily order early).
 */
export function sendRecurringNow(db: DB, rec: RecurringOrder, now = Date.now()): Order {
  const today = localDateStr(new Date(now));
  const existing = findOrderForDate(db, rec.id, today);
  if (existing) {
    throw new ApiError(409, `طلب اليوم أُرسل بالفعل (#${existing.number})`);
  }
  const shop = db.shops.find((s) => s.id === rec.shopId);
  if (!shop) throw new ApiError(404, "المحل غير موجود");

  const { lines, warnings } = buildRecurringLines(db, rec);
  if (!lines.length) {
    throw new ApiError(409, "لا يمكن إرسال الطلب: كل الأصناف غير متوفرة حالياً");
  }

  const due = dueMs(rec, today);
  const scheduledFor = due > now ? new Date(due).toISOString() : new Date(now).toISOString();
  rec.lastGeneratedDate = today;
  rec.deferredDate = null;
  rec.missedDate = null;
  rec.lastSkipReason = null;
  rec.skipDates = rec.skipDates.filter((d) => d !== today);
  rec.updatedAt = new Date(now).toISOString();

  return createOrderRecord(db, shop, {
    type: "recurring",
    scheduledFor,
    lines,
    note: rec.note,
    recurringId: rec.id,
    warnings,
  });
}

/**
 * Lazily turns recurring templates into real orders once today's prep cutoff
 * is reached (e.g. 30 min before the delivery time). Called by polling and
 * cron endpoints. Only sets `lastGeneratedDate` when an actual order is created.
 */
export function materializeRecurring(db: DB, now = Date.now()) {
  const today = localDateStr(new Date(now));
  const wd = weekdayOfDateStr(today);
  let created = 0;

  for (const rec of db.recurring) {
    // Prune stale dates/reasons from previous days
    if (rec.skipDates.some((d) => d < today)) {
      rec.skipDates = rec.skipDates.filter((d) => d >= today);
    }
    if (rec.deferredDate && rec.deferredDate < today) rec.deferredDate = null;
    if (rec.missedDate && rec.missedDate < today) {
      rec.missedDate = null;
      rec.lastSkipReason = null;
    }

    const todayOrder = findOrderForDate(db, rec.id, today);
    if (todayOrder) {
      // Ensure state reflects the real order
      if (rec.lastGeneratedDate !== today) rec.lastGeneratedDate = today;
      if (rec.missedDate === today) rec.missedDate = null;
      if (rec.lastSkipReason) rec.lastSkipReason = null;
      continue;
    }

    // Self-heal from old bug where missed/skipped runs set lastGeneratedDate = today without creating an order
    if (rec.lastGeneratedDate === today && rec.lastSkipReason) {
      rec.lastGeneratedDate = null;
    }

    if (rec.paused || !rec.days.includes(wd)) continue;
    if (rec.skipDates.includes(today) || rec.deferredDate === today) continue;
    // If today's order was already generated & later deleted from history by the owner, don't duplicate
    if (rec.lastGeneratedDate === today) continue;

    const due = dueMs(rec, today);
    if (now < due - CUT_MS) {
      if (rec.missedDate === today) {
        rec.missedDate = null;
        rec.lastSkipReason = null;
      }
      continue;
    }

    if (now > due + GRACE_MS) {
      if (rec.missedDate !== today) rec.missedDate = today;
      if (rec.lastSkipReason !== "فات موعد طلب اليوم دون إنشائه") {
        rec.lastSkipReason = "فات موعد طلب اليوم دون إنشائه";
      }
      continue;
    }

    const shop = db.shops.find((s) => s.id === rec.shopId);
    if (!shop) continue;

    const { lines, warnings } = buildRecurringLines(db, rec);
    if (!lines.length) {
      rec.missedDate = today;
      rec.lastSkipReason = "تم تخطي طلب اليوم: كل الأصناف غير متوفرة";
      continue;
    }

    rec.lastGeneratedDate = today;
    rec.missedDate = null;
    rec.deferredDate = null;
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
  return created;
}

/**
 * If a new or edited recurring schedule's time for today has already passed
 * (or today's order was already created), defer to tomorrow so we never fire
 * a stale past order. If today's time is still in the future, allow today.
 */
export function protectTodayAfterChange(db: DB, rec: RecurringOrder, now = Date.now()) {
  const today = localDateStr(new Date(now));
  if (findOrderForDate(db, rec.id, today) || rec.lastGeneratedDate === today) {
    return "tomorrow" as const;
  }
  if (rec.days.includes(weekdayOfDateStr(today)) && now >= dueMs(rec, today)) {
    rec.deferredDate = today;
    rec.missedDate = null;
    rec.lastSkipReason = null;
    return "tomorrow" as const;
  }
  if (rec.deferredDate === today) rec.deferredDate = null;
  if (rec.missedDate === today) {
    rec.missedDate = null;
    rec.lastSkipReason = null;
  }
  return "today" as const;
}

export function recurringView(db: DB, rec: RecurringOrder, now = Date.now()): RecurringView {
  const today = localDateStr(new Date(now));
  const shop = db.shops.find((s) => s.id === rec.shopId);
  const activeDay = rec.days.includes(weekdayOfDateStr(today));
  const todayDue = dueMs(rec, today);
  const todayOrder = findOrderForDate(db, rec.id, today);
  const skipped = rec.skipDates.includes(today);
  const deferred = !todayOrder && rec.deferredDate === today;
  const generated = Boolean(todayOrder);
  const missed =
    !generated &&
    !deferred &&
    !skipped &&
    !rec.paused &&
    activeDay &&
    (rec.missedDate === today || now > todayDue + GRACE_MS);

  let next: RecurringView["next"] = null;
  if (!rec.paused) {
    for (let i = 0; i <= 7 && !next; i++) {
      const d = addDaysToDateStr(today, i);
      if (!rec.days.includes(weekdayOfDateStr(d)) || rec.skipDates.includes(d)) continue;
      if (i === 0 && (generated || deferred || missed || rec.lastGeneratedDate === today || now >= todayDue)) continue;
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
      skipped,
      generated,
      orderNumber: todayOrder?.number ?? null,
      missed,
      deferred,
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
