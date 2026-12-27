import { CURRENCY, PREP_CUTOFF_MIN } from "./config";
import type { Order, OrderStatus, OrderType, SugarLevel } from "./types";

export const SUGAR_LABEL: Record<SugarLevel, string> = {
  none: "بدون سكر",
  low: "سكر خفيف",
  medium: "سكر وسط",
  high: "سكر زيادة",
};

export const SUGAR_SHORT: Record<SugarLevel, string> = {
  none: "بدون سكر",
  low: "خفيف",
  medium: "وسط",
  high: "زيادة",
};

export const STATUS_LABEL: Record<OrderStatus, string> = {
  pending_approval: "بانتظار الموافقة",
  new: "جديد",
  preparing: "قيد التحضير",
  out_for_delivery: "في الطريق",
  delivered: "تم التسليم",
  cancelled: "ملغى",
};

export const STATUS_STYLE: Record<OrderStatus, string> = {
  pending_approval: "bg-amber-100 text-amber-900 ring-amber-300",
  new: "bg-sky-100 text-sky-900 ring-sky-300",
  preparing: "bg-orange-100 text-orange-900 ring-orange-300",
  out_for_delivery: "bg-violet-100 text-violet-900 ring-violet-300",
  delivered: "bg-emerald-100 text-emerald-900 ring-emerald-300",
  cancelled: "bg-stone-200 text-stone-700 ring-stone-300",
};

export const TYPE_LABEL: Record<OrderType, string> = {
  instant: "فوري",
  scheduled: "مجدول",
  recurring: "يومي متكرر",
};

export const TYPE_ICON: Record<OrderType, string> = {
  instant: "⚡",
  scheduled: "🗓️",
  recurring: "🔁",
};

export function fmtMoney(n: number) {
  const v = Math.round(n * 1000) / 1000;
  const hasThird = Math.round(v * 1000) % 10 !== 0;
  return `${v.toFixed(hasThird ? 3 : 2)} ${CURRENCY}`;
}

/** Shared rule (client + server): can the customer still cancel this order? */
export function customerCancelState(order: Pick<Order, "status" | "scheduledFor">, now = Date.now()) {
  if (order.status !== "pending_approval" && order.status !== "new") {
    return { ok: false, reason: "بدأ تحضير الطلب — تواصل مع المقهى" };
  }
  if (order.scheduledFor) {
    const cutoff = new Date(order.scheduledFor).getTime() - PREP_CUTOFF_MIN * 60000;
    if (now >= cutoff) {
      return { ok: false, reason: `لا يمكن الإلغاء قبل أقل من ${PREP_CUTOFF_MIN} دقيقة من الموعد` };
    }
  }
  return { ok: true, reason: null as string | null };
}
