import type { CartLine } from "@/components/providers/CartProvider";
import type { Order, Product } from "../types";

/**
 * Rebuild a cart from a past order against the CURRENT menu. Removed or
 * out-of-stock items are skipped and reported; prices come from the live menu.
 * Free cups are not copied (they must be re-applied from the live balance).
 */
export function cartFromOrder(order: Pick<Order, "lines">, products: Product[]) {
  const lines: CartLine[] = [];
  const skipped: string[] = [];
  for (const l of order.lines) {
    const p = products.find((x) => x.id === l.productId);
    if (!p || p.isArchived) skipped.push(`${l.nameAr} (لم يعد في القائمة)`);
    else if (!p.isAvailable) skipped.push(`${p.nameAr} (نفد حالياً)`);
    else lines.push({ productId: p.id, qty: l.qty, freeQty: 0, sugar: l.sugar ?? "medium" });
  }
  const changedPrice = order.lines.some((l) => {
    const p = products.find((x) => x.id === l.productId);
    return p && p.price !== l.unitPrice;
  });
  return { lines, skipped, changedPrice };
}

export function reorderNotice(skipped: string[], changedPrice: boolean) {
  const parts: string[] = [];
  if (skipped.length) parts.push(`تم تخطي: ${skipped.join("، ")}`);
  if (changedPrice) parts.push("بعض الأسعار تغيرت منذ طلبك السابق");
  return parts.length ? parts.join(" — ") : null;
}
