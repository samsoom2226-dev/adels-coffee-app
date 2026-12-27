"use client";

import { useEffect, useRef, useState } from "react";
import { Alert, Spinner, StatusBadge, TypeBadge } from "@/components/ui";
import { api } from "@/lib/client/api";
import { fmtMoney, STATUS_LABEL, SUGAR_LABEL, TYPE_LABEL } from "@/lib/labels";
import { addDaysToDateStr, formatDateTime, localDateStr, relativeMinutes } from "@/lib/time";
import { ORDER_STATUSES, ORDER_TYPES, type Order, type OrderStatus } from "@/lib/types";

const NEXT: Partial<Record<OrderStatus, { to: OrderStatus; label: string }>> = {
  pending_approval: { to: "preparing", label: "✅ قبول وبدء التحضير" },
  new: { to: "preparing", label: "☕ بدء التحضير" },
  preparing: { to: "out_for_delivery", label: "🛵 خرج للتوصيل" },
  out_for_delivery: { to: "delivered", label: "✅ تم التسليم" },
};

function beep(ctx: AudioContext) {
  const tone = (freq: number, start: number) => {
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = "sine";
    o.frequency.value = freq;
    g.gain.setValueAtTime(0.0001, ctx.currentTime + start);
    g.gain.exponentialRampToValueAtTime(0.5, ctx.currentTime + start + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + start + 0.35);
    o.connect(g).connect(ctx.destination);
    o.start(ctx.currentTime + start);
    o.stop(ctx.currentTime + start + 0.4);
  };
  tone(880, 0);
  tone(1175, 0.4);
  tone(880, 0.8);
}

interface Resp {
  orders: Order[];
  counts: Record<OrderStatus, number>;
  pendingShops: number;
  serverTime: string;
}

