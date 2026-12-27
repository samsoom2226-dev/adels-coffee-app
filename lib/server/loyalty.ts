import "server-only";
import { DEFAULT_LOYALTY_THRESHOLD } from "../config";
import type { DB, LoyaltyRecord, Order, OrderLine } from "../types";
import { ApiError } from "./http";

export function getRecord(db: DB, shopId: string, productId: string): LoyaltyRecord {
  let rec = db.loyalty.find((r) => r.shopId === shopId && r.productId === productId);
  if (!rec) {
    rec = { shopId, productId, cups: 0, freeAvailable: 0, freeRedeemed: 0, totalEarned: 0 };
    db.loyalty.push(rec);
  }
  return rec;
}

function thresholdFor(db: DB, line: OrderLine) {
  const p = db.products.find((x) => x.id === line.productId);
  return Math.max(1, Math.floor(p?.loyaltyThreshold ?? line.loyaltyThreshold ?? DEFAULT_LOYALTY_THRESHOLD));
}

/** Reserve earned free cups when an order is placed. Throws if balance would go negative. */
export function reserveFree(db: DB, shopId: string, lines: OrderLine[]) {
  const needed = new Map<string, { qty: number; nameAr: string }>();
  for (const line of lines) {
    if (line.freeQty <= 0) continue;
    const prev = needed.get(line.productId);
    needed.set(line.productId, { qty: (prev?.qty ?? 0) + line.freeQty, nameAr: line.nameAr });
  }
  for (const [productId, { qty, nameAr }] of needed) {
    const rec = getRecord(db, shopId, productId);
    if (rec.freeAvailable < qty) {
      throw new ApiError(409, `رصيد الأكواب المجانية لـ «${nameAr}» غير كافٍ (المتاح ${rec.freeAvailable})`);
    }
  }
  for (const [productId, { qty }] of needed) {
    const rec = getRecord(db, shopId, productId);
    rec.freeAvailable -= qty;
    rec.freeRedeemed += qty;
  }
}

/** Return reserved free cups when an order is cancelled. */
export function refundFree(db: DB, order: Order) {
  for (const line of order.lines) {
    if (line.freeQty <= 0) continue;
    const rec = getRecord(db, order.shopId, line.productId);
    rec.freeAvailable += line.freeQty;
    rec.freeRedeemed = Math.max(0, rec.freeRedeemed - line.freeQty);
  }
}

/**
 * Count paid cups toward loyalty — called ONLY when an order becomes `delivered`.
 * Idempotent via order.loyaltyAccrued. Free cups never earn more free cups.
 */
export function accrueLoyalty(db: DB, order: Order) {
  if (order.loyaltyAccrued) return [];
  const earned: string[] = [];
  for (const line of order.lines) {
    const paid = Math.max(0, line.qty - line.freeQty);
    if (!paid) continue;
    const rec = getRecord(db, order.shopId, line.productId);
    const th = thresholdFor(db, line);
    rec.cups += paid;
    while (rec.cups >= th) {
      rec.cups -= th;
      rec.freeAvailable += 1;
      rec.totalEarned += 1;
      earned.push(line.nameAr);
    }
  }
  order.loyaltyAccrued = true;
  return earned;
}
