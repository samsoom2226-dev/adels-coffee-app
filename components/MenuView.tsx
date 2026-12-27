"use client";

import { useState } from "react";
import { fmtMoney, SUGAR_LABEL, SUGAR_SHORT } from "@/lib/labels";
import { SUGAR_LEVELS, type LoyaltyRecord, type Product, type SugarLevel } from "@/lib/types";
import { useCart } from "./providers/CartProvider";
import { ProgressBar } from "./ui";

export function LoyaltyLine({ product, record }: { product: Product; record?: LoyaltyRecord }) {
  const th = Math.max(1, product.loyaltyThreshold);
  const cups = Math.min(record?.cups ?? 0, th);
  const free = record?.freeAvailable ?? 0;
  return (
    <div className="mt-3 space-y-1.5">
      <div className="flex items-center justify-between text-sm font-bold">
        <span className="text-brand-800">
          ⭐ {cups}/{th} — {th - cups === 0 ? "كوبك المجاني جاهز!" : `باقي ${th - cups} لكوب مجاني`}
        </span>
        {free > 0 && <span className="rounded-full bg-emerald-600 px-2.5 py-0.5 text-white">🎁 {free} مجاني</span>}
      </div>
      <ProgressBar value={cups} max={th} label={`تقدم الولاء لـ ${product.nameAr}`} />
    </div>
  );
}

export function ProductCard({ product, record }: { product: Product; record?: LoyaltyRecord }) {
  const { lines, add, setQty } = useCart();
  const inCart = lines.filter((l) => l.productId === product.id);
  const [pickedSugar, setPickedSugar] = useState<SugarLevel>("medium");
  const [justAdded, setJustAdded] = useState(false);
  const off = !product.isAvailable;

  function handleAdd() {
    add(product.id, 1, pickedSugar);
    setJustAdded(true);
    setTimeout(() => setJustAdded(false), 700);
  }

  return (
    <div className={`card ${off ? "opacity-60" : ""}`}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="text-xl font-extrabold text-stone-900">{product.nameAr}</h3>
          {product.nameEn && (
            <p className="text-sm font-medium text-stone-500" dir="ltr">
              {product.nameEn}
            </p>
          )}
          <p className="mt-1 text-lg font-extrabold text-brand-700">{fmtMoney(product.price)}</p>
        </div>
        <div className="shrink-0">
          {off ? (
            <span className="inline-block rounded-xl bg-stone-200 px-3 py-2 font-bold text-stone-700">نفد حالياً</span>
          ) : (
            <button
              type="button"
              className={`px-5 ${justAdded ? "btn-accent" : "btn-primary"}`}
              onClick={handleAdd}
            >
              {justAdded ? "✓ أُضيف" : "+ أضف"}
            </button>
          )}
        </div>
      </div>

      {!off && (
        <div className="mt-3 space-y-2">
          <div className="text-xs font-bold text-stone-500">اختر مستوى السكر ثم اضغط «+ أضف»</div>
          <div className="grid grid-cols-4 gap-1.5">
            {SUGAR_LEVELS.map((lvl) => {
              const active = pickedSugar === lvl;
              return (
                <button
                  key={lvl}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setPickedSugar(lvl)}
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

          {inCart.length > 0 && (
            <div className="space-y-1.5 rounded-2xl bg-brand-50 p-2.5 ring-1 ring-brand-200">
              <div className="text-xs font-bold text-brand-800">في السلة الآن:</div>
              {inCart.map((l) => (
                <div key={`${l.productId}:${l.sugar}`} className="flex items-center justify-between gap-2">
                  <span className="text-sm font-extrabold text-brand-900">
                    {l.qty}× {SUGAR_LABEL[l.sugar]}
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      className="grid h-8 w-8 place-items-center rounded-lg bg-white text-lg font-bold text-brand-900 ring-1 ring-brand-200"
                      onClick={() => setQty(l.productId, l.qty + 1, l.sugar)}
                      aria-label="زيادة"
                    >
                      +
                    </button>
                    <button
                      type="button"
                      className="grid h-8 w-8 place-items-center rounded-lg bg-white text-lg font-bold text-brand-900 ring-1 ring-brand-200"
                      onClick={() => setQty(l.productId, l.qty - 1, l.sugar)}
                      aria-label="إنقاص"
                    >
                      −
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      <LoyaltyLine product={product} record={record} />
    </div>
  );
}

export function MenuView({ products, loyalty }: { products: Product[]; loyalty: LoyaltyRecord[] }) {
  const groups = new Map<string, Product[]>();
  for (const p of products) groups.set(p.category, [...(groups.get(p.category) ?? []), p]);
  if (!products.length) return <p className="py-10 text-center text-stone-500">القائمة فارغة حالياً</p>;

  return (
    <div className="space-y-6">
      {[...groups.entries()].map(([cat, items]) => (
        <section key={cat}>
          <h2 className="mb-3 text-lg font-extrabold text-brand-800">{cat}</h2>
          <div className="space-y-3">
            {items.map((p) => (
              <ProductCard key={p.id} product={p} record={loyalty.find((r) => r.productId === p.id)} />
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}
