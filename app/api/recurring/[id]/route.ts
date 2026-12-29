import { PREP_CUTOFF_MIN } from "@/lib/config";
import { requireShop } from "@/lib/server/auth";
import { mutate } from "@/lib/server/db";
import { ApiError, cleanText, handle, readBody } from "@/lib/server/http";
import { dueMs, findOrderForDate, materializeRecurring, protectTodayAfterChange, recurringView } from "@/lib/server/recurring";
import { validateDays, validateRecurringLines, validateTime } from "@/lib/server/validate";
import { localDateStr, weekdayOfDateStr } from "@/lib/time";

type Ctx = { params: Promise<{ id: string }> };

/**
 * Edit a daily recurring order: pause/resume, skip today, change time/days/items.
 * Today's instance is locked once inside the prep cutoff; such changes apply from tomorrow.
 */
export async function PATCH(req: Request, { params }: Ctx) {
  const { id } = await params;
  return handle(async () => {
    const b = await readBody(req);
    return mutate((db) => {
      const shop = requireShop(req, db);
      materializeRecurring(db);
      const rec = db.recurring.find((r) => r.id === id && r.shopId === shop.id);
      if (!rec) throw new ApiError(404, "الطلب المتكرر غير موجود");

      const now = Date.now();
      const today = localDateStr(new Date(now));
      const todayLocked = now >= dueMs(rec, today) - PREP_CUTOFF_MIN * 60000;
      const todayOrder = findOrderForDate(db, rec.id, today);

      if (b.skipToday !== undefined) {
        if (todayOrder) throw new ApiError(409, "طلب اليوم أُرسل للتحضير بالفعل — يمكنك التواصل مع المقهى");
        if (!rec.days.includes(weekdayOfDateStr(today))) throw new ApiError(400, "اليوم ليس من أيام هذا الطلب");
        if (todayLocked) throw new ApiError(409, `لا يمكن التعديل قبل أقل من ${PREP_CUTOFF_MIN} دقيقة من الموعد`);
        rec.skipDates = rec.skipDates.filter((d) => d !== today);
        if (b.skipToday) rec.skipDates.push(today);
      }

      let scheduleChanged = false;
      if (b.timeOfDay !== undefined) {
        rec.timeOfDay = validateTime(b.timeOfDay);
        scheduleChanged = true;
      }
      if (b.days !== undefined) {
        rec.days = validateDays(b.days);
        scheduleChanged = true;
      }
      if (b.lines !== undefined) rec.lines = validateRecurringLines(db, b.lines);
      if (b.note !== undefined) rec.note = cleanText(b.note, 200);
      if (b.paused !== undefined) {
        if (rec.paused && !b.paused) scheduleChanged = true;
        rec.paused = !!b.paused;
      }

      const effectiveFrom = scheduleChanged || b.lines !== undefined ? protectTodayAfterChange(db, rec, now) : "today";
      rec.updatedAt = new Date().toISOString();
      if (effectiveFrom === "today" && !rec.paused) {
        materializeRecurring(db, now);
      }
      return { recurring: recurringView(db, rec, now), effectiveFrom };
    });
  });
}

export async function DELETE(req: Request, { params }: Ctx) {
  const { id } = await params;
  return handle(() =>
    mutate((db) => {
      const shop = requireShop(req, db);
      const rec = db.recurring.find((r) => r.id === id && r.shopId === shop.id);
      if (!rec) throw new ApiError(404, "الطلب المتكرر غير موجود");
      const todayAlreadySent = Boolean(findOrderForDate(db, rec.id, localDateStr()));
      db.recurring = db.recurring.filter((r) => r.id !== id);
      return { ok: true, todayAlreadySent };
    })
  );
}
