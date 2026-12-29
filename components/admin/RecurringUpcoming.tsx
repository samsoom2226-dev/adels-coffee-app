"use client";

import { useState } from "react";
import { Alert, Spinner } from "@/components/ui";
import { api } from "@/lib/client/api";
import { usePolling } from "@/lib/client/hooks";
import { SUGAR_LABEL } from "@/lib/labels";
import { DAY_SHORT_AR, formatDateStr, formatTimeOfDay, relativeMinutes } from "@/lib/time";
import type { RecurringView } from "@/lib/types";

export function RecurringUpcoming({ pin }: { pin: string }) {
  const { data, error, reload } = usePolling(
    () => api<{ recurring: RecurringView[] }>("/api/admin/recurring", { adminPin: pin }).then((r) => r.recurring),
    30000,
    [pin]
  );
  const [busyId, setBusyId] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ kind: "success" | "error"; text: string } | null>(null);

  async function sendNow(r: RecurringView) {
    setBusyId(r.id);
    setMsg(null);
    try {
      const res = await api<{ order: { number: number } }>(`/api/admin/recurring/${r.id}/send`, {
        method: "POST",
        adminPin: pin,
      });
      setMsg({ kind: "success", text: `تمت إضافة طلب اليوم (#${res.order.number}) لـ «${r.shopName}» في قائمة الطلبات ✅` });
      reload();
    } catch (e) {
      setMsg({ kind: "error", text: (e as Error).message });
    } finally {
      setBusyId(null);
    }
  }

  if (error) return <Alert kind="error">{error}</Alert>;
  if (!data) return <Spinner />;
  if (!data.length) return <div className="card py-10 text-center text-stone-500">لا توجد طلبات يومية متكررة</div>;

  const soon = (r: RecurringView) => r.next && new Date(r.next.dueAt).getTime() - Date.now() < 2 * 3600000;

  return (
    <div className="space-y-3">
      <p className="text-sm text-stone-600">تتحول الطلبات المتكررة تلقائياً إلى طلبات في قائمة الانتظار قبل موعدها بنصف ساعة.</p>
      {msg && <Alert kind={msg.kind}>{msg.text}</Alert>}
      {data.map((r) => {
        const canSend = !r.paused && !r.today.generated && (r.today.activeDay || r.today.missed);
        return (
          <div key={r.id} className={`card space-y-2 ${soon(r) ? "ring-4 ring-accent-400" : ""} ${r.paused ? "opacity-60" : ""}`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-lg font-extrabold">🏪 {r.shopName}</div>
              {r.paused ? (
                <span className="rounded-full bg-stone-200 px-3 py-1 text-sm font-bold">⏸ موقوف</span>
              ) : r.today.generated ? (
                <span className="rounded-full bg-emerald-100 px-3 py-1 text-sm font-bold text-emerald-900">
                  ✅ في القائمة #{r.today.orderNumber}
                </span>
              ) : r.today.missed ? (
                <span className="rounded-full bg-amber-100 px-3 py-1 text-sm font-bold text-amber-900">
                  ⚠️ لم يُرسل اليوم
                </span>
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
              {r.today.generated && ` — طلب اليوم #${r.today.orderNumber} في القائمة`}
              {!r.today.generated && r.today.deferred && " — يبدأ من الموعد القادم"}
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
            {canSend && (
              <button
                type="button"
                className="btn-outline w-full min-h-11 text-sm"
                disabled={busyId === r.id}
                onClick={() => sendNow(r)}
              >
                ⚡ أضف طلب اليوم لقائمة الطلبات الآن
              </button>
            )}
          </div>
        );
      })}
    </div>
  );
}
