import type { SupabaseClient } from "@supabase/supabase-js";
import { addDaysISO, todayISO } from "@/lib/date";
import { one } from "@/lib/relations";
import { updateRoomsWithNotification } from "@/lib/notifications";

// A room's `available_from` and its tenant's `move_out_date` are one fact kept
// on two tables: the room is available the day after the tenant's last day
// (available_from = move_out_date + 1). Whichever is edited, the other moves
// with it. The tenant side already does this (applyMoveOut in move-out.ts and
// the cancel-move-out paths); these helpers cover the room side:
//   - a tenant taking a room over (the room's vacancy date is now stale), and
//   - any edit of a room's date while a tenant is living in it.

/**
 * True when a room's available-from date still advertises a vacancy that a
 * tenant moving in today has just filled. Only FUTURE dates count: a date of
 * today or earlier already keeps the room off Inventory from tomorrow, and
 * clearing it would cancel a move-out cleaning that is genuinely due today
 * (same-day turnover).
 */
export function isStaleVacancyDate(
  availableFrom: string | null | undefined,
  today: string,
): boolean {
  return !!availableFrom && availableFrom > today;
}

/**
 * Mark a room taken by a tenancy starting on `startDate`: reserved until a
 * future start arrives, occupied otherwise, and no longer "waiting for a
 * tenant". A tenant who is in the room now also clears a future available-from
 * date, so the room drops off Inventory instead of staying listed as if the
 * new tenant were already leaving. A future start keeps the date: it is the
 * outgoing tenant's, and the move-out cleaning hangs off it.
 */
export async function occupyRoomForTenancy(
  supabase: SupabaseClient,
  roomId: string,
  startDate: string,
  today: string = todayISO(),
): Promise<{ error: { message: string } | null }> {
  const future = startDate > today;
  let clearDate = false;
  if (!future) {
    const { data: room, error } = await supabase
      .from("rooms")
      .select("available_from")
      .eq("id", roomId)
      .maybeSingle<{ available_from: string | null }>();
    if (error) return { error };
    clearDate = isStaleVacancyDate(room?.available_from, today);
  }
  return updateRoomsWithNotification(supabase, roomId, {
    status: future ? "reserved" : "occupied",
    pending_tenant: false,
    ...(clearDate ? { available_from: null } : {}),
  });
}

export type AvailableFromPlan =
  /** Nothing to keep in step: only the room changes. */
  | { kind: "room_only" }
  /** The tenant's move-out date moves with the room's date (null = staying). */
  | { kind: "sync"; moveOutDate: string | null }
  | { kind: "error"; error: string };

/**
 * Decide what an available-from edit means for the tenant living in the room.
 * `value` is the new date (null clears it). `active` is the room's active
 * tenancy, if any; `upcomingStart` the start of a reserved move-in, if any.
 *
 * With a tenant in the room the two dates always go together: a new date
 * makes their last day the day before, and clearing it cancels their
 * move-out. With nobody living there the room alone changes.
 */
export function planAvailableFromEdit(args: {
  value: string | null;
  today: string;
  active: {
    start_date: string;
    move_out_date: string | null;
    tenantName: string | null;
  } | null;
  upcomingStart: string | null;
}): AvailableFromPlan {
  const { value, today, active, upcomingStart } = args;
  if (!active) return { kind: "room_only" };
  const who = active.tenantName ?? "the current tenant";
  const moveOutDate = value ? addDaysISO(value, -1) : null;
  if (moveOutDate === active.move_out_date) return { kind: "room_only" };

  // Cleared: the tenant is staying.
  if (!value || !moveOutDate) return { kind: "sync", moveOutDate: null };

  if (value <= today) {
    return {
      kind: "error",
      error: `${who} is still in this room, so it can only be available from a future date. To record a move-out that already happened, end the tenancy on the tenant's page.`,
    };
  }
  if (moveOutDate < active.start_date) {
    return { kind: "error", error: `That date is before ${who} moved in.` };
  }
  if (upcomingStart && upcomingStart <= moveOutDate) {
    return {
      kind: "error",
      error: `The next tenant moves in on ${upcomingStart}, so ${who} has to be out before then.`,
    };
  }
  return { kind: "sync", moveOutDate };
}

type LiveTenancy = {
  id: string;
  status: string;
  start_date: string;
  move_out_date: string | null;
  last_month_rent: number | null;
  tenants: { full_name: string } | { full_name: string }[] | null;
};

/**
 * Set a room's available-from date and move the tenant's move-out date with
 * it: on a room with a tenant in it, "available from X" means their last day
 * is X − 1, and clearing the date means they are staying. A move-out date
 * changes what the tenant is billed, so that needs the Financial edits
 * permission (`canEditMoveOut`); without it the edit is refused, so the two
 * dates never drift apart. Returns the move-out date it wrote, if any.
 */
export async function setRoomAvailableFromSynced(
  supabase: SupabaseClient,
  roomId: string,
  value: string | null,
  opts: { canEditMoveOut: boolean; today?: string },
): Promise<{ ok: true; moveOutDate?: string | null } | { error: string }> {
  const today = opts.today ?? todayISO();

  const { data: live, error: liveError } = await supabase
    .from("tenancies")
    .select(
      "id, status, start_date, move_out_date, last_month_rent, tenants(full_name)",
    )
    .eq("room_id", roomId)
    .in("status", ["active", "upcoming"])
    .returns<LiveTenancy[]>();
  if (liveError) return { error: liveError.message };

  const active = (live ?? []).find((t) => t.status === "active") ?? null;
  const upcoming = (live ?? []).find((t) => t.status === "upcoming") ?? null;

  const plan = planAvailableFromEdit({
    value,
    today,
    active: active
      ? {
          start_date: active.start_date,
          move_out_date: active.move_out_date,
          tenantName: one(active.tenants)?.full_name ?? null,
        }
      : null,
    upcomingStart: upcoming?.start_date ?? null,
  });
  if (plan.kind === "error") return { error: plan.error };

  if (plan.kind === "sync" && active) {
    if (!opts.canEditMoveOut) {
      const who = one(active.tenants)?.full_name ?? "The current tenant";
      return {
        error: `${who} is still in this room, and this date moves their move-out date with it. That needs the Financial edits permission.`,
      };
    }
    // A prorated last month (room transfers) was priced for the old date;
    // a new date drops it back to a normal month, as applyMoveOut does.
    const { error: tenancyError } = await supabase
      .from("tenancies")
      .update({ move_out_date: plan.moveOutDate, last_month_rent: null })
      .eq("id", active.id);
    if (tenancyError) return { error: tenancyError.message };
  }

  // Through the notification wrapper so the date change reschedules the
  // move-out cleaning and tells the unit's cleaners.
  const { error: roomError } = await updateRoomsWithNotification(
    supabase,
    roomId,
    { available_from: value },
  );
  if (roomError) {
    if (plan.kind === "sync" && active) {
      await supabase
        .from("tenancies")
        .update({
          move_out_date: active.move_out_date,
          last_month_rent: active.last_month_rent,
        })
        .eq("id", active.id);
    }
    return { error: roomError.message };
  }

  return plan.kind === "sync"
    ? { ok: true, moveOutDate: plan.moveOutDate }
    : { ok: true };
}
