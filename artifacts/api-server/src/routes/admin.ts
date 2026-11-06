import { Router, type IRouter, type Request, type Response, type NextFunction } from "express";
import { randomBytes } from "node:crypto";
import {
  db,
  bookingsTable,
  blockedDatesTable,
  servicesTable,
  serviceDayRulesTable,
  serviceDaySlotsTable,
} from "@workspace/db";
import { and, asc, eq, gte, inArray, lte, ne, sql } from "drizzle-orm";
import {
  buildScheduledAt,
  parseDateString,
  shopLocalDateString,
  shopLocalTimeString,
  todayInShopLocal,
} from "../lib/availability";
import pickupRouter, { cancelScheduledReviews } from "./admin-pickup";
import { OCCUPYING_STATUS_LIST } from "../lib/occupying-statuses";
import { type BookingEmailData, formatDateLong } from "../lib/email";
import {
  syncBookingCalendar,
  createBlockedDateEvent,
  updateBlockedDateEvent,
  deleteBlockedDateEvent,
  listVisualCalendarEvents,
} from "../lib/calendar";
import { notifyBookingCancelled, notifyBookingRescheduled } from "../lib/notify";
import { sendSms, smsBlockedDateConfirm } from "../lib/sms";
import {
  deleteClientHoldRow,
  ensureClientHoldBookings,
  isClientHold,
  parseHoldIdFromEmail,
  purgeHoldBookings,
  startHoldBooking,
  syncHoldBookingFromRow,
} from "../lib/hold-bookings";
import {
  deletePhotosForBooking,
  getBookingPhoto,
  listAllBookingPhotoMeta,
  listBookingPhotoMeta,
} from "../lib/booking-photos";

const router: IRouter = Router();

function requireAdmin(req: Request, res: Response, next: NextFunction) {
  const expected = process.env["ADMIN_TOKEN"];
  if (!expected) {
    res.status(500).json({
      message: "Server is missing ADMIN_TOKEN. Set it in environment variables.",
    });
    return;
  }
  const provided = req.header("x-admin-token");
  if (provided !== expected) {
    res.status(401).json({ message: "Unauthorized" });
    return;
  }
  next();
}

function bookingToEmailData(
  b: typeof bookingsTable.$inferSelect,
): BookingEmailData {
  return {
    id: b.id,
    manageToken: b.manageToken,
    customerName: b.customerName,
    email: b.email,
    phone: b.phone,
    vehicle: b.vehicle,
    notes: b.notes ?? "",
    serviceName: b.serviceName,
    serviceDurationMinutes: b.serviceDurationMinutes,
    date: shopLocalDateString(b.scheduledAt),
    time: shopLocalTimeString(b.scheduledAt),
    smsConsent: b.smsConsent,
  };
}

router.get("/admin/bookings", requireAdmin, async (_req, res) => {
  try {
    await ensureClientHoldBookings();
  } catch (err) {
    console.error("[admin] ensureClientHoldBookings failed:", err);
  }
  const rows = await db
    .select()
    .from(bookingsTable)
    .orderBy(asc(bookingsTable.scheduledAt));
  res.json(rows);
});

router.get("/admin/booking-photos", requireAdmin, async (_req, res) => {
  const rows = await listAllBookingPhotoMeta();
  res.json({ photos: rows });
});

router.get("/admin/bookings/:id/photos", requireAdmin, async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isFinite(id)) {
    res.status(400).json({ message: "Invalid id" });
    return;
  }
  const photos = await listBookingPhotoMeta(id);
  res.json({ photos });
});

router.get("/admin/bookings/:id/photos/:photoId", requireAdmin, async (req, res) => {
  const bookingId = Number(req.params.id);
  const photoId = Number(req.params.photoId);
  if (!Number.isFinite(bookingId) || !Number.isFinite(photoId)) {
    res.status(400).json({ message: "Invalid id" });
    return;
  }
  const photo = await getBookingPhoto(bookingId, photoId);
  if (!photo) {
    res.status(404).json({ message: "Photo not found" });
    return;
  }
  res.setHeader("Content-Type", photo.mime);
  res.setHeader("Cache-Control", "private, max-age=300");
  res.send(photo.data);
});

router.get("/admin/calendar-events", requireAdmin, async (req, res) => {
  const start = typeof req.query.start === "string" ? req.query.start : "";
  const end = typeof req.query.end === "string" ? req.query.end : "";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(start) || !/^\d{4}-\d{2}-\d{2}$/.test(end)) {
    res.status(400).json({ message: "start and end must be YYYY-MM-DD" });
    return;
  }
  try {
    const events = await listVisualCalendarEvents(start, end);
    res.json({ events });
  } catch (err) {
    console.error("[admin] calendar-events failed:", err);
    res.json({ events: [] });
  }
});

