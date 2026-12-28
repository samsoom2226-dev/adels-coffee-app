"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { AppShell } from "@/components/AppShell";
import { DayPicker } from "@/components/DayPicker";
import { useCart } from "@/components/providers/CartProvider";
import { useSession } from "@/components/providers/SessionProvider";
import { Alert, Spinner, Stepper } from "@/components/ui";
import { api } from "@/lib/client/api";
import { useLoyalty, useMenu } from "@/lib/client/hooks";
import { MAX_SCHEDULE_DAYS, PREP_CUTOFF_MIN, SHOP_TZ } from "@/lib/config";
import { fmtMoney, SUGAR_SHORT } from "@/lib/labels";
import { addDaysToDateStr, formatTimeOfDay, localDateStr, localTimeStr, zonedToUtc } from "@/lib/time";
import { SUGAR_LEVELS, type OrderType } from "@/lib/types";

function defaultSlot() {
  // next quarter-hour at least cutoff+15 min ahead, in shop timezone
  const t = new Date(Date.now() + (PREP_CUTOFF_MIN + 15) * 60000);
  t.setMinutes(Math.ceil(t.getMinutes() / 15) * 15, 0, 0);
  return { date: localDateStr(t), time: localTimeStr(t) };
}

function Cart() {
  const { session } = useSession();
  const router = useRouter();
  const cart = useCart();
  const menu = useMenu();
  const loyalty = useLoyalty(session?.token);
  const [type, setType] = useState<OrderType>("instant");
  const slot = useMemo(defaultSlot, []);
  const [date, setDate] = useState(slot.date);
  const [time, setTime] = useState(slot.time);
  const [recTime, setRecTime] = useState("08:30");
  const [days, setDays] = useState<number[]>([0, 1, 2, 3, 4]);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (menu.loading && !menu.data) return <Spinner />;
  const products = menu.data ?? [];

  const rows = cart.lines.map((l) => {
    const p = products.find((x) => x.id === l.productId);
    const free = loyalty.data?.find((r) => r.productId === l.productId)?.freeAvailable ?? 0;
    return { line: l, product: p, freeAvail: free, problem: !p ? "لم يعد في القائمة" : !p.isAvailable ? "نفد حالياً" : null };
  });
  const hasProblem = rows.some((r) => r.problem);
  const useFree = type !== "recurring";
  const subtotal = rows.reduce((s, r) => s + (r.product?.price ?? 0) * r.line.qty, 0);
  const discount = useFree ? rows.reduce((s, r) => s + (r.product?.price ?? 0) * r.line.freeQty, 0) : 0;

  const today = localDateStr();
  const scheduledInvalid =
    type === "scheduled" && (!date || !time || zonedToUtc(date, time).getTime() < Date.now() + PREP_CUTOFF_MIN * 60000);

  async function submit() {
    setError(null);
    setBusy(true);
    try {
      const r = await api<{ order?: { number: number }; startsFrom?: string; createdNow?: boolean }>("/api/orders", {
        method: "POST",
        token: session!.token,
        body: {
          type,
          lines: cart.lines.map((l) => ({ ...l, freeQty: useFree ? l.freeQty : 0, sugar: l.sugar ?? "medium" })),
          scheduledDate: date,
          scheduledTime: time,
          recurring: { timeOfDay: recTime, days },
          note,
        },
      });
      cart.clear();
      cart.setNotice(null);
      const msg = r.order
        ? `تم إرسال الطلب #${r.order.number} ✅`
        : r.createdNow
          ? "تم حفظ الطلب اليومي ✅ وأُرسل طلب اليوم للمقهى الآن"
          : r.startsFrom === "tomorrow"
            ? "تم حفظ الطلب اليومي ✅ يبدأ من الغد (مرّ وقت اليوم)"
            : "تم حفظ الطلب اليومي ✅ سيُرسل قبل الموعد بـ 30 دقيقة";
      router.push(`/orders?msg=${encodeURIComponent(msg)}${r.order ? "" : "#recurring"}`);
    } catch (e) {
      setError((e as Error).message);
      menu.reload();
      loyalty.reload();
    } finally {
      setBusy(false);
    }
  }

  if (!cart.lines.length) {
    return (
      <div className="space-y-4 py-10 text-center">
        <div className="text-6xl">🛒</div>
        <p className="text-xl font-bold">السلة فارغة</p>
        <Link href="/" className="btn-primary">تصفح القائمة</Link>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <h1 className="text-2xl font-extrabold text-brand-900">السلة</h1>
      {cart.notice && (
        <Alert kind="warn">
          <div className="flex items-start justify-between gap-2">
            <span>{cart.notice}</span>
            <button className="font-bold" onClick={() => cart.setNotice(null)} aria-label="إغلاق">✕</button>
          </div>
        </Alert>
      )}

      <div className="space-y-3">
        {rows.map(({ line, product, freeAvail, problem }) => {
          const sugar = line.sugar ?? "medium";
          const otherFree = cart.lines
            .filter((x) => x.productId === line.productId && (x.sugar ?? "medium") !== sugar)
            .reduce((s, x) => s + x.freeQty, 0);
          const maxFree = Math.max(0, Math.min(freeAvail - otherFree, line.qty));
          return (
            <div key={`${line.productId}:${sugar}`} className={`card ${problem ? "ring-2 ring-red-300" : ""}`}>
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="text-lg font-extrabold">{product?.nameAr ?? "صنف محذوف"}</div>
                  {product && <div className="font-bold text-brand-700">{fmtMoney(product.price)} × {line.qty}</div>}
                  {problem && <div className="font-bold text-red-700">⚠️ {problem}</div>}
                </div>
                {problem ? (
                  <button className="btn-danger min-h-11 px-4" onClick={() => cart.remove(line.productId, sugar)}>إزالة</button>
                ) : (
                  <Stepper value={line.qty} onChange={(v) => cart.setQty(line.productId, v, sugar)} />
                )}
              </div>
              {!problem && (
                <div className="mt-3 space-y-1.5">
                  <div className="text-xs font-bold text-stone-500">مستوى السكر</div>
                  <div className="grid grid-cols-4 gap-1.5">
                    {SUGAR_LEVELS.map((lvl) => {
                      const active = sugar === lvl;
                      return (
                        <button
                          key={lvl}
                          type="button"
                          aria-pressed={active}
                          onClick={() => cart.setSugar(line.productId, sugar, lvl)}
                          className={`min-h-10 rounded-xl px-1.5 text-sm font-bold ring-2 transition ${
                            active
                              ? "bg-brand-800 text-white ring-brand-800"
                              : "bg-brand-50 text-brand-900 ring-brand-200 hover:bg-brand-100"
                          }`}
                        >
                          {SUGAR_SHORT[lvl]}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
              {useFree && !problem && maxFree > 0 && (
                <div className="mt-3 flex items-center justify-between gap-2 rounded-2xl bg-emerald-50 p-2 ps-3 ring-1 ring-emerald-200">
                  <div className="text-sm font-bold text-emerald-900">
                    🎁 أكواب مجانية ({maxFree} متاح)
                  </div>
                  <Stepper
                    value={line.freeQty}
                    max={maxFree}
                    onChange={(v) => cart.setFree(line.productId, v, sugar)}
                    label="أكواب مجانية"
                  />
                </div>
              )}
            </div>
          );
        })}
        <Link href="/" className="btn-ghost w-full">+ أضف أصنافاً أخرى</Link>
      </div>

      <section className="card space-y-4">
        <h2 className="text-lg font-extrabold">متى تريد الطلب؟</h2>
        <div className="grid grid-cols-3 gap-2">
          {(
            [
              ["instant", "⚡ الآن"],
              ["scheduled", "🗓️ موعد محدد"],
              ["recurring", "🔁 يومياً"],
            ] as [OrderType, string][]
          ).map(([t, label]) => (
            <button
              key={t}
              type="button"
              onClick={() => setType(t)}
              aria-pressed={type === t}
              className={`min-h-14 rounded-2xl text-base font-extrabold ring-2 ${
                type === t ? "bg-brand-800 text-white ring-brand-800" : "bg-white text-brand-900 ring-brand-200"
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {type === "scheduled" && (
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="label" htmlFor="d">التاريخ</label>
              <input id="d" type="date" className="input" min={today} max={addDaysToDateStr(today, MAX_SCHEDULE_DAYS)} value={date} onChange={(e) => setDate(e.target.value)} />
            </div>
            <div>
              <label className="label" htmlFor="t">الوقت</label>
              <input id="t" type="time" className="input" step={300} value={time} onChange={(e) => setTime(e.target.value)} />
            </div>
            {scheduledInvalid && (
              <p className="col-span-2 text-sm font-bold text-red-700">اختر موعداً بعد {PREP_CUTOFF_MIN} دقيقة على الأقل من الآن.</p>
            )}
          </div>
        )}

        {type === "recurring" && (
          <div className="space-y-3">
            <div>
              <label className="label" htmlFor="rt">وقت التوصيل اليومي</label>
              <input id="rt" type="time" className="input" step={300} value={recTime} onChange={(e) => setRecTime(e.target.value)} />
              <p className="mt-1 text-sm text-stone-500">يصل يومياً الساعة {formatTimeOfDay(recTime || "00:00")}</p>
            </div>
            <div>
              <div className="label">الأيام</div>
              <DayPicker value={days} onChange={setDays} />
            </div>
            <Alert kind="info">
              يُرسل الطلب للتحضير قبل الموعد بـ {PREP_CUTOFF_MIN} دقيقة. يمكنك الإيقاف المؤقت أو تخطي يوم أو التعديل قبل ذلك من «طلباتي». الأكواب المجانية تُطبَّق على الطلبات الفورية والمجدولة فقط.
            </Alert>
          </div>
        )}
        <p className="text-xs text-stone-500">الأوقات حسب توقيت المقهى ({SHOP_TZ}).</p>
      </section>

      <section className="card space-y-3">
        <div className="flex items-start justify-between gap-2">
          <div>
            <h2 className="text-lg font-extrabold">التوصيل إلى</h2>
            <div className="font-bold">{session!.shop.name}</div>
            <div className="text-stone-700">📍 {session!.shop.locationNote}</div>
          </div>
          <Link href="/account" className="btn-ghost min-h-10 shrink-0 px-3 text-sm">تعديل</Link>
        </div>
        <div>
          <label className="label" htmlFor="note">ملاحظة للطلب (اختياري)</label>
          <input id="note" className="input" placeholder="مثال: سكر خفيف" maxLength={200} value={note} onChange={(e) => setNote(e.target.value)} />
        </div>
      </section>

      <section className="card space-y-2 text-lg">
        <div className="flex justify-between"><span>المجموع</span><span className="font-bold">{fmtMoney(subtotal)}</span></div>
        {discount > 0 && (
          <div className="flex justify-between text-emerald-700"><span>أكواب مجانية</span><span className="font-bold">− {fmtMoney(discount)}</span></div>
        )}
        <div className="flex justify-between border-t border-brand-100 pt-2 text-xl font-extrabold">
          <span>الإجمالي {type === "recurring" ? "(لكل يوم)" : ""}</span>
          <span>{fmtMoney(subtotal - discount)}</span>
        </div>
        <p className="text-sm text-stone-500">الدفع عند الاستلام.</p>
      </section>

      {error && <Alert kind="error">{error}</Alert>}

      <button
        className="btn-primary w-full min-h-16 text-xl"
        onClick={submit}
        disabled={busy || hasProblem || scheduledInvalid || (type === "recurring" && (!days.length || !recTime))}
      >
        {busy ? "جاري الإرسال…" : type === "recurring" ? "حفظ الطلب اليومي" : type === "scheduled" ? "جدولة الطلب" : "أرسل الطلب الآن"}
      </button>
      {hasProblem && <p className="text-center font-bold text-red-700">أزل الأصناف غير المتوفرة للمتابعة.</p>}
    </div>
  );
}

export default function Page() {
  return (
    <AppShell>
      <Cart />
    </AppShell>
  );
}
