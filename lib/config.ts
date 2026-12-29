export const SHOP_TZ = process.env.NEXT_PUBLIC_SHOP_TZ || "Asia/Amman";
export const CURRENCY = process.env.NEXT_PUBLIC_CURRENCY || "JOD";
export const PREP_CUTOFF_MIN = Number(process.env.NEXT_PUBLIC_PREP_CUTOFF_MIN || 30);
export const DEFAULT_LOYALTY_THRESHOLD = 10;
/** How late a recurring order may still be generated (e.g. no traffic at the scheduled time). */
export const RECURRING_GRACE_MIN = 360;
export const MAX_SCHEDULE_DAYS = 14;
