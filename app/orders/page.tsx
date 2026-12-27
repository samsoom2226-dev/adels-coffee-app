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
import { addDaysToDateStr, formatDateTime, localDateStr } from "@/lib/time";
import type { Order, RecurringView } from "@/lib/types";

function OrderCard({
  order,
  onReorder,
  onCancel,
  onDelete,
}: {
  order: Order;
  onReorder: () => void;
  onCancel: () => void;
  onDelete: () => void;
}) {
  const cancel = customerCancelState(order);
  const finished = order.status === "delivered" || order.status === "cancelled";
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
        ) : finished ? (
          <button className="btn-ghost text-red-700" onClick={onDelete}>🗑 حذف</button>
        ) : (
          <span className="self-center text-center text-xs text-stone-500">{cancel.reason}</span>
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
  const [dateFilter, setDateFilter] = useState("");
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

  async function removeOrder(o: Order) {
    if (!confirm(`حذف الطلب #${o.number} من سجلك؟`)) return;
    setErr(null);
    try {
      await api(`/api/orders/${o.id}`, { method: "DELETE", token });
      setMsg(`تم حذف الطلب #${o.number} من السجل`);
    } catch (e) {
      setErr((e as Error).message);
    }
    orders.reload();
  }

  async function clearHistory() {
    if (!confirm("مسح جميع الطلبات المُسلَّمة والملغاة من سجلك؟ (الطلبات الجارية ونقاط الولاء لن تتأثر)")) return;
    setErr(null);
    try {
      const r = await api<{ deleted: number }>("/api/orders", { method: "DELETE", token });
      setMsg(r.deleted ? `تم مسح ${r.deleted} طلب من السجل 🗑` : "لا توجد طلبات منتهية للمسح");
    } catch (e) {
      setErr((e as Error).message);
    }
    orders.reload();
  }

  const allOrders = orders.data ?? [];
  const finishedCount = allOrders.filter((o) => o.status === "delivered" || o.status === "cancelled").length;
  const hasDelivered = allOrders.some((o) => o.status === "delivered");
  const today = localDateStr();
  const yesterday = addDaysToDateStr(today, -1);
  const visibleOrders = dateFilter
    ? allOrders.filter(
        (o) =>
          o.status === "delivered" &&
          localDateStr(new Date(o.updatedAt)) === dateFilter
      )
    : allOrders;
  const chip = (active: boolean) =>
    `chip ${active ? "border-brand-800 bg-brand-800 text-white" : "border-brand-200 bg-white text-brand-900"}`;

  return (
    <div className="space-y-6">
      {msg && <Alert kind="success">{msg}</Alert>}
      {err && <Alert kind="error">{err}</Alert>}

      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h1 className="text-2xl font-extrabold text-brand-900">طلباتي</h1>
          <div className="flex items-center gap-3">
            {finishedCount > 0 && (
              <button type="button" className="text-sm font-bold text-red-700 underline" onClick={clearHistory}>
                🗑 مسح السجل ({finishedCount})
              </button>
            )}
            <a href="#recurring" className="text-sm font-bold text-brand-700 underline">الطلبات اليومية ↓</a>
          </div>
        </div>

        {hasDelivered && (
          <div className="flex flex-wrap items-center gap-2">
            <button className={chip(dateFilter === "")} onClick={() => setDateFilter("")}>الكل</button>
            <button className={chip(dateFilter === today)} onClick={() => setDateFilter(today)}>المُسلَّم اليوم</button>
            <button className={chip(dateFilter === yesterday)} onClick={() => setDateFilter(yesterday)}>المُسلَّم أمس</button>
            <input
              type="date"
              aria-label="تصفية الطلبات المسلمة حسب التاريخ"
              className="min-h-10 rounded-full border-2 border-brand-200 bg-white px-3 text-sm font-bold text-brand-900 focus:border-brand-700 focus:outline-none"
              value={dateFilter}
              max={today}
              onChange={(e) => setDateFilter(e.target.value)}
            />
          </div>
        )}

        {orders.loading && !orders.data ? (
          <Spinner />
        ) : !visibleOrders.length ? (
          <div className="card text-center">
            <p className="mb-3 text-lg font-bold">{dateFilter ? "لا توجد طلبات مُسلَّمة في هذا التاريخ" : "لا توجد طلبات بعد"}</p>
            {dateFilter ? (
              <button className="btn-outline" onClick={() => setDateFilter("")}>عرض كل الطلبات</button>
            ) : (
              <Link href="/" className="btn-primary">اطلب الآن</Link>
            )}
          </div>
        ) : (
          visibleOrders.map((o) => (
            <OrderCard key={o.id} order={o} onReorder={() => reorder(o)} onCancel={() => cancel(o)} onDelete={() => removeOrder(o)} />
          ))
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