router.delete("/admin/bookings/:id", requireAdmin, async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isFinite(id)) {
    res.status(400).json({ message: "Invalid id" });
    return;
  }

  // Atomic confirmed→cancelled transition. RETURNING gives us the row the
  // customer email should describe (its scheduled_at could have just changed
  // via /booking/manage/:id/reschedule, so we can't trust a pre-read). If 0
  // rows are returned, either the id doesn't exist or the row was already
  // cancelled — in both cases we don't email.
  const cancelledRows = await db
    .update(bookingsTable)
    .set({ status: "cancelled" })
    .where(
      and(
        eq(bookingsTable.id, id),
        inArray(bookingsTable.status, OCCUPYING_STATUS_LIST),
      ),
    )
    .returning();

  res.status(204).send();

  const cancelled = cancelledRows[0];
  if (cancelled) {
    void cancelScheduledReviews(cancelled.id, "Appointment cancelled").catch((err) =>
      console.error("[admin] cancel review requests failed:", err),
    );
    void deletePhotosForBooking(cancelled.id).catch((err) =>
      console.error("[admin] photo delete on cancel failed:", err),
    );
    notifyBookingCancelled(bookingToEmailData(cancelled), "admin");
    void syncBookingCalendar(cancelled.id);
  }
});

/**
 * Permanently remove a customer by deleting all bookings for their email.
 * Linked client holds (blocked dates) are removed first so list-bookings
 * cannot recreate hold-* appointments via ensureClientHoldBookings.
 * No customer SMS/email is sent. Calendar events and photos are cleaned up.
 */
router.delete("/admin/customers", requireAdmin, async (req, res) => {
  const raw = typeof req.query.email === "string" ? req.query.email : "";
  const email = raw.trim().toLowerCase();
  if (!email || !email.includes("@")) {
    res.status(400).json({ message: "Valid email is required" });
    return;
  }

  const rows = await db
    .select()
    .from(bookingsTable)
    .where(sql`lower(trim(${bookingsTable.email})) = ${email}`);

  if (rows.length === 0) {
    res.status(404).json({ message: "No bookings found for that customer." });
    return;
  }

  const holdIds = new Set<number>();
  const fromEmail = parseHoldIdFromEmail(email);
  if (fromEmail != null) holdIds.add(fromEmail);

  const phoneDigits = new Set(
    rows
      .map((row) => row.phone.replace(/\D/g, ""))
      .filter((digits) => digits.length >= 7),
  );

  if (phoneDigits.size > 0 || holdIds.size > 0) {
    const holds = await db.select().from(blockedDatesTable);
    for (const hold of holds) {
      if (holdIds.has(hold.id)) continue;
      if (!isClientHold(hold)) continue;
      const holdPhone = (hold.phone ?? "").replace(/\D/g, "");
      if (holdPhone.length >= 7 && phoneDigits.has(holdPhone)) {
        holdIds.add(hold.id);
      }
    }
  }

  for (const holdId of holdIds) {
    try {
      const removed = await deleteClientHoldRow(holdId);
      if (removed?.googleEventId) {
        void deleteBlockedDateEvent(removed.googleEventId);
      }
    } catch (err) {
      console.error("[admin] hold delete on customer delete failed:", holdId, err);
    }
  }

  // Include any leftover hold-* booking rows for those hold ids (same client).
  const bookingIds = new Set(rows.map((row) => row.id));
  for (const holdId of holdIds) {
    const holdEmail = `hold-${holdId}@apexdetailing.net`;
    const extras = await db
      .select()
      .from(bookingsTable)
      .where(sql`lower(trim(${bookingsTable.email})) = ${holdEmail}`);
    for (const extra of extras) bookingIds.add(extra.id);
  }

  const toRemove = await db
    .select()
    .from(bookingsTable)
    .where(inArray(bookingsTable.id, [...bookingIds]));

  for (const row of toRemove) {
    if (row.status !== "cancelled") {
      await db
        .update(bookingsTable)
        .set({ status: "cancelled" })
        .where(eq(bookingsTable.id, row.id));
    }
    try {
      await cancelScheduledReviews(row.id, "Customer deleted by admin");
    } catch (err) {
      console.error("[admin] review cancel on customer delete failed:", err);
    }
    try {
      await syncBookingCalendar(row.id);
    } catch (err) {
      console.error("[admin] calendar clear on customer delete failed:", err);
    }
    try {
      await deletePhotosForBooking(row.id);
    } catch (err) {
      console.error("[admin] photo delete on customer delete failed:", err);
    }
  }

  const deleted = await db
    .delete(bookingsTable)
    .where(inArray(bookingsTable.id, [...bookingIds]))
    .returning({ id: bookingsTable.id });

  res.json({ deleted: deleted.length, holdsRemoved: holdIds.size });
});

