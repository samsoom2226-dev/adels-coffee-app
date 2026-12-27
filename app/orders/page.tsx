"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { AppShell } from "@/components/AppShell";
import { useCart } from "@/components/providers/CartProvider";
import { useSession } from "@/components/providers/SessionProvider";
import { RecurringCard } from "@/components/RecurringCard";
import { Alert, Spinner, StatusBadge, TypeBadge } from "@/components/ui";
import { api } from "@/lib/client/api";
import { useMenu, useOrders, usePolling } from "@/lib/client/hooks";
import { cartFromOrder, reorderNotice } from "@/lib/client/reorder";
import { customerCancelState, fmtMoney, SUGAR_LABEL } from "@/lib/labels";
import { formatDateTime } from "@/lib/time";
import type { Order, RecurringView } from "@/lib/types";

function OrderCard({ order, onReorder, onCancel }: { order: Order; onReorder: () => void; onCancel: () => void }) {
  const cancel = customerCancelState(order);
  return (
    <div className="card space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="text-lg font-extrabold">طلب #{order.number}</div>
        <StatusBadge status={order.status} />
      </div>
      <div className="flex flex-wrap items-center gap-2 text-sm text-stone-600">
        <TypeBadge type={order.type} />
        <span>{order.scheduledFor ? `موعد التوصيل: ${formatDateTime(order.scheduledFor)}` : formatDateTime(order.createdAt)}</span>
      </div>
      <ul className="space-y-1">
        {order.lines.map((l, i) => (
          <li key={`${l.productId}-${l.sugar ?? "m"}-${i}`} className="flex justify-between gap-2">
            <span className="font-bold">
              {l.qty}× {l.nameAr}
              {l.sugar && <span className="ms-1.5 rounded-full bg-brand-100 px-2 py-0.5 text-xs text-brand-900">{SUGAR_LABEL[l.sugar]}</span>}
              {l.freeQty > 0 && <span className="ms-2 text-sm text-emerald-700">({l.freeQty} مجاني 🎁)</span>}
            </span>
            <span>{fmtMoney(l.unitPrice * (l.qty - l.freeQty))}</span>
          </li>
        ))}
      </ul>
      {order.warnings.map((w) => (
        <Alert key={w} kind="warn">{w}</Alert>
      ))}
      {order.note && <div className="text-sm text-stone-600">📝 {order.note}</div>}
      <div className="flex justify-between border-t border-brand-100 pt-2 text-lg font-extrabold">
        <span>الإجمالي</span>
        <span>{fmtMoney(order.total)}</span>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <button className="btn-outline" onClick={onReorder}>🔁 أعد الطلب</button>
        {cancel.ok ? (
          <button className="btn-ghost text-red-700" onClick={onCancel}>إلغاء الطلب</button>
        ) : (
          ["pending_approval", "new", "preparing", "out_for_delivery"].includes(order.status) && (
            <span className="self-center text-center text-xs text-stone-500">{cancel.reason}</span>
          )
        )}
      </div>
    </div>
  );
}

function Orders() {
  const { session } = useSession();
  const token = session!.token;
  const router = useRouter();
  const cart = useCart();
  const menu = useMenu();
  const orders = useOrders(token, 10000);
  const recurring = usePolling(
    () => api<{ recurring: RecurringView[] }>("/api/recurring", { token }).then((r) => r.recurring),
    30000,
    [token]
  );
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    const m = new URLSearchParams(window.location.search).get("msg");
    if (m) {
      setMsg(m);
      window.history.replaceState(null, "", window.location.pathname + window.location.hash);
    }
  }, []);

  function reorder(o: Order) {
    if (!menu.data) return;
    const { lines, skipped, changedPrice } = cartFromOrder(o, menu.data);
    cart.replace(lines);
    cart.setNotice(reorderNotice(skipped, changedPrice));
    router.push("/cart");
  }

  async function cancel(o: Order) {
    if (!confirm(`إلغاء الطلب #${o.number}؟`)) return;
    setErr(null);
    try {
      await api(`/api/orders/${o.id}/cancel`, { method: "POST", token });
      setMsg(`تم إلغاء الطلب #${o.number}`);
    } catch (e) {
      setErr((e as Error).message);
    }
    orders.reload();
  }

  return (
    <div className="space-y-6">
      {msg && <Alert kind="success">{msg}</Alert>}
      {err && <Alert kind="error">{err}</Alert>}

      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h1 className="text-2xl font-extrabold text-brand-900">طلباتي</h1>
          <a href="#recurring" className="text-sm font-bold text-brand-700 underline">الطلبات اليومية ↓</a>
        </div>
        {orders.loading && !orders.data ? (
          <Spinner />
        ) : !orders.data?.length ? (
          <div className="card text-center">
            <p className="mb-3 text-lg font-bold">لا توجد طلبات بعد</p>
            <Link href="/" className="btn-primary">اطلب الآن</Link>
          </div>
        ) : (
          orders.data.map((o) => <OrderCard key={o.id} order={o} onReorder={() => reorder(o)} onCancel={() => cancel(o)} />)
        )}
      </section>

      <section id="recurring" className="scroll-mt-24 space-y-3">
        <h2 className="text-2xl font-extrabold text-brand-900">🔁 الطلبات اليومية المتكررة</h2>
        {recurring.error && <Alert kind="error">{recurring.error}</Alert>}
        {recurring.data?.length ? (
          recurring.data.map((r) => (
            <RecurringCard
              key={`${r.id}-${r.updatedAt}`}
              rec={r}
              token={token}
              onChanged={(m) => {
                if (m) setMsg(m);
                recurring.reload();
                orders.reload();
              }}
            />
          ))
        ) : (
          <div className="card text-stone-600">
            لا يوجد طلب يومي. أضف أصنافاً للسلة واختر <b>«🔁 يومياً»</b> لتصلك قهوتك كل صباح تلقائياً.
          </div>
        )}
      </section>
    </div>
  );
}

export default function Page() {
  return (
    <AppShell>
      <Orders />
    </AppShell>
  );
}
