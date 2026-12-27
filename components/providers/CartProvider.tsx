"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import type { SugarLevel } from "@/lib/types";
import { useSession } from "./SessionProvider";

export interface CartLine {
  productId: string;
  qty: number;
  freeQty: number;
  sugar: SugarLevel;
}

const normSugar = (s?: SugarLevel): SugarLevel => s ?? "medium";
const same = (l: CartLine, productId: string, sugar: SugarLevel) =>
  l.productId === productId && normSugar(l.sugar) === sugar;

interface Ctx {
  lines: CartLine[];
  count: number;
  add: (productId: string, n?: number, sugar?: SugarLevel) => void;
  setQty: (productId: string, qty: number, sugar?: SugarLevel) => void;
  setFree: (productId: string, freeQty: number, sugar?: SugarLevel) => void;
  setSugar: (productId: string, fromSugar: SugarLevel, toSugar: SugarLevel) => void;
  remove: (productId: string, sugar?: SugarLevel) => void;
  clear: () => void;
  replace: (lines: CartLine[]) => void;
  notice: string | null;
  setNotice: (n: string | null) => void;
}

const CartCtx = createContext<Ctx | null>(null);
const KEY = "adels:cart";

/** Cart is persisted per shop; switching shops gives a fresh cart. Lines are keyed by (productId, sugar). */
export function CartProvider({ children }: { children: React.ReactNode }) {
  const { session, ready } = useSession();
  const shopId = session?.shop.id ?? null;
  const [lines, setLines] = useState<CartLine[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    if (!ready) return;
    try {
      const s = JSON.parse(localStorage.getItem(KEY) || "null");
      const raw: CartLine[] = s && s.shopId === shopId && Array.isArray(s.lines) ? s.lines : [];
      setLines(raw.map((l) => ({ ...l, sugar: normSugar(l.sugar) })));
    } catch {
      setLines([]);
    }
    setLoaded(true);
  }, [ready, shopId]);

  useEffect(() => {
    if (loaded) localStorage.setItem(KEY, JSON.stringify({ shopId, lines }));
  }, [lines, loaded, shopId]);

  const setQty = useCallback((productId: string, qty: number, sugar?: SugarLevel) => {
    const sg = normSugar(sugar);
    setLines((prev) => {
      const q = Math.max(0, Math.min(100, Math.floor(qty)));
      if (q === 0) return prev.filter((l) => !same(l, productId, sg));
      const exists = prev.some((l) => same(l, productId, sg));
      if (!exists) return [...prev, { productId, qty: q, freeQty: 0, sugar: sg }];
      return prev.map((l) => (same(l, productId, sg) ? { ...l, qty: q, freeQty: Math.min(l.freeQty, q) } : l));
    });
  }, []);

  const add = useCallback((productId: string, n = 1, sugar?: SugarLevel) => {
    const sg = normSugar(sugar);
    setLines((prev) => {
      const existing = prev.find((l) => same(l, productId, sg));
      const nextQty = Math.min(100, (existing?.qty ?? 0) + n);
      if (existing) return prev.map((l) => (same(l, productId, sg) ? { ...l, qty: nextQty } : l));
      return [...prev, { productId, qty: nextQty, freeQty: 0, sugar: sg }];
    });
  }, []);

  const setSugar = useCallback((productId: string, fromSugar: SugarLevel, toSugar: SugarLevel) => {
    if (fromSugar === toSugar) return;
    setLines((prev) => {
      const src = prev.find((l) => same(l, productId, fromSugar));
      if (!src) return prev;
      const dst = prev.find((l) => same(l, productId, toSugar));
      if (dst) {
        return prev
          .filter((l) => !same(l, productId, fromSugar))
          .map((l) =>
            same(l, productId, toSugar)
              ? { ...l, qty: Math.min(100, l.qty + src.qty), freeQty: l.freeQty + src.freeQty }
              : l
          );
      }
      return prev.map((l) => (same(l, productId, fromSugar) ? { ...l, sugar: toSugar } : l));
    });
  }, []);

  const value = useMemo<Ctx>(
    () => ({
      lines,
      count: lines.reduce((s, l) => s + l.qty, 0),
      add,
      setQty,
      setFree: (id, f, sugar) => {
        const sg = normSugar(sugar);
        setLines((prev) =>
          prev.map((l) => (same(l, id, sg) ? { ...l, freeQty: Math.max(0, Math.min(l.qty, Math.floor(f))) } : l))
        );
      },
      setSugar,
      remove: (id, sugar) => {
        const sg = normSugar(sugar);
        setLines((prev) => prev.filter((l) => !same(l, id, sg)));
      },
      clear: () => setLines([]),
      replace: (ls) => setLines(ls.map((l) => ({ ...l, sugar: normSugar(l.sugar) }))),
      notice,
      setNotice,
    }),
    [lines, add, setQty, setSugar, notice]
  );
  return <CartCtx.Provider value={value}>{children}</CartCtx.Provider>;
}

export function useCart() {
  const ctx = useContext(CartCtx);
  if (!ctx) throw new Error("useCart outside provider");
  return ctx;
}