// Walk the cause chain looking for a Postgres error code (e.g. 23505).
function pgErrorCode(err: unknown): string | undefined {
  let cur: unknown = err;
  for (let i = 0; i < 5 && cur; i++) {
    if (typeof cur === "object" && cur !== null && "code" in cur) {
      const code = (cur as { code?: unknown }).code;
      if (typeof code === "string") return code;
    }
    cur =
      typeof cur === "object" && cur !== null && "cause" in cur
        ? (cur as { cause?: unknown }).cause
        : undefined;
  }
  return undefined;
}

router.patch("/admin/bookings/:id", requireAdmin, async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isFinite(id) || id <= 0) {
    res.status(400).json({ message: "Invalid id" });
    return;
  }

  const body = (req.body ?? {}) as {
    customerName?: unknown;
    email?: unknown;
    phone?: unknown;
    vehicle?: unknown;
    notes?: unknown;
  };

  const update: Partial<typeof bookingsTable.$inferInsert> = {};

  if (body.customerName !== undefined) {
    if (typeof body.customerName !== "string" || body.customerName.trim().length === 0) {
      res.status(400).json({ message: "customerName must be a non-empty string" });
      return;
    }
    update.customerName = body.customerName.trim();
  }
  if (body.email !== undefined) {
    if (typeof body.email !== "string" || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(body.email)) {
      res.status(400).json({ message: "email must be a valid email address" });
      return;
    }
    update.email = body.email.trim();
  }
  if (body.phone !== undefined) {
    if (typeof body.phone !== "string" || body.phone.trim().length < 7) {
      res.status(400).json({ message: "phone must be at least 7 characters" });
      return;
    }
    update.phone = body.phone.trim();
  }
  if (body.vehicle !== undefined) {
    if (typeof body.vehicle !== "string" || body.vehicle.trim().length === 0) {
      res.status(400).json({ message: "vehicle must be a non-empty string" });
      return;
    }
    update.vehicle = body.vehicle.trim();
  }
  if (body.notes !== undefined) {
    if (typeof body.notes !== "string") {
      res.status(400).json({ message: "notes must be a string" });
      return;
    }
    update.notes = body.notes;
  }

  if (Object.keys(update).length === 0) {
    res.status(400).json({ message: "No fields to update" });
    return;
  }

  const [existing] = await db
    .select()
    .from(bookingsTable)
    .where(eq(bookingsTable.id, id));
  if (!existing) {
    res.status(404).json({ message: "Booking not found" });
    return;
  }
  // Mirror the UI rule (Edit only shown for upcoming bookings) on the API
  // surface so a stale tab / direct curl can't revive a cancelled or past
  // booking by editing it.
  if (existing.status !== "confirmed") {
    res.status(400).json({ message: "Cannot edit a cancelled booking." });
    return;
  }
  if (existing.scheduledAt < new Date()) {
    res.status(400).json({ message: "Cannot edit a past booking." });
    return;
  }

  // Compare-and-swap on the snapshot we just read. If the row was changed
  // (cancelled, rescheduled, or another admin edit) between read and write,
  // we lose the race and surface a 409 so the admin can refresh and retry.
  const updatedRows = await db
    .update(bookingsTable)
    .set(update)
    .where(
      and(
        eq(bookingsTable.id, id),
        eq(bookingsTable.status, "confirmed"),
        eq(bookingsTable.scheduledAt, existing.scheduledAt),
      ),
    )
    .returning();

  if (updatedRows.length === 0) {
    res.status(409).json({
      message:
        "This booking was just changed in another window. Refresh and try again.",
    });
    return;
  }

  const updated = updatedRows[0]!;
  res.json(updated);

  // Re-sync the Google Calendar event so it reflects the new customer info.
  void syncBookingCalendar(updated.id);
});