export function OrdersQueue({ pin, onCounts }: { pin: string; onCounts: (n: number) => void }) {
  const [type, setType] = useState<string>("all");
  const [status, setStatus] = useState<string>("active");
  const [date, setDate] = useState<string>("");
  const [data, setData] = useState<Resp | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [sound, setSound] = useState(false);
  const [fresh, setFresh] = useState<Set<string>>(new Set());
  const [busyId, setBusyId] = useState<string | null>(null);
  const [clearing, setClearing] = useState(false);
  const audio = useRef<AudioContext | null>(null);
  const lastServerTime = useRef<string | null>(null);
  const soundRef = useRef(sound);
  soundRef.current = sound;

  useEffect(() => setSound(localStorage.getItem("adels:sound") === "1"), []);

  const showHistoryTools = status === "delivered" || status === "cancelled" || status === "all";
  const activeDate = showHistoryTools ? date : "";

  async function load() {
    try {
      const qs = new URLSearchParams({
        status,
        ...(type !== "all" ? { type } : {}),
        ...(activeDate ? { date: activeDate } : {}),
      });
      const r = await api<Resp>(`/api/admin/orders?${qs}`, { adminPin: pin });
      const prev = lastServerTime.current;
      if (prev) {
        const newOnes = r.orders.filter((o) => o.createdAt > prev);
        if (newOnes.length) {
          setFresh((s) => new Set([...s, ...newOnes.map((o) => o.id)]));
          if (soundRef.current && audio.current) beep(audio.current);
        }
      }
      lastServerTime.current = r.serverTime;
      setData(r);
      setError(null);
      const waiting = r.counts.new + r.counts.pending_approval;
      onCounts(waiting);
      document.title = waiting ? `(${waiting}) طلبات جديدة — Adel's coffee` : "لوحة التحكم — Adel's coffee";
    } catch (e) {
      setError((e as Error).message);
    }
  }

  useEffect(() => {
    load();
    const t = setInterval(load, 5000);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [type, status, activeDate, pin]);

  function toggleSound() {
    const next = !sound;
    setSound(next);
    localStorage.setItem("adels:sound", next ? "1" : "0");
    if (next) {
      // AudioContext must be created/resumed from a user gesture.
      audio.current ??= new AudioContext();
      audio.current.resume();
      beep(audio.current);
    }
  }

  async function update(o: Order, to: OrderStatus) {
    if (to === "cancelled" && !confirm(`إلغاء الطلب #${o.number}؟`)) return;
    setBusyId(o.id);
    try {
      const r = await api<{ earned: string[]; shopApproved: boolean }>(`/api/admin/orders/${o.id}`, {
        method: "PATCH",
        adminPin: pin,
        body: { status: to },
      });
      const parts = [`#${o.number}: ${STATUS_LABEL[to]}`];
      if (r.shopApproved) parts.push(`تم اعتماد «${o.shopName}» ✅`);
      if (r.earned.length) parts.push(`🎁 ربح كوب مجاني: ${r.earned.join("، ")}`);
      setToast(parts.join(" — "));
      setFresh((s) => {
        const n = new Set(s);
        n.delete(o.id);
        return n;
      });
      await load();
    } catch (e) {
      setToast((e as Error).message);
    } finally {
      setBusyId(null);
    }
  }

  async function deleteOrder(o: Order) {
    if (!confirm(`حذف الطلب #${o.number} من السجل نهائياً؟ (لن يؤثر على نقاط الولاء)`)) return;
    setBusyId(o.id);
    try {
      await api(`/api/admin/orders/${o.id}`, { method: "DELETE", adminPin: pin });
      setToast(`تم حذف الطلب #${o.number} من السجل`);
      await load();
    } catch (e) {
      setToast((e as Error).message);
    } finally {
      setBusyId(null);
    }
  }

  async function clearHistory() {
    const scope =
      status === "delivered"
        ? activeDate
          ? `الطلبات المُسلَّمة بتاريخ ${activeDate}`
          : "جميع الطلبات المُسلَّمة"
        : status === "cancelled"
          ? activeDate
            ? `الطلبات الملغاة بتاريخ ${activeDate}`
            : "جميع الطلبات الملغاة"
          : activeDate
            ? `الطلبات المنتهية بتاريخ ${activeDate}`
            : "جميع الطلبات المنتهية (المُسلَّمة والملغاة)";
    if (!confirm(`حذف ${scope} من السجل نهائياً؟ (الطلبات الجارية ونقاط الولاء لن تتأثر)`)) return;
    setClearing(true);
    try {
      const qs = new URLSearchParams({
        ...(status === "delivered" || status === "cancelled" ? { status } : {}),
        ...(activeDate ? { date: activeDate } : {}),
      });
      const r = await api<{ deleted: number }>(`/api/admin/orders?${qs}`, { method: "DELETE", adminPin: pin });
      setToast(r.deleted ? `تم حذف ${r.deleted} طلب من السجل 🗑` : "لا توجد طلبات منتهية للحذف");
      await load();
    } catch (e) {
      setToast((e as Error).message);
    } finally {
      setClearing(false);
    }
  }

  const chip = (active: boolean) =>
    `chip ${active ? "border-brand-800 bg-brand-800 text-white" : "border-brand-200 bg-white text-brand-900"}`;

  const today = localDateStr();
  const yesterday = addDaysToDateStr(today, -1);
  const finishedInView = (data?.orders ?? []).filter((o) => o.status === "delivered" || o.status === "cancelled");
  const deliveredSum = (data?.orders ?? [])
    .filter((o) => o.status === "delivered")
    .reduce((s, o) => s + o.total, 0);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button onClick={toggleSound} className={sound ? "btn-accent" : "btn-outline"} aria-pressed={sound}>
          {sound ? "🔔 التنبيه الصوتي مفعّل" : "🔕 تفعيل التنبيه الصوتي"}
        </button>
        {data && (
          <div className="text-sm font-bold text-stone-600">
            جديد {data.counts.new} · بانتظار الموافقة {data.counts.pending_approval} · قيد التحضير {data.counts.preparing}
          </div>
        )}
      </div>

      <div className="space-y-2">
        <div className="flex gap-2 overflow-x-auto pb-1">
          <button className={chip(type === "all")} onClick={() => setType("all")}>كل الأنواع</button>
          {ORDER_TYPES.map((t) => (
            <button key={t} className={chip(type === t)} onClick={() => setType(t)}>{TYPE_LABEL[t]}</button>
          ))}
        </div>
        <div className="flex gap-2 overflow-x-auto pb-1">
          <button className={chip(status === "active")} onClick={() => setStatus("active")}>النشطة</button>
          {ORDER_STATUSES.map((s) => (
            <button key={s} className={chip(status === s)} onClick={() => setStatus(s)}>
              {STATUS_LABEL[s]} {data?.counts[s] ? `(${data.counts[s]})` : ""}
            </button>
          ))}
          <button className={chip(status === "all")} onClick={() => setStatus("all")}>الكل</button>
        </div>

        {showHistoryTools && (
          <div className="card flex flex-wrap items-center justify-between gap-2 p-3">
            <div className="flex flex-wrap items-center gap-2">
              <button className={chip(date === "")} onClick={() => setDate("")}>كل التواريخ</button>
              <button className={chip(date === today)} onClick={() => setDate(today)}>اليوم</button>
              <button className={chip(date === yesterday)} onClick={() => setDate(yesterday)}>أمس</button>
              <input
                type="date"
                aria-label="تصفية حسب التاريخ"
                className="min-h-10 rounded-full border-2 border-brand-200 bg-white px-3 text-sm font-bold text-brand-900 focus:border-brand-700 focus:outline-none"
                value={date}
                max={today}
                onChange={(e) => setDate(e.target.value)}
              />
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {status === "delivered" && data && (
                <span className="rounded-full bg-emerald-50 px-3 py-1.5 text-sm font-extrabold text-emerald-900 ring-1 ring-emerald-200">
                  {data.orders.length} طلب · {fmtMoney(deliveredSum)}
                </span>
              )}
              {finishedInView.length > 0 && (
                <button
                  type="button"
                  className="chip border-red-200 bg-red-50 text-red-800 hover:bg-red-100"
                  disabled={clearing}
                  onClick={clearHistory}
                >
                  🗑 مسح السجل ({finishedInView.length})
                </button>
              )}
            </div>
          </div>
        )}
      </div>

      {toast && (
        <Alert kind="info">
          <div className="flex justify-between gap-2">
            <span>{toast}</span>
            <button onClick={() => setToast(null)} aria-label="إغلاق">✕</button>
          </div>
        </Alert>
      )}
      {error && <Alert kind="error">{error}</Alert>}
      {!data ? (
        <Spinner />
      ) : !data.orders.length ? (
        <div className="card py-10 text-center text-lg font-bold text-stone-500">لا توجد طلبات هنا ☕</div>
      ) : (
        <div className="grid gap-3 lg:grid-cols-2">
          {data.orders.map((o) => {
            const next = NEXT[o.status];
            const terminal = o.status === "delivered" || o.status === "cancelled";
            const isFresh = fresh.has(o.id);
            return (
              <div key={o.id} className={`card space-y-3 ${isFresh ? "ring-4 ring-accent-400" : ""} ${o.status === "pending_approval" ? "border-s-8 border-amber-400" : ""}`}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="text-2xl font-extrabold">#{o.number}</span>
                    {isFresh && <span className="rounded-full bg-red-600 px-2 py-0.5 text-xs font-bold text-white">جديد!</span>}
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    <TypeBadge type={o.type} />
                    <StatusBadge status={o.status} />
                  </div>
                </div>

                {o.status === "pending_approval" && (
                  <div className="rounded-xl bg-amber-50 px-3 py-2 text-sm font-bold text-amber-900">
                    🆕 محل جديد — يُعتمد تلقائياً عند تأكيد أول توصيل
                  </div>
                )}

                <div>
                  <div className="text-xl font-extrabold">🏪 {o.shopName}</div>
                  <div className="text-lg text-stone-800">📍 {o.locationNote}</div>
                  <div className="mt-1 flex flex-wrap gap-3 text-sm font-bold">
                    <a href={`tel:${o.shopPhone}`} className="text-brand-700 underline" dir="ltr">📞 {o.shopPhone}</a>
                    {o.lat != null && o.lng != null && (
                      <a href={`https://maps.google.com/?q=${o.lat},${o.lng}`} target="_blank" rel="noreferrer" className="text-brand-700 underline">
                        🗺️ الخريطة
                      </a>
                    )}
                  </div>
                </div>

                <div className="rounded-xl bg-brand-50 px-3 py-2 font-bold">
                  {o.scheduledFor ? (
                    <>⏰ التوصيل: {formatDateTime(o.scheduledFor)} <span className="text-brand-700">({relativeMinutes(o.scheduledFor)})</span></>
                  ) : (
                    <>⚡ فوري — {relativeMinutes(o.createdAt)}</>
                  )}
                </div>

                <ul className="space-y-1.5 text-lg">
                  {o.lines.map((l, i) => (
                    <li key={`${l.productId}-${l.sugar ?? "m"}-${i}`} className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-extrabold">
                        {l.qty}× {l.nameAr}
                        {l.freeQty > 0 && <span className="ms-2 text-sm text-emerald-700">({l.freeQty} مجاني)</span>}
                      </span>
                      {l.sugar && (
                        <span className="rounded-full bg-brand-100 px-3 py-0.5 text-sm font-bold text-brand-900">
                          {SUGAR_LABEL[l.sugar]}
                        </span>
                      )}
                    </li>
                  ))}
                </ul>
                {o.note && <div className="rounded-xl bg-yellow-50 px-3 py-2 font-bold">📝 {o.note}</div>}
                {o.warnings.map((w) => (
                  <Alert key={w} kind="warn">{w}</Alert>
                ))}
                <div className="flex justify-between border-t border-brand-100 pt-2 text-lg font-extrabold">
                  <span>المطلوب تحصيله</span>
                  <span>{fmtMoney(o.total)}</span>
                </div>

                {!terminal ? (
                  <div className="space-y-2">
                    {next && (
                      <button className="btn-primary w-full min-h-14 text-lg" disabled={busyId === o.id} onClick={() => update(o, next.to)}>
                        {next.label}
                      </button>
                    )}
                    <div className="flex flex-wrap gap-1.5">
                      {(["preparing", "out_for_delivery", "delivered"] as OrderStatus[])
                        .filter((s) => s !== o.status && s !== next?.to)
                        .map((s) => (
                          <button key={s} className="chip border-brand-200 bg-white text-brand-900" disabled={busyId === o.id} onClick={() => update(o, s)}>
                            {STATUS_LABEL[s]}
                          </button>
                        ))}
                      <button className="chip border-red-200 bg-white text-red-700" disabled={busyId === o.id} onClick={() => update(o, "cancelled")}>
                        إلغاء
                      </button>
                    </div>
                  </div>
                ) : (
                  <button
                    type="button"
                    className="btn-ghost w-full min-h-11 text-sm text-red-700"
                    disabled={busyId === o.id}
                    onClick={() => deleteOrder(o)}
                  >
                    🗑 حذف من السجل
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
