"use client";

import { Alert, Spinner } from "@/components/ui";
import { api } from "@/lib/client/api";
import { usePolling } from "@/lib/client/hooks";
import { SUGAR_LABEL } from "@/lib/labels";
import { DAY_SHORT_AR, formatDateStr, formatTimeOfDay, relativeMinutes } from "@/lib/time";
import type { RecurringView } from "@/lib/types";

export function RecurringUpcoming({ pin }: { pin: string }) {
  const { data, error } = usePolling(
    () => api<{ recurring: RecurringView[] }>("/api/admin/recurring", { adminPin: pin }).then((r) => r.recurring),
    30000,
    [pin]
  );
  if (error) return <Alert kind="error">{error}</Alert>;
  if (!data) return <Spinner />;
  if (!data.length) return <div className="card py-10 text-center text-stone-500">لا توجد طلبات يومية متكررة</div>;

  const soon = (r: RecurringView) => r.next && new Date(r.next.dueAt).getTime() - Date.now() < 2 * 3600000;

  return (
    <div className="space-y-3">
      <p className="text-sm text-stone-600">تتحول الطلبات المتكررة تلقائياً إلى طلبات في قائمة الانتظار قبل موعدها بنصف ساعة.</p>
      {data.map((r) => (
        <div key={r.id} className={`card space-y-2 ${soon(r) ? "ring-4 ring-accent-400" : ""} ${r.paused ? "opacity-60" : ""}`}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-lg font-extrabold">🏪 {r.shopName}</div>
            {r.paused ? (
              <span className="rounded-full bg-stone-200 px-3 py-1 text-sm font-bold">⏸ موقوف</span>
            ) : r.next ? (
              <span className={`rounded-full px-3 py-1 text-sm font-bold ${soon(r) ? "bg-accent-400 text-brand-900" : "bg-brand-100"}`}>
                {formatDateStr(r.next.date)} {formatTimeOfDay(r.timeOfDay)} ({relativeMinutes(r.next.dueAt)})
              </span>
            ) : (
              <span className="text-sm text-stone-500">لا موعد قادم</span>
            )}
          </div>
          <div className="text-stone-700">📍 {r.locationNote}</div>
          <div className="text-sm font-bold text-stone-600">
            {r.days.map((d) => DAY_SHORT_AR[d]).join(" · ")}
            {r.today.skipped && " — تخطّى اليوم"}
            {r.today.generated && r.today.activeDay && " — طلب اليوم في القائمة"}
          </div>
          <ul className="flex flex-wrap gap-2">
            {r.lineInfo.map((l, i) => (
              <li key={`${l.productId}-${l.sugar ?? "m"}-${i}`} className={`rounded-xl px-3 py-1 font-bold ${l.available ? "bg-brand-50" : "bg-red-50 text-red-700 line-through"}`}>
                {l.qty}× {l.nameAr}
                {l.sugar && <span className="ms-1 text-xs text-brand-700">({SUGAR_LABEL[l.sugar]})</span>}
              </li>
            ))}
          </ul>
          {r.note && <div className="text-sm">📝 {r.note}</div>}
        </div>
      ))}
    </div>
  );
}