router.post("/admin/bookings/:id/reschedule", requireAdmin, async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isFinite(id) || id <= 0) {
    res.status(400).json({ message: "Invalid id" });
    return;
  }

  const body = (req.body ?? {}) as { date?: unknown; time?: unknown };
  if (typeof body.date !== "string" || typeof body.time !== "string") {
    res.status(400).json({ message: "date and time are required" });
    return;
  }
  const newDate = body.date;
  // Accept HH:MM or HH:MM:SS from native / admin time pickers.
  const newTimeRaw = body.time.trim();
  const timeMatch = newTimeRaw.match(/^(\d{1,2}):(\d{2})(?::\d{2})?$/);
  if (!timeMatch) {
    res.status(400).json({ message: "Invalid time format. Use HH:MM." });
    return;
  }
  const hour = Number(timeMatch[1]);
  const minute = Number(timeMatch[2]);
  if (hour > 23 || minute > 59) {
    res.status(400).json({ message: "Invalid time format. Use HH:MM." });
    return;
  }
  const newTime = `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;

  const [booking] = await db
    .select()
    .from(bookingsTable)
    .where(eq(bookingsTable.id, id));
  if (!booking) {
    res.status(404).json({ message: "Booking not found" });
    return;
  }

  if (booking.status === "cancelled" || booking.status === "completed") {
    res.status(400).json({
      message: "This booking cannot be rescheduled in its current status.",
    });
    return;
  }
  if (!parseDateString(newDate)) {
    res.status(400).json({ message: "Invalid date format. Use YYYY-MM-DD." });
    return;
  }
  if (newDate < todayInShopLocal()) {
    res.status(400).json({ message: "Cannot reschedule to a date in the past" });
    return;
  }

  // Admin override: no Sunday / blocked-date / service-rule / lead-time /
  // whole-day-lock checks. Those limits apply only to public booking and
  // customer self-manage. Exact-slot uniqueness is still enforced by the DB.

  const newScheduledAt = buildScheduledAt(newDate, newTime);
  if (!newScheduledAt) {
    res.status(400).json({ message: "Invalid date or time" });
    return;
  }

  const oldDate = shopLocalDateString(booking.scheduledAt);
  const oldTime = shopLocalTimeString(booking.scheduledAt);
  const isSameSlot =
    newScheduledAt.getTime() === booking.scheduledAt.getTime();

  try {
    const updatedRows = await db
      .update(bookingsTable)
      .set(
        isSameSlot
          ? { scheduledAt: newScheduledAt }
          : { scheduledAt: newScheduledAt, reminderSentAt: null },
      )
      .where(
        and(
          eq(bookingsTable.id, booking.id),
          eq(bookingsTable.status, booking.status),
          eq(bookingsTable.scheduledAt, booking.scheduledAt),
        ),
      )
      .returning();

    if (updatedRows.length === 0) {
      res.status(409).json({
        message:
          "This booking was just changed in another window. Refresh and try again.",
      });
      return;
    }

    const updated = updatedRows[0]!;
    res.json(updated);

    if (!isSameSlot) {
      notifyBookingRescheduled({
        oldDate,
        oldTime,
        booking: bookingToEmailData(updated),
      });
      void syncBookingCalendar(updated.id);
    }
    return;
  } catch (err) {
    if (pgErrorCode(err) === "23505") {
      res.status(409).json({
        message: "Sorry — that exact time already has another booking. Pick a different time.",
      });
      return;
    }
    throw err;
  }
});

function phoneDigits(value: string | null | undefined): string {
  return (value ?? "").replace(/\D/g, "");
}

router.get("/admin/blocked-dates", requireAdmin, async (_req, res) => {
  const rows = await db
    .select()
    .from(blockedDatesTable)
    .orderBy(asc(blockedDatesTable.date));
  res.json(rows);
});

/** Inclusive YYYY-MM-DD list from start→end (UTC calendar days). Max 31 days. */
function enumerateBlockedDates(start: string, end: string): string[] | null {
  const startD = parseDateString(start);
  const endD = parseDateString(end);
  if (!startD || !endD || end < start) return null;
  const out: string[] = [];
  const cursor = new Date(startD.getTime());
  const last = endD.getTime();
  while (cursor.getTime() <= last) {
    const y = cursor.getUTCFullYear();
    const m = String(cursor.getUTCMonth() + 1).padStart(2, "0");
    const d = String(cursor.getUTCDate()).padStart(2, "0");
    out.push(`${y}-${m}-${d}`);
    if (out.length > 31) return null;
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return out;
}

router.post("/admin/blocked-dates", requireAdmin, async (req, res) => {
  const { date, endDate, reason, name, surname, phone, vehicle } = (req.body ??
    {}) as {
    date?: unknown;
    endDate?: unknown;
    reason?: unknown;
    name?: unknown;
    surname?: unknown;
    phone?: unknown;
    vehicle?: unknown;
  };
  if (typeof date !== "string" || !parseDateString(date)) {
    res.status(400).json({ message: "Invalid date. Use YYYY-MM-DD." });
    return;
  }
  if (date < todayInShopLocal()) {
    res.status(400).json({ message: "Cannot block a date in the past." });
    return;
  }

  const end =
    typeof endDate === "string" && endDate.trim() ? endDate.trim() : date;
  if (!parseDateString(end)) {
    res.status(400).json({ message: "Invalid end date. Use YYYY-MM-DD." });
    return;
  }
  if (end < date) {
    res.status(400).json({ message: "End date must be on or after the start date." });
    return;
  }

  const dates = enumerateBlockedDates(date, end);
  if (!dates) {
    res.status(400).json({
      message: "Date range is invalid or longer than 31 days.",
    });
    return;
  }

  const reasonStr =
    typeof reason === "string" ? reason.trim().slice(0, 200) : "";
  const nameStr =
    typeof name === "string" ? name.trim().slice(0, 100) : "";
  const surnameStr =
    typeof surname === "string" ? surname.trim().slice(0, 100) : "";
  const phoneStr =
    typeof phone === "string" ? phone.trim().slice(0, 40) : "";
  const vehicleStr =
    typeof vehicle === "string" ? vehicle.trim().slice(0, 120) : "";

  const isRange = dates.length > 1;
  const hasContact = Boolean(nameStr || surnameStr || phoneStr || vehicleStr);
  // Multi-day blocks are for shop-closed vacations — holds stay single-day.
  if (isRange && hasContact) {
    res.status(400).json({
      message:
        "Contact holds are single-day only. Clear the contact fields or block one day.",
    });
    return;
  }

  try {
    const createdRows: (typeof blockedDatesTable.$inferSelect)[] = [];
    const skipped: string[] = [];

    for (const day of dates) {
      try {
        const [created] = await db
          .insert(blockedDatesTable)
          .values({
            date: day,
            reason: reasonStr,
            name: nameStr || null,
            surname: surnameStr || null,
            phone: phoneStr || null,
            vehicle: vehicleStr || null,
          })
          .returning();
        createdRows.push(created);

        void createBlockedDateEvent(day, reasonStr, {
          name: nameStr || null,
          surname: surnameStr || null,
          phone: phoneStr || null,
          vehicle: vehicleStr || null,
        }).then(async (eventId) => {
          if (eventId) {
            await db
              .update(blockedDatesTable)
              .set({ googleEventId: eventId })
              .where(eq(blockedDatesTable.id, created.id));
          }
        });

        void syncHoldBookingFromRow(created).catch((err) =>
          console.error("[admin] hold booking create failed:", err),
        );
      } catch (err) {
        const pgCode = pgErrorCode(err);
        if (pgCode === "23505") {
          skipped.push(day);
          continue;
        }
        throw err;
      }
    }

    if (createdRows.length === 0) {
      res.status(409).json({
        message:
          dates.length === 1
            ? "That date is already blocked."
            : "All dates in that range are already blocked.",
        skipped,
      });
      return;
    }

    // Single-day hold with phone: one confirmation SMS (unchanged).
    if (!isRange && phoneStr) {
      const customerName = [nameStr, surnameStr].filter(Boolean).join(" ").trim();
      void sendSms({
        to: phoneStr,
        body: smsBlockedDateConfirm({
          customerName,
          dateLong: formatDateLong(date),
          reason: reasonStr || undefined,
        }),
        context: `blocked-date-confirm ${date}`,
      });
    }

    // Keep single-day clients happy (api-client expects one BlockedDate).
    if (!isRange) {
      res.status(201).json(createdRows[0]);
      return;
    }

    res.status(201).json({
      created: createdRows,
      skipped,
      count: createdRows.length,
      startDate: date,
      endDate: end,
    });
  } catch (err) {
    const pgCode = pgErrorCode(err);
    // Postgres undefined_column — schema push hasn't run yet.
    if (pgCode === "42703") {
      console.error("[admin] blocked-dates insert missing column:", err);
      res.status(500).json({
        message:
          "Database is missing contact columns. Redeploy the API (or run: pnpm --filter @workspace/db push).",
      });
      return;
    }
    console.error("[admin] blocked-dates insert failed:", err);
    res.status(500).json({ message: "Could not block that date." });
  }
});

router.patch("/admin/blocked-dates/:date", requireAdmin, async (req, res) => {
  const raw = req.params.date;
  const originalDate = typeof raw === "string" ? raw : "";
  if (!originalDate || !parseDateString(originalDate)) {
    res.status(400).json({ message: "Invalid date. Use YYYY-MM-DD." });
    return;
  }
  const [existing] = await db
    .select()
    .from(blockedDatesTable)
    .where(eq(blockedDatesTable.date, originalDate));
  if (!existing) {
    res.status(404).json({ message: "That blocked date was not found." });
    return;
  }

  const body = (req.body ?? {}) as {
    date?: unknown;
    reason?: unknown;
    name?: unknown;
    surname?: unknown;
    phone?: unknown;
    vehicle?: unknown;
  };

  let nextDate = existing.date;
  if (body.date !== undefined) {
    if (typeof body.date !== "string" || !parseDateString(body.date)) {
      res.status(400).json({ message: "Invalid date. Use YYYY-MM-DD." });
      return;
    }
    nextDate = body.date;
  }
  if (nextDate !== existing.date && nextDate < todayInShopLocal()) {
    res.status(400).json({ message: "Cannot move a block to a date in the past." });
    return;
  }

  const nextReason =
    typeof body.reason === "string"
      ? body.reason.trim().slice(0, 200)
      : existing.reason;
  const nextName =
    body.name !== undefined
      ? typeof body.name === "string"
        ? body.name.trim().slice(0, 100) || null
        : existing.name
      : existing.name;
  const nextSurname =
    body.surname !== undefined
      ? typeof body.surname === "string"
        ? body.surname.trim().slice(0, 100) || null
        : existing.surname
      : existing.surname;
  const nextPhone =
    body.phone !== undefined
      ? typeof body.phone === "string"
        ? body.phone.trim().slice(0, 40) || null
        : existing.phone
      : existing.phone;
  const nextVehicle =
    body.vehicle !== undefined
      ? typeof body.vehicle === "string"
        ? body.vehicle.trim().slice(0, 120) || null
        : existing.vehicle
      : existing.vehicle;

  if (nextDate !== existing.date) {
    const [conflict] = await db
      .select({ id: blockedDatesTable.id })
      .from(blockedDatesTable)
      .where(eq(blockedDatesTable.date, nextDate));
    if (conflict) {
      res.status(409).json({ message: "That date is already blocked." });
      return;
    }
  }

  try {
    const [updated] = await db
      .update(blockedDatesTable)
      .set({
        date: nextDate,
        reason: nextReason,
        name: nextName,
        surname: nextSurname,
        phone: nextPhone,
        vehicle: nextVehicle,
      })
      .where(eq(blockedDatesTable.id, existing.id))
      .returning();

    const contact = {
      name: nextName,
      surname: nextSurname,
      phone: nextPhone,
      vehicle: nextVehicle,
    };
    void (async () => {
      try {
        if (existing.googleEventId) {
          const result = await updateBlockedDateEvent(
            existing.googleEventId,
            nextDate,
            nextReason,
            contact,
          );
          if (result === "gone") {
            const eventId = await createBlockedDateEvent(
              nextDate,
              nextReason,
              contact,
            );
            if (eventId) {
              await db
                .update(blockedDatesTable)
                .set({ googleEventId: eventId })
                .where(eq(blockedDatesTable.id, existing.id));
            }
          }
        } else {
          const eventId = await createBlockedDateEvent(
            nextDate,
            nextReason,
            contact,
          );
          if (eventId) {
            await db
              .update(blockedDatesTable)
              .set({ googleEventId: eventId })
              .where(eq(blockedDatesTable.id, existing.id));
          }
        }
      } catch (err) {
        console.error("[admin] blocked-dates calendar update failed:", err);
      }
    })();

    // SMS only when a phone is present and the number or date actually changed.
    const nextDigits = phoneDigits(nextPhone);
    const prevDigits = phoneDigits(existing.phone);
    if (
      nextPhone &&
      nextDigits &&
      (nextDigits !== prevDigits || nextDate !== existing.date)
    ) {
      const customerName = [nextName, nextSurname].filter(Boolean).join(" ").trim();
      void sendSms({
        to: nextPhone,
        body: smsBlockedDateConfirm({
          customerName,
          dateLong: formatDateLong(nextDate),
          reason: nextReason || undefined,
        }),
        context: `blocked-date-update ${nextDate}`,
      });
    }

    void syncHoldBookingFromRow(updated).catch((err) =>
      console.error("[admin] hold booking update failed:", err),
    );

    res.json(updated);
  } catch (err) {
    const pgCode = pgErrorCode(err);
    if (pgCode === "23505") {
      res.status(409).json({ message: "That date is already blocked." });
      return;
    }
    console.error("[admin] blocked-dates update failed:", err);
    res.status(500).json({ message: "Could not update that blocked date." });
  }
});

router.post("/admin/blocked-dates/:id/start", requireAdmin, async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isFinite(id)) {
    res.status(400).json({ message: "Invalid id" });
    return;
  }
  const [hold] = await db.select().from(blockedDatesTable).where(eq(blockedDatesTable.id, id));
  if (!hold) {
    res.status(404).json({ message: "Held appointment not found." });
    return;
  }
  try {
    const started = await startHoldBooking(hold);
    if (!started) {
      res.status(400).json({ message: "This blocked day has no customer to start." });
      return;
    }
    res.json(started);
  } catch (err) {
    console.error("[admin] blocked-dates start failed:", err);
    res.status(500).json({ message: "Could not start that job." });
  }
});

router.delete("/admin/blocked-dates/:date", requireAdmin, async (req, res) => {
  const raw = req.params.date;
  const date = typeof raw === "string" ? raw : "";
  if (!date || !parseDateString(date)) {
    res.status(400).json({ message: "Invalid date. Use YYYY-MM-DD." });
    return;
  }
  // Read first so we can clean up the calendar event after the row is gone.
  const [row] = await db
    .select()
    .from(blockedDatesTable)
    .where(eq(blockedDatesTable.date, date));
  await db.delete(blockedDatesTable).where(eq(blockedDatesTable.date, date));
  if (row?.id) {
    try {
      await purgeHoldBookings(row.id);
    } catch (err) {
      console.error("[admin] purge hold booking failed:", err);
    }
  }
  if (row?.googleEventId) {
    void deleteBlockedDateEvent(row.googleEventId);
  }
  res.status(204).send();
});

/* -------------------------------------------------------------------- */
/* Service-day rule CRUD (admin-editable booking schedule)              */
/* -------------------------------------------------------------------- */

const TIME_RE = /^\d{2}:\d{2}$/;

function isValidTimeStr(t: unknown): t is string {
  if (typeof t !== "string" || !TIME_RE.test(t)) return false;
  const [h, m] = t.split(":").map(Number);
  return h !== undefined && m !== undefined && h >= 0 && h <= 23 && m >= 0 && m <= 59;
}

/** Insert any seed catalog packages still missing (e.g. Apex Moto) + day rules. */
router.post("/admin/ensure-catalog", requireAdmin, async (_req, res) => {
  try {
    const { ensureMissingCatalogServices } = await import("../seed");
    await ensureMissingCatalogServices();
    const rows = await db
      .select({
        id: servicesTable.id,
        slug: servicesTable.slug,
        name: servicesTable.name,
        active: servicesTable.active,
        sortOrder: servicesTable.sortOrder,
      })
      .from(servicesTable)
      .orderBy(asc(servicesTable.sortOrder), asc(servicesTable.id));
    res.json({ ok: true, services: rows });
  } catch (err) {
    console.error("[admin/ensure-catalog]", err);
    res.status(500).json({ message: "Failed to ensure catalog" });
  }
});

router.get("/admin/service-rules", requireAdmin, async (_req, res) => {
  const ruleRows = await db
    .select({
      id: serviceDayRulesTable.id,
      serviceId: serviceDayRulesTable.serviceId,
      serviceSlug: servicesTable.slug,
      serviceName: servicesTable.name,
      dayOfWeek: serviceDayRulesTable.dayOfWeek,
      wholeDayLock: serviceDayRulesTable.wholeDayLock,
      active: serviceDayRulesTable.active,
    })
    .from(serviceDayRulesTable)
    .innerJoin(
      servicesTable,
      eq(serviceDayRulesTable.serviceId, servicesTable.id),
    )
    .orderBy(
      asc(servicesTable.sortOrder),
      asc(servicesTable.id),
      asc(serviceDayRulesTable.dayOfWeek),
    );

  const ruleIds = ruleRows.map((r) => r.id);
  const slotRows = ruleIds.length
    ? await db
        .select({
          id: serviceDaySlotsTable.id,
          ruleId: serviceDaySlotsTable.ruleId,
          time: serviceDaySlotsTable.time,
        })
        .from(serviceDaySlotsTable)
        .where(inArray(serviceDaySlotsTable.ruleId, ruleIds))
        .orderBy(asc(serviceDaySlotsTable.time))
    : [];
  const slotsByRule = new Map<number, { id: number; time: string }[]>();
  for (const s of slotRows) {
    const arr = slotsByRule.get(s.ruleId) ?? [];
    arr.push({ id: s.id, time: s.time });
    slotsByRule.set(s.ruleId, arr);
  }
  res.json(
    ruleRows.map((r) => ({ ...r, slots: slotsByRule.get(r.id) ?? [] })),
  );
});

router.post("/admin/service-rules", requireAdmin, async (req, res) => {
  const body = (req.body ?? {}) as {
    serviceId?: unknown;
    dayOfWeek?: unknown;
    wholeDayLock?: unknown;
    slots?: unknown;
  };
  const serviceId = Number(body.serviceId);
  const dayOfWeek = Number(body.dayOfWeek);
  const wholeDayLock = body.wholeDayLock === true;
  if (!Number.isFinite(serviceId) || serviceId <= 0) {
    res.status(400).json({ message: "serviceId is required" });
    return;
  }
  if (!Number.isInteger(dayOfWeek) || dayOfWeek < 0 || dayOfWeek > 6) {
    res.status(400).json({ message: "dayOfWeek must be 0..6" });
    return;
  }
  const initialSlots: string[] = [];
  if (Array.isArray(body.slots)) {
    for (const t of body.slots) {
      if (!isValidTimeStr(t)) {
        res.status(400).json({ message: `Invalid slot time: ${String(t)}` });
        return;
      }
      if (!initialSlots.includes(t)) initialSlots.push(t);
    }
  }
  const [svc] = await db
    .select({ id: servicesTable.id })
    .from(servicesTable)
    .where(eq(servicesTable.id, serviceId));
  if (!svc) {
    res.status(400).json({ message: "Unknown serviceId" });
    return;
  }
  try {
    const [rule] = await db
      .insert(serviceDayRulesTable)
      .values({ serviceId, dayOfWeek, wholeDayLock, active: true })
      .returning();
    if (initialSlots.length > 0) {
      await db
        .insert(serviceDaySlotsTable)
        .values(initialSlots.map((time) => ({ ruleId: rule.id, time })));
    }
    const slotRows = await db
      .select({ id: serviceDaySlotsTable.id, time: serviceDaySlotsTable.time })
      .from(serviceDaySlotsTable)
      .where(eq(serviceDaySlotsTable.ruleId, rule.id))
      .orderBy(asc(serviceDaySlotsTable.time));
    const [withSvc] = await db
      .select({
        slug: servicesTable.slug,
        name: servicesTable.name,
      })
      .from(servicesTable)
      .where(eq(servicesTable.id, serviceId));
    res.status(201).json({
      id: rule.id,
      serviceId: rule.serviceId,
      serviceSlug: withSvc?.slug ?? "",
      serviceName: withSvc?.name ?? "",
      dayOfWeek: rule.dayOfWeek,
      wholeDayLock: rule.wholeDayLock,
      active: rule.active,
      slots: slotRows,
    });
  } catch (err) {
    if (pgErrorCode(err) === "23505") {
      res.status(409).json({
        message: "A rule for that service and day already exists.",
      });
      return;
    }
    throw err;
  }
});

router.patch("/admin/service-rules/:id", requireAdmin, async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isFinite(id)) {
    res.status(400).json({ message: "Invalid id" });
    return;
  }
  const body = (req.body ?? {}) as {
    wholeDayLock?: unknown;
    active?: unknown;
  };
  const patch: { wholeDayLock?: boolean; active?: boolean; updatedAt: Date } = {
    updatedAt: new Date(),
  };
  if (typeof body.wholeDayLock === "boolean") patch.wholeDayLock = body.wholeDayLock;
  if (typeof body.active === "boolean") patch.active = body.active;
  if (Object.keys(patch).length === 1) {
    res.status(400).json({ message: "At least one field is required" });
    return;
  }
  const [updated] = await db
    .update(serviceDayRulesTable)
    .set(patch)
    .where(eq(serviceDayRulesTable.id, id))
    .returning();
  if (!updated) {
    res.status(404).json({ message: "Rule not found" });
    return;
  }
  const [svc] = await db
    .select({ slug: servicesTable.slug, name: servicesTable.name })
    .from(servicesTable)
    .where(eq(servicesTable.id, updated.serviceId));
  const slotRows = await db
    .select({ id: serviceDaySlotsTable.id, time: serviceDaySlotsTable.time })
    .from(serviceDaySlotsTable)
    .where(eq(serviceDaySlotsTable.ruleId, updated.id))
    .orderBy(asc(serviceDaySlotsTable.time));
  res.json({
    id: updated.id,
    serviceId: updated.serviceId,
    serviceSlug: svc?.slug ?? "",
    serviceName: svc?.name ?? "",
    dayOfWeek: updated.dayOfWeek,
    wholeDayLock: updated.wholeDayLock,
    active: updated.active,
    slots: slotRows,
  });
});

router.delete("/admin/service-rules/:id", requireAdmin, async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isFinite(id)) {
    res.status(400).json({ message: "Invalid id" });
    return;
  }
  await db.delete(serviceDayRulesTable).where(eq(serviceDayRulesTable.id, id));
  res.status(204).send();
});

router.post(
  "/admin/service-rules/:id/slots",
  requireAdmin,
  async (req, res) => {
    const ruleId = Number(req.params.id);
    if (!Number.isFinite(ruleId)) {
      res.status(400).json({ message: "Invalid id" });
      return;
    }
    const body = (req.body ?? {}) as { time?: unknown };
    if (!isValidTimeStr(body.time)) {
      res.status(400).json({ message: "time must be HH:MM (24-hour)" });
      return;
    }
    const [rule] = await db
      .select({ id: serviceDayRulesTable.id })
      .from(serviceDayRulesTable)
      .where(eq(serviceDayRulesTable.id, ruleId));
    if (!rule) {
      res.status(404).json({ message: "Rule not found" });
      return;
    }
    try {
      const [slot] = await db
        .insert(serviceDaySlotsTable)
        .values({ ruleId, time: body.time })
        .returning({
          id: serviceDaySlotsTable.id,
          time: serviceDaySlotsTable.time,
        });
      res.status(201).json(slot);
    } catch (err) {
      if (pgErrorCode(err) === "23505") {
        res.status(409).json({ message: "That slot already exists." });
        return;
      }
      throw err;
    }
  },
);

router.delete(
  "/admin/service-rules/:id/slots/:slotId",
  requireAdmin,
  async (req, res) => {
    const ruleId = Number(req.params.id);
    const slotId = Number(req.params.slotId);
    if (!Number.isFinite(ruleId) || !Number.isFinite(slotId)) {
      res.status(400).json({ message: "Invalid id" });
      return;
    }
    await db
      .delete(serviceDaySlotsTable)
      .where(
        and(
          eq(serviceDaySlotsTable.id, slotId),
          eq(serviceDaySlotsTable.ruleId, ruleId),
        ),
      );
    res.status(204).send();
  },
);

router.use(pickupRouter);

export default router;
