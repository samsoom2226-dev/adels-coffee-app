"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import type { SugarLevel } from "@/lib/types";
import { useSession } from "./SessionProvider";

export interface CartLine {
  productId: string;
  qty: number;
  freeQty: number;
  sugar?: SugarLevel;
}

interface Ctx {
  lines: CartLine[];
  count: number;
  add: (productId: string, n?: number, sugar?: SugarLevel) => void;
  setQty: (productId: string, qty: number, sugar?: SugarLevel) => void;
  setFree: (productId: string, freeQty: number) => void;
  setSugar: (productId: string, sugar: SugarLevel) => void;
  remove: (productId: string) => void;
  clear: () => void;
  replace: (lines: CartLine[]) => void;
  notice: string | null;
  setNotice: (n: string | null) => void;
}

const CartCtx = createContext<Ctx | null>(null);
const KEY = "adels:cart";

/** Cart is persisted per shop; switching shops gives a fresh cart. */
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
      setLines(s && s.shopId === shopId && Array.isArray(s.lines) ? s.lines : []);
    } catch {
      setLines([]);
    }
    setLoaded(true);
  }, [ready, shopId]);

  useEffect(() => {
    if (loaded) localStorage.setItem(KEY, JSON.stringify({ shopId, lines }));
  }, [lines, loaded, shopId]);

  const setQty = useCallback((productId: string, qty: number, sugar?: SugarLevel) => {
    setLines((prev) => {
      const q = Math.max(0, Math.min(100, Math.floor(qty)));
      if (q === 0) return prev.filter((l) => l.productId !== productId);
      const exists = prev.some((l) => l.productId === productId);
      if (!exists) return [...prev, { productId, qty: q, freeQty: 0, sugar: sugar ?? "medium" }];
      return prev.map((l) =>
        l.productId === productId
          ? { ...l, qty: q, freeQty: Math.min(l.freeQty, q), ...(sugar ? { sugar } : {}) }
          : l
      );
    });
  }, []);

  const value = useMemo<Ctx>(
    () => ({
      lines,
      count: lines.reduce((s, l) => s + l.qty, 0),
      add: (id, n = 1, sugar) => setQty(id, (lines.find((l) => l.productId === id)?.qty ?? 0) + n, sugar),
      setQty,
      setFree: (id, f) =>
        setLines((prev) =>
          prev.map((l) => (l.productId === id ? { ...l, freeQty: Math.max(0, Math.min(l.qty, Math.floor(f))) } : l))
        ),
      setSugar: (id, sugar) =>
        setLines((prev) => prev.map((l) => (l.productId === id ? { ...l, sugar } : l))),
      remove: (id) => setLines((prev) => prev.filter((l) => l.productId !== id)),
      clear: () => setLines([]),
      replace: (ls) => setLines(ls),
      notice,
      setNotice,
    }),
    [lines, setQty, notice]
  );
  return <CartCtx.Provider value={value}>{children}</CartCtx.Provider>;
}

export function useCart() {
  const ctx = useContext(CartCtx);
  if (!ctx) throw new Error("useCart outside provider");
  return ctx;
}
