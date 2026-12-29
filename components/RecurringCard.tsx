"use client";

import { useState } from "react";
import { DayPicker } from "@/components/DayPicker";
import { Alert, Stepper } from "@/components/ui";
import { api } from "@/lib/client/api";
import { PREP_CUTOFF_MIN } from "@/lib/config";
import { fmtMoney, SUGAR_LABEL } from "@/lib/labels";
import { DAY_SHORT_AR, formatDateStr, formatTimeOfDay } from "@/lib/time";
import type { RecurringView } from "@/lib/types";

export function RecurringCard({
  rec,
  token,
  onChanged,
}: {
  rec: RecurringView;
  token: string;
  onChanged: (msg?: string) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [time, setTime] = useState(rec.timeOfDay);
  const [days, setDays] = useState(rec.days);
  const [lines, setLines] = useState(
    rec.lineInfo.filter((l) => !l.removed).map((l) => ({ productId: l.productId, qty: l.qty, nameAr: l.nameAr, sugar: l.sugar }))
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function patch(body: object, ok?: string) {
    setBusy(true);
    setError(null);
    try {
      const r = await api<{ effectiveFrom: string }>(`/api/recurring/${rec.id}`, { method: "PATCH", token, body });
      setEditing(false);
      onChanged(ok ? (r.effectiveFrom === "tomorrow" ? `${ok} — يسري من الغد` : ok) : undefined);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function sendNow() {
    setBusy(true);
    setError(null);
    try {
      const r = await api<{ order: { number: number } }>(`/api/recurring/${rec.id}/send`, { method: "POST", token });
      onChanged(`تم إرسال طلب اليوم (#${r.order.number}) للمقهى ✅`);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!confirm("حذف هذا الطلب اليومي نهائياً؟")) return;
    setBusy(true);
    try {
      const r = await api<{ todayAlreadySent: boolean }>(`/api/recurring/${rec.id}`, { method: "DELETE", token });
      onChanged(r.todayAlreadySent ? "تم الحذف — طلب اليوم أُرسل مسبقاً وسيصلك" : "تم حذف الطلب اليومي");
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }

  const t = rec.today;
  const canSkip = t.activeDay && !t.generated && !t.deferred && !t.missed && !t.locked && !rec.paused;
  const canSendNow = !rec.paused && !t.generated && (t.activeDay || t.missed);
  const dailyTotal = rec.lineInfo.reduce((s, l) => s + (l.available && l.price ? l.price * l.qty : 0), 0);

  return (
    <div className={`card space-y-3 ${rec.paused ? "bg-stone-50" : ""}`}>
      <div className="flex items-start justify-between gap-2">
        <div>
          <div className="text-2xl font-extrabold text-brand-900">🔁 {formatTimeOfDay(rec.timeOfDay)}</div>
          <div className="text-sm font-bold text-stone-600">{rec.days.map((d) => DAY_SHORT_AR[d]).join(" · ")}</div>
        </div>
        {rec.paused ? (
          <span className="rounded-full bg-stone-200 px-3 py-1 text-sm font-bold text-stone-700">⏸ موقوف مؤقتاً</span>
        ) : (
          <span className="rounded-full bg-emerald-100 px-3 py-1 text-sm font-bold text-emerald-900">فعّال</span>
        )}
      </div>

      <ul className="space-y-1">
        {rec.lineInfo.map((l, i) => (
          <li key={`${l.productId}-${l.sugar ?? "m"}-${i}`} className={`flex justify-between gap-2 ${l.available ? "" : "text-red-700"}`}>
            <span className="font-bold">
              {l.qty}× {l.nameAr}
              {l.sugar && <span className="ms-1.5 rounded-full bg-brand-100 px-2 py-0.5 text-xs text-brand-900">{SUGAR_LABEL[l.sugar]}</span>}
            </span>
            {!l.available && <span className="text-sm font-bold">{l.removed ? "حُذف من القائمة" : "نفد — سيُتخطى"}</span>}
          </li>
        ))}
      </ul>
      <div className="text-sm text-stone-600">تقريباً {fmtMoney(dailyTotal)} يومياً{rec.note ? ` · ${rec.note}` : ""}</div>

      {rec.next && (
        <div className="rounded-2xl bg-brand-50 px-3 py-2 text-sm font-bold text-brand-900">
          القادم: {formatDateStr(rec.next.date)} — {formatTimeOfDay(rec.timeOfDay)}
          {rec.next.locked && " (قيد التحضير)"}
        </div>
      )}
      {t.generated && (
        <Alert kind="success">
          طلب اليوم {t.orderNumber ? `(#${t.orderNumber}) ` : ""}أُرسل للمقهى ✅ — التعديلات تسري من الغد.
        </Alert>
      )}
      {!t.generated && t.deferred && <Alert kind="info">يبدأ من الموعد القادم (مرّ وقت اليوم).</Alert>}
      {t.skipped && <Alert kind="warn">تم تخطي طلب اليوم.</Alert>}
      {!t.generated && t.missed && (
        <Alert kind="warn">{rec.lastSkipReason || "لم يُرسل طلب اليوم بعد (تأخر عن موعده) — يمكنك إرساله الآن."}</Alert>
      )}
      {!t.generated && !t.missed && rec.lastSkipReason && <Alert kind="warn">{rec.lastSkipReason}</Alert>}
      {canSendNow && !editing && (
        <button type="button" className="btn-accent w-full" disabled={busy} onClick={sendNow}>
          ⚡ أرسل طلب اليوم للمقهى الآن
        </button>
      )}

      {editing ? (
        <div className="space-y-3 rounded-2xl border-2 border-brand-200 p-3">
          <div>
            <label className="label">الوقت</label>
            <input type="time" className="input" step={300} value={time} onChange={(e) => setTime(e.target.value)} />
          </div>
          <div>
            <div className="label">الأيام</div>
            <DayPicker value={days} onChange={setDays} />
          </div>
          <div className="space-y-2">
            <div className="label">الأصناف</div>
            {lines.map((l, idx) => (
              <div key={`${l.productId}-${l.sugar ?? "m"}-${idx}`} className="flex items-center justify-between gap-2">
                <span className="font-bold">
                  {l.nameAr}
                  {l.sugar && <span className="ms-1 text-xs text-brand-700">({SUGAR_LABEL[l.sugar]})</span>}
                </span>
                <Stepper
                  value={l.qty}
                  min={0}
                  onChange={(v) =>
                    setLines((prev) =>
                      v <= 0 ? prev.filter((_, i) => i !== idx) : prev.map((x, i) => (i === idx ? { ...x, qty: v } : x))
                    )
                  }
                />
              </div>
            ))}
          </div>
          <p className="text-sm text-stone-500">التعديل خلال {PREP_CUTOFF_MIN} دقيقة من موعد اليوم يسري من الغد.</p>
          <div className="grid grid-cols-2 gap-2">
            <button className="btn-primary" disabled={busy || !days.length || !lines.length} onClick={() => patch({ timeOfDay: time, days, lines }, "تم حفظ التعديلات")}>
              حفظ
            </button>
            <button className="btn-ghost" onClick={() => setEditing(false)}>إلغاء</button>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-2">
          <button className="btn-outline" disabled={busy} onClick={() => patch({ paused: !rec.paused }, rec.paused ? "تم الاستئناف" : "تم الإيقاف المؤقت")}>
            {rec.paused ? "▶️ استئناف" : "⏸ إيقاف مؤقت"}
          </button>
          {t.skipped ? (
            <button className="btn-outline" disabled={busy || t.locked} onClick={() => patch({ skipToday: false }, "تم إلغاء التخطي")}>
              ↩️ لا تتخطَّ اليوم
            </button>
          ) : (
            <button className="btn-outline" disabled={busy || !canSkip} onClick={() => patch({ skipToday: true }, "تم تخطي اليوم")} title={!canSkip ? "غير متاح الآن" : ""}>
              ⏭ تخطَّ اليوم
            </button>
          )}
          <button className="btn-ghost" onClick={() => setEditing(true)}>✏️ تعديل</button>
          <button className="btn-ghost text-red-700" disabled={busy} onClick={remove}>🗑 حذف</button>
        </div>
      )}
      {error && <Alert kind="error">{error}</Alert>}
    </div>
  );
}
