export type OrderType = "instant" | "scheduled" | "recurring";

export type OrderStatus =
  | "pending_approval"
  | "new"
  | "preparing"
  | "out_for_delivery"
  | "delivered"
  | "cancelled";

export const ORDER_STATUSES: OrderStatus[] = [
  "pending_approval",
  "new",
  "preparing",
  "out_for_delivery",
  "delivered",
  "cancelled",
];

export const ORDER_TYPES: OrderType[] = ["instant", "scheduled", "recurring"];

export type SugarLevel = "none" | "low" | "medium" | "high";
export const SUGAR_LEVELS: SugarLevel[] = ["none", "low", "medium", "high"];

export interface Product {
  id: string;
  nameAr: string;
  nameEn: string | null;
  price: number;
  category: string;
  loyaltyThreshold: number;
  isAvailable: boolean;
  /** Soft-deleted: hidden from the customer menu but kept so old orders stay readable. */
  isArchived: boolean;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
}

export interface Shop {
  id: string;
  phone: string;
  name: string;
  locationNote: string;
  lat: number | null;
  lng: number | null;
  pinHash: string | null;
  approved: boolean;
  createdAt: string;
  updatedAt: string;
}

export type PublicShop = Omit<Shop, "pinHash"> & { hasPin: boolean };

export interface Session {
  token: string;
  shopId: string;
  createdAt: string;
}

/** Order lines are snapshots so edits/removal of menu items never break history. */
export interface OrderLine {
  productId: string;
  nameAr: string;
  nameEn: string | null;
  unitPrice: number;
  qty: number;
  /** Cups paid for with earned loyalty rewards. */
  freeQty: number;
  loyaltyThreshold: number;
  sugar?: SugarLevel;
}

export interface Order {
  id: string;
  number: number;
  shopId: string;
  shopName: string;
  shopPhone: string;
  locationNote: string;
  lat: number | null;
  lng: number | null;
  type: OrderType;
  status: OrderStatus;
  /** UTC ISO timestamp for scheduled / recurring instances. */
  scheduledFor: string | null;
  recurringId: string | null;
  lines: OrderLine[];
  subtotal: number;
  discount: number;
  total: number;
  note: string | null;
  warnings: string[];
  /** Guard so loyalty cups are only ever counted once per order. */
  loyaltyAccrued: boolean;
  /** Customer cleared this finished order from their own history (owner still sees it). */
  hiddenByShop?: boolean;
  statusHistory: { status: OrderStatus; at: string }[];
  createdAt: string;
  updatedAt: string;
}

export interface RecurringLine {
  productId: string;
  qty: number;
  nameAr: string;
  sugar?: SugarLevel;
}

export interface RecurringOrder {
  id: string;
  shopId: string;
  lines: RecurringLine[];
  /** "HH:mm" wall-clock time in the shop timezone. */
  timeOfDay: string;
  /** 0 = Sunday … 6 = Saturday */
  days: number[];
  paused: boolean;
  /** Local dates (YYYY-MM-DD) to skip. */
  skipDates: string[];
  /** Last local date an actual order instance was created. */
  lastGeneratedDate: string | null;
  /** Local date intentionally deferred to tomorrow (created/edited after due time). */
  deferredDate?: string | null;
  /** Local date missed past the grace window without creating an order. */
  missedDate?: string | null;
  lastSkipReason: string | null;
  note: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface LoyaltyRecord {
  shopId: string;
  productId: string;
  /** Delivered paid cups counting toward the next free cup. */
  cups: number;
  freeAvailable: number;
  freeRedeemed: number;
  totalEarned: number;
}

export interface DB {
  products: Product[];
  shops: Shop[];
  sessions: Session[];
  orders: Order[];
  recurring: RecurringOrder[];
  loyalty: LoyaltyRecord[];
  counters: { order: number };
}

export interface RecurringView extends RecurringOrder {
  shopName: string;
  shopPhone: string;
  locationNote: string;
  next: { date: string; dueAt: string; locked: boolean } | null;
  today: {
    date: string;
    activeDay: boolean;
    skipped: boolean;
    generated: boolean;
    orderNumber: number | null;
    missed: boolean;
    deferred: boolean;
    locked: boolean;
  };
  lineInfo: {
    productId: string;
    qty: number;
    nameAr: string;
    available: boolean;
    removed: boolean;
    price: number | null;
    sugar?: SugarLevel;
  }[];
}
