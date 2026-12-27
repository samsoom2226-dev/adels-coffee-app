"use client";

import { useState } from "react";
import { api } from "@/lib/client/api";
import type { PublicShop } from "@/lib/types";
import { Brand } from "./Brand";
import { LocationPicker } from "./LocationPicker";
import { useSession } from "./providers/SessionProvider";
import { Alert } from "./ui";

type Step = "phone" | "existing" | "register";

/** Fast phone sign-in — no OTP/SMS in this MVP. */
export function SignIn() {
  const { signIn, recent } = useSession();
  const [step, setStep] = useState<Step>("phone");
  const [phone, setPhone] = useState("");
  const [pin, setPin] = useState("");
  const [hasPin, setHasPin] = useState(false);
  const [existingName, setExistingName] = useState("");
  const [shopName, setShopName] = useState("");
  const [locationNote, setLocationNote] = useState("");
  const [coords, setCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function lookup(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const r = await api<{ exists: boolean; hasPin: boolean; shopName: string | null }>("/api/auth/lookup", {
        method: "POST",
        body: { phone },
      });
      if (r.exists) {
        setHasPin(r.hasPin);
        setExistingName(r.shopName ?? "");
        if (!r.hasPin) await submit();
        else setStep("existing");
      } else setStep("register");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function submit(e?: React.FormEvent) {
    e?.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const r = await api<{ token: string; shop: PublicShop }>("/api/auth/signin", {
        method: "POST",
        body: { phone, pin: pin || undefined, shopName, locationNote, lat: coords?.lat, lng: coords?.lng },
      });
      signIn({ token: r.token, shop: r.shop });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto flex min-h-dvh max-w-md flex-col">
      <div className="rounded-b-[2.5rem] bg-brand-800 px-6 pb-10 pt-12 text-white">
        <Brand size="lg" light />
        <p className="mt-5 text-lg font-medium text-brand-100">اطلب قهوة محلك من غير اتصال — توصيل لباب المحل في شارعنا.</p>
      </div>

      <div className="-mt-6 flex-1 px-4 pb-10">
        <div className="card space-y-4 p-5">
          {step === "phone" && (
            <form onSubmit={lookup} className="space-y-4">
              <h1 className="text-2xl font-extrabold text-brand-900">تسجيل الدخول السريع</h1>
              <div>
                <label className="label" htmlFor="phone">رقم الجوال</label>
                <input
                  id="phone"
                  className="input text-left text-xl tracking-wider"
                  dir="ltr"
                  inputMode="tel"
                  autoComplete="tel"
                  placeholder="05xxxxxxxx"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  required
                />
              </div>
              {error && <Alert kind="error">{error}</Alert>}
              <button className="btn-primary w-full text-lg" disabled={busy || phone.length < 8}>
                {busy ? "لحظة…" : "متابعة"}
              </button>
              <p className="text-center text-sm text-stone-500">بدون رسائل تحقق — ستبقى مسجلاً على هذا الجوال.</p>
            </form>
          )}

          {step === "existing" && (
            <form onSubmit={submit} className="space-y-4">
              <h1 className="text-2xl font-extrabold text-brand-900">أهلاً {existingName} 👋</h1>
              {hasPin && (
                <div>
                  <label className="label" htmlFor="pin">الرمز السري (4 أرقام)</label>
                  <input
                    id="pin"
                    className="input text-center text-2xl tracking-[0.5em]"
                    dir="ltr"
                    inputMode="numeric"
                    maxLength={4}
                    value={pin}
                    onChange={(e) => setPin(e.target.value.replace(/\D/g, ""))}
                    autoFocus
                  />
                  <p className="mt-1.5 text-sm text-stone-500">نسيت الرمز؟ اطلب من مقهى عادل إعادة تعيينه.</p>
                </div>
              )}
              {error && <Alert kind="error">{error}</Alert>}
              <button className="btn-primary w-full text-lg" disabled={busy || (hasPin && pin.length !== 4)}>
                دخول
              </button>
              <button type="button" className="btn-ghost w-full" onClick={() => setStep("phone")}>رقم آخر</button>
            </form>
          )}

          {step === "register" && (
            <form onSubmit={submit} className="space-y-4">
              <h1 className="text-2xl font-extrabold text-brand-900">تسجيل محل جديد</h1>
              <p className="text-stone-600" dir="ltr">{phone}</p>
              <div>
                <label className="label" htmlFor="shop">اسم المحل *</label>
                <input id="shop" className="input" placeholder="مثال: صيدلية النور" value={shopName} onChange={(e) => setShopName(e.target.value)} required />
              </div>
              <div>
                <label className="label" htmlFor="loc">وصف موقع التوصيل *</label>
                <textarea
                  id="loc"
                  className="input min-h-24 py-3"
                  placeholder="مثال: بجانب الصيدلية، مدخل الموظفين"
                  value={locationNote}
                  onChange={(e) => setLocationNote(e.target.value)}
                  required
                />
              </div>
              <LocationPicker value={coords} onChange={setCoords} />
              <div>
                <label className="label" htmlFor="newpin">رمز سري اختياري (4 أرقام)</label>
                <input
                  id="newpin"
                  className="input text-center text-xl tracking-[0.4em]"
                  dir="ltr"
                  inputMode="numeric"
                  maxLength={4}
                  placeholder="----"
                  value={pin}
                  onChange={(e) => setPin(e.target.value.replace(/\D/g, ""))}
                />
                <p className="mt-1 text-sm text-stone-500">يمنع غيرك من الطلب باسم محلك من جوال آخر.</p>
              </div>
              {error && <Alert kind="error">{error}</Alert>}
              <button className="btn-primary w-full text-lg" disabled={busy || !shopName.trim() || locationNote.trim().length < 4 || (pin.length > 0 && pin.length !== 4)}>
                {busy ? "لحظة…" : "تسجيل وبدء الطلب"}
              </button>
              <button type="button" className="btn-ghost w-full" onClick={() => setStep("phone")}>رجوع</button>
            </form>
          )}
        </div>

        {step === "phone" && recent.length > 0 && (
          <div className="mt-6">
            <h2 className="mb-2 font-bold text-brand-900">محلات سجلت بها على هذا الجوال</h2>
            <div className="space-y-2">
              {recent.map((r) => (
                <button key={r.shop.id} onClick={() => signIn(r)} className="card flex w-full items-center justify-between text-start">
                  <span className="text-lg font-bold">🏪 {r.shop.name}</span>
                  <span className="text-sm text-stone-500" dir="ltr">{r.shop.phone}</span>
                </button>
              ))}
            </div>
          </div>
        )}

        <p className="mt-8 text-center text-sm text-stone-500">
          صاحب المقهى؟ <a href="/admin" className="font-bold text-brand-800 underline">لوحة التحكم</a>
        </p>
      </div>
    </div>
  );
}
