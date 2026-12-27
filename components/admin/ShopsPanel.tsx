"use client";

import { useState } from "react";
import { Alert, Spinner } from "@/components/ui";
import { api } from "@/lib/client/api";
import { usePolling } from "@/lib/client/hooks";
import { formatDateTime } from "@/lib/time";
import type { PublicShop } from "@/lib/types";

type ShopRow = PublicShop & { orderCount: number; deliveredCount: number; lastOrderAt: string | null };

export function ShopsPanel({ pin }: { pin: string }) {
  const { data, error, reload } = usePolling(
    () => api<{ shops: ShopRow[] }>("/api/admin/shops", { adminPin: pin }).then((r) => r.shops),
    30000,
    [pin]
  );
  const [msg, setMsg] = useState<{ kind: "success" | "error"; text: string } | null>(null);

  async function patchShop(s: ShopRow, body: { approved?: boolean; resetPin?: boolean }, okText?: string) {
    setMsg(null);
    try {
      await api(`/api/admin/shops/${s.id}`, { method: "PATCH", adminPin: pin, body });
      if (okText) setMsg({ kind: "success", text: okText });
      reload();
    } catch (e) {
      setMsg({ kind: "error", text: (e as Error).message });
    }
  }

  if (error) return <Alert kind="error">{error}</Alert>;
  if (!data) return <Spinner />;
  return (
    <div className="space-y-3">
      {msg && <Alert kind={msg.kind}>{msg.text}</Alert>}
      <p className="text-sm text-stone-600">المحلات الجديدة تُعتمد تلقائياً عند تأكيد أول توصيل، أو يمكنك اعتمادها أو إزالة رمزها السري هنا.</p>
      {data.map((s) => (
        <div key={s.id} className={`card space-y-2 ${s.approved ? "" : "border-s-8 border-amber-400"}`}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-lg font-extrabold">🏪 {s.name}</div>
            <span className={`rounded-full px-3 py-1 text-sm font-bold ${s.approved ? "bg-emerald-100 text-emerald-900" : "bg-amber-100 text-amber-900"}`}>
              {s.approved ? "معتمد" : "بانتظار الموافقة"}
            </span>
          </div>
          <div className="text-stone-700">📍 {s.locationNote}</div>
          <div className="flex flex-wrap gap-3 text-sm font-bold text-stone-600">
            <a href={`tel:${s.phone}`} className="text-brand-700 underline" dir="ltr">📞 {s.phone}</a>
            <span>الطلبات: {s.orderCount} (مُسلَّم {s.deliveredCount})</span>
            {s.lastOrderAt && <span>آخر طلب: {formatDateTime(s.lastOrderAt)}</span>}
            {s.hasPin && <span>🔒 رمز سري</span>}
          </div>
          <div className="flex flex-wrap gap-2">
            {s.approved ? (
              <button className="btn-ghost min-h-11 text-sm" onClick={() => patchShop(s, { approved: false })}>إلغاء الاعتماد</button>
            ) : (
              <button className="btn-primary flex-1" onClick={() => patchShop(s, { approved: true }, `تم اعتماد «${s.name}» ✅`)}>✅ اعتماد المحل</button>
            )}
            {s.hasPin && (
              <button
                className="btn-outline min-h-11 text-sm"
                onClick={() =>
                  confirm(`إزالة الرمز السري لمحل «${s.name}»؟ سيتمكن من الدخول برقمه مباشرة.`) &&
                  patchShop(s, { resetPin: true }, `تمت إزالة الرمز السري لـ «${s.name}» 🔓`)
                }
              >
                🔓 إزالة الرمز السري
              </button>
            )}
          </div>
        </div>
      ))}
    </div>
  );
}
