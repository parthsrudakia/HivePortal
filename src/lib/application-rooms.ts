/**
 * Automatic agreements for New Jersey rooms picked on hiveny.com/apply-now.
 *
 * Vinny's rule (Dec 2026): an approved applicant picks the room from a
 * dropdown of the available NJ rooms, and once the application fee is paid
 * the agreement goes out with that room's total rent (base rent + services)
 * and a deposit of one month's rent. New York rooms stay on the manual flow.
 *
 * listApplicationRooms() feeds the website's dropdown. completeRoomApplication()
 * turns a paid application for one of those rooms into an application invite
 * (same table as the invites sent from /agreements, so the room, rent and
 * deposit are fixed by the portal and the "send the security deposit by Zelle"
 * email follows the signature as usual) and completes it through
 * completeInvite, which owns the idempotent claim-and-send.
 */

import { createHmac } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { todayISO } from "@/lib/date";
import { composeFullAddress } from "@/lib/agreement-address";
import { looksLikeNewYork } from "@/lib/ny-address";
import {
  CLAIM_STALE_MS,
  ROOM_PICK_HOLD_MS,
  adoptEarlierSend,
  completeInvite,
  isRealIsoDate,
  type ApiResult,
  type CompleteDeps,
} from "@/lib/application-invites";

/** Same "in inventory" rule as /inventory and the inventory API. */
function inInventory(status: string, availableFrom: string | null, today: string): boolean {
  return (
    status === "available" ||
    (status === "occupied" && availableFrom !== null && availableFrom >= today)
  );
}

type RoomRecord = {
  id: string;
  property_id: string;
  room_number: string | null;
  base_rent: number | string | null;
  bundle_fee: number | string | null;
  total_rent: number | string | null;
  status: string;
  available_from: string | null;
  pending_tenant: boolean | null;
};

type PropertyRecord = {
  id: string;
  building_name: string | null;
  street_address: string;
  unit_number: string;
  neighborhood: string | null;
  is_new_york: boolean | null;
  archived_at: string | null;
};

export type ApplicationRoom = {
  room_id: string;
  property_id: string;
  building_name: string | null;
  street_address: string;
  unit_number: string;
  room_number: string;
  neighborhood: string | null;
  /** The address printed on the agreement. */
  address: string;
  rent: { base: number | null; services: number | null; total: number };
  /** Security deposit: one month's total rent. */
  deposit: number;
  /** Null or a past date means the room is available now. */
  available_from: string | null;
  /** Pulled from Inventory and waiting for a tenant to be added ("Listings
   *  to fill" on Add Tenant), as opposed to listed in Inventory. */
  waiting_for_tenant: boolean;
};

// How long a signed agreement still holds a room the portal hasn't been told
// about yet (no tenancy assigned): long enough for the team to book the move-in.
const SIGNED_HOLD_DAYS = 120;
// Room ids per query: keeps the PostgREST URL short however many rooms there are.
const ID_CHUNK = 50;
// PostgREST's default row cap per request.
const PAGE = 1000;

function money(v: number | string | null): number | null {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function bareRoomNumber(v: string | null): string {
  return (v ?? "").trim().replace(/^room\s+/i, "");
}

/** Whether an address ends with a state (NJ or NY), i.e. carries its city part. */
function hasStateTail(address: string): boolean {
  const tail = address.split(",").slice(1).join(",");
  return /\b(?:n\.?\s?j|n\.?\s?y|new jersey|new york)\b\.?/i.test(tail);
}

function chunks<T>(list: T[], size = ID_CHUNK): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
}

type Candidate = {
  room: RoomRecord;
  property: PropertyRecord | undefined;
  address: { full_address: string; complete: boolean } | null;
  /** A waiting-for-tenant room whose next tenant is already booked (an
   *  upcoming tenancy, or an active one with no move-out date). */
  filled: boolean;
};

/** Why a room can't get an automatic agreement, or null when it can. */
function ineligibleReason(c: Candidate, today: string, taken = false): string | null {
  const { room, property, address } = c;
  if (!property || property.archived_at) return "That room is no longer listed.";
  if (property.is_new_york) return "New York rooms get their agreement from the team.";
  // The rooms on offer: listed in Inventory, or pulled from Inventory and
  // waiting for a tenant to be added (Listings to fill on Add Tenant).
  const offered = room.pending_tenant ? !c.filled : inInventory(room.status, room.available_from, today);
  if (taken || !offered) return "That room is no longer available.";
  if (!bareRoomNumber(room.room_number)) return "That room has no number in the portal yet.";
  const total = money(room.total_rent);
  if (!total || total <= 0) return "That room has no rent set in the portal.";
  if (!address || !address.complete) {
    return "That unit's address has no city and state on file, so the agreement would be incomplete.";
  }
  // Belt and braces: a unit whose New York flag is wrong must still never get
  // the branded NJ agreement.
  if (looksLikeNewYork(address.full_address)) {
    return "New York rooms get their agreement from the team.";
  }
  return null;
}

type AgreementHoldRow = {
  room_id: string;
  status: string;
  expires_at: string;
  signed_at: string | null;
  input: { leaseStartDate?: string; leaseEndDate?: string } | null;
  assigned_tenancy_id: string | null;
};

/**
 * Rooms already spoken for, so a second applicant can't get an agreement for
 * the same room: an open application link or room pick (another
 * application's), an agreement still waiting for its signature, or a signed
 * one for a tenancy that hasn't been booked into the portal yet: the next
 * tenant of a room that frees up later, or, for a room free now, a lease that
 * starts today or later or hasn't ended. The current tenant's own older
 * agreement doesn't count. Only pass rooms that are otherwise eligible.
 */
async function takenRoomIds(
  supabase: SupabaseClient,
  rooms: RoomRecord[],
  now: Date,
  today: string,
  exceptInviteId?: string,
): Promise<Set<string>> {
  const taken = new Set<string>();
  if (rooms.length === 0) return taken;
  const nowIso = now.toISOString();
  const holdFrom = new Date(now.getTime() - SIGNED_HOLD_DAYS * 86_400_000).toISOString();

  const invites: { id: string; room_id: string }[] = [];
  const agreements: AgreementHoldRow[] = [];
  for (const ids of chunks(rooms.map((r) => r.id))) {
    const [{ data: i, error: iErr }, { data: a, error: aErr }] = await Promise.all([
      supabase
        .from("application_invites")
        .select("id, room_id")
        .in("room_id", ids)
        .eq("status", "sent")
        .gt("expires_at", nowIso)
        .returns<{ id: string; room_id: string }[]>(),
      supabase
        .from("agreement_requests")
        .select("room_id, status, expires_at, signed_at, input, assigned_tenancy_id")
        .in("room_id", ids)
        .in("status", ["pending", "signed"])
        .returns<AgreementHoldRow[]>(),
    ]);
    if (iErr) throw new Error(`application_invites: ${iErr.message}`);
    if (aErr) throw new Error(`agreement_requests: ${aErr.message}`);
    invites.push(...(i ?? []));
    agreements.push(...(a ?? []));
  }

  for (const i of invites) {
    if (i.id !== exceptInviteId) taken.add(i.room_id);
  }
  const roomById = new Map(rooms.map((r) => [r.id, r]));
  for (const a of agreements) {
    const room = roomById.get(a.room_id);
    if (!room) continue;
    if (a.status === "pending") {
      if (a.expires_at > nowIso) taken.add(a.room_id);
      continue;
    }
    // Signed: holds the room only while that tenancy isn't in the portal yet
    // (once it is, the room's own dates say it).
    if (a.assigned_tenancy_id || !a.signed_at || a.signed_at < holdFrom) continue;
    const start = a.input?.leaseStartDate ?? "";
    const end = a.input?.leaseEndDate ?? "";
    const frees = room.available_from && room.available_from > today ? room.available_from : null;
    const holds = frees ? start >= frees : start >= today || (end !== "" && end >= today);
    if (holds) taken.add(a.room_id);
  }
  return taken;
}

type RoomFilter =
  | { col: "id"; eq: string }
  | { col: "pending_tenant"; eq: boolean }
  | { col: "status"; in: string[] };

async function fetchRooms(supabase: SupabaseClient, filter: RoomFilter): Promise<RoomRecord[]> {
  const out: RoomRecord[] = [];
  for (let from = 0; ; from += PAGE) {
    let q = supabase
      .from("rooms")
      .select(
        "id, property_id, room_number, base_rent, bundle_fee, total_rent, status, available_from, pending_tenant",
      );
    q = "in" in filter ? q.in(filter.col, filter.in) : q.eq(filter.col, filter.eq);
    const { data, error } = await q
      .order("id", { ascending: true })
      .range(from, from + PAGE - 1)
      .returns<RoomRecord[]>();
    if (error) throw new Error(`rooms: ${error.message}`);
    out.push(...(data ?? []));
    if ((data ?? []).length < PAGE) return out;
  }
}

async function loadCandidates(
  supabase: SupabaseClient,
  roomId?: string,
): Promise<Candidate[]> {
  let list: RoomRecord[];
  if (roomId) {
    list = await fetchRooms(supabase, { col: "id", eq: roomId });
  } else {
    // Inventory rooms, plus rooms pulled from Inventory that are waiting for
    // a tenant (whatever their status).
    const [listed, waiting] = await Promise.all([
      fetchRooms(supabase, { col: "status", in: ["available", "occupied"] }),
      fetchRooms(supabase, { col: "pending_tenant", eq: true }),
    ]);
    const byId = new Map([...listed, ...waiting].map((r) => [r.id, r]));
    list = [...byId.values()];
  }
  if (list.length === 0) return [];

  const propertyIds = [...new Set(list.map((r) => r.property_id))];
  const waitingIds = list.filter((r) => r.pending_tenant).map((r) => r.id);
  const properties: PropertyRecord[] = [];
  const saved: { property_id: string; full_address: string }[] = [];
  const filledIds = new Set<string>();
  for (const ids of chunks(propertyIds)) {
    const [{ data: p, error: pErr }, { data: a, error: aErr }] = await Promise.all([
      supabase
        .from("properties")
        .select("id, building_name, street_address, unit_number, neighborhood, is_new_york, archived_at")
        .in("id", ids)
        .returns<PropertyRecord[]>(),
      supabase
        .from("agreement_addresses")
        .select("property_id, full_address")
        .in("property_id", ids)
        .returns<{ property_id: string; full_address: string }[]>(),
    ]);
    if (pErr) throw new Error(`properties: ${pErr.message}`);
    if (aErr) throw new Error(`agreement_addresses: ${aErr.message}`);
    properties.push(...(p ?? []));
    saved.push(...(a ?? []));
  }
  // Same rule as Listings to fill on Add Tenant: a waiting room whose
  // replacement tenant is already in place is filled.
  for (const ids of chunks(waitingIds)) {
    const { data, error } = await supabase
      .from("tenancies")
      .select("room_id, status, move_out_date")
      .in("room_id", ids)
      .in("status", ["upcoming", "active"])
      .returns<{ room_id: string; status: string; move_out_date: string | null }[]>();
    if (error) throw new Error(`tenancies: ${error.message}`);
    for (const t of data ?? []) {
      if (t.status === "upcoming" || !t.move_out_date) filledIds.add(t.room_id);
    }
  }

  const propertyById = new Map(properties.map((p) => [p.id, p]));
  const savedById = new Map(saved.map((a) => [a.property_id, a.full_address]));
  return list.map((room) => {
    const property = propertyById.get(room.property_id);
    let address: Candidate["address"] = null;
    if (property) {
      // Same address the Agreements form and the invites use: the one
      // confirmed on an earlier agreement, else the composed one.
      const savedAddress = savedById.get(property.id);
      const composed = composeFullAddress(property);
      // A saved address counts only with a state in it: one saved without
      // its city and state (a trimmed hand edit) would print an incomplete
      // agreement.
      address = savedAddress
        ? { full_address: savedAddress, complete: hasStateTail(savedAddress) }
        : { full_address: composed.full_address, complete: !composed.needs_city_state };
    }
    return { room, property, address, filled: filledIds.has(room.id) };
  });
}

function toApplicationRoom(c: Candidate): ApplicationRoom {
  const p = c.property!;
  const total = money(c.room.total_rent)!;
  return {
    room_id: c.room.id,
    property_id: p.id,
    building_name: p.building_name?.trim() || null,
    street_address: p.street_address,
    unit_number: p.unit_number,
    room_number: bareRoomNumber(c.room.room_number),
    neighborhood: p.neighborhood?.trim() || null,
    address: c.address!.full_address,
    rent: {
      base: money(c.room.base_rent),
      services: money(c.room.bundle_fee),
      total,
    },
    deposit: total,
    available_from: c.room.available_from,
    waiting_for_tenant: c.room.pending_tenant === true,
  };
}

/**
 * Every room that can get an automatic agreement right now: in Inventory or
 * waiting for a tenant to be added, New Jersey, numbered, priced, with a
 * complete address, and not already spoken for. Sorted by building, unit and
 * room.
 */
export async function listApplicationRooms(
  supabase: SupabaseClient,
  today: string = todayISO(),
  now: Date = new Date(),
): Promise<ApplicationRoom[]> {
  const eligible = (await loadCandidates(supabase)).filter((c) => ineligibleReason(c, today) === null);
  const taken = await takenRoomIds(supabase, eligible.map((c) => c.room), now, today);
  return eligible
    .filter((c) => !taken.has(c.room.id))
    .map(toApplicationRoom)
    .sort((a, b) =>
      (a.building_name ?? a.street_address).localeCompare(b.building_name ?? b.street_address) ||
      a.unit_number.localeCompare(b.unit_number, undefined, { numeric: true }) ||
      a.room_number.localeCompare(b.room_number, undefined, { numeric: true }),
    );
}

/**
 * The invite token for a website application's room pick. Deterministic, so
 * two concurrent first calls for the same application collide on the unique
 * token instead of making two invites, and keyed so it can't be guessed.
 * Retries find their invite by website_application_id, not by this token, so
 * rotating the key doesn't make a retry look like a new application.
 */
export function roomApplicationToken(
  websiteApplicationId: string,
  secret: string = process.env.APPLICATIONS_API_KEY ?? "",
): string {
  return createHmac("sha256", `room-application:${secret}`)
    .update(String(websiteApplicationId))
    .digest("base64url");
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// Same check as the invite path, so a bad address is refused before an
// invite row is made for it.
const EMAIL_RE = /^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/;

const roomCompleteSchema = z.object({
  room_id: z.string().regex(UUID_RE),
  full_name: z.string().trim().min(1).max(200),
  email: z.string().trim().max(320).regex(EMAIL_RE),
  phone: z.string().trim().max(40).optional().default(""),
  start_date: z.string(),
  end_date: z.string(),
  website_application_id: z
    .union([z.string(), z.number()])
    .transform((v) => String(v).trim())
    .pipe(z.string().min(1).max(100)),
});

type ExistingInvite = {
  id: string;
  token: string;
  room_id: string;
  status: string;
  claimed_at: string | null;
  applicant_email: string;
};

function shortDate(iso: string): string {
  return new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-US", {
    timeZone: "UTC",
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

/**
 * Whether a completion request is a room pick: a non-empty room_id and no
 * invite token. A null or empty token from the website still counts as none.
 */
export function isRoomApplicationBody(body: unknown): boolean {
  if (body === null || typeof body !== "object") return false;
  const { token, room_id: roomId } = body as Record<string, unknown>;
  const hasToken = typeof token === "string" && token.trim() !== "";
  return !hasToken && typeof roomId === "string" && roomId.trim() !== "";
}

const unavailable = (error: string): ApiResult => ({
  httpStatus: 503,
  body: { ok: false, status: "unavailable", error },
});
const roomGone = (error = "That room is no longer available."): ApiResult => ({
  httpStatus: 400,
  body: { ok: false, status: "room_unavailable", error },
});
const isUniqueViolation = (e: { code?: string; message?: string } | null) =>
  !!e && (e.code === "23505" || /duplicate key/i.test(e.message ?? ""));

/**
 * POST /api/applications/complete with a room_id instead of an invite token.
 * Rent and deposit come from the room, never from the website. Idempotent
 * per website application, like the invite path.
 *
 * The application's invite (room_pick) is found by website_application_id:
 * - agreement sent (used): a repeat answers already_sent; another room is refused;
 * - a send under way (claimed, fresh): same room goes to the invite path,
 *   another room gets a retryable 409;
 * - a send that died (claimed, stale): an agreement that went out is adopted,
 *   otherwise the claim is released and the application continues as unsent;
 * - never sent (open, or freed after a failed send): the room picked now is
 *   checked again and the invite is pointed at it.
 * Only one open room pick can hold a room (unique index), so two
 * applications can't both get the same room. A failed send frees the room.
 */
export async function completeRoomApplication(
  supabase: SupabaseClient,
  raw: unknown,
  deps: CompleteDeps = {},
): Promise<ApiResult> {
  const now = deps.now?.() ?? new Date();
  const today = deps.today?.() ?? todayISO();

  const parsed = roomCompleteSchema.safeParse(raw);
  if (!parsed.success) {
    return {
      httpStatus: 400,
      body: {
        ok: false,
        status: "invalid_request",
        error: `Invalid fields: ${[...new Set(parsed.error.issues.map((i) => i.path.join(".")))].join(", ")}`,
      },
    };
  }
  const { room_id: roomId, ...applicant } = parsed.data;
  const forward = (token: string) => completeInvite(supabase, { ...applicant, token }, deps);

  const findExisting = async () => {
    const { data, error } = await supabase
      .from("application_invites")
      .select("id, token, room_id, status, claimed_at, applicant_email")
      .eq("website_application_id", applicant.website_application_id)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle<ExistingInvite>();
    return { invite: data ?? null, error };
  };

  // Completes the invite, and frees the room for other applicants whenever
  // that ends without an agreement: a failed send, a refusal, a timeout or a
  // crash. Only a concurrent call still working on it keeps the room. A crash
  // mid-send leaves the invite claimed, so the room waits out the 30-minute
  // hold instead. A retry for this application re-checks the room and
  // reopens the invite.
  const settle = async (inviteId: string, token: string): Promise<ApiResult> => {
    let result: ApiResult;
    try {
      result = await forward(token);
    } catch (err) {
      console.error(`[application-rooms] completing invite ${inviteId} failed:`, err);
      result = unavailable("Couldn't send the agreement. Try again.");
    }
    if (!result.body.ok && result.body.status !== "in_progress") {
      const { error } = await supabase
        .from("application_invites")
        .update({ status: "expired" })
        .eq("id", inviteId)
        .eq("status", "sent")
        .is("claimed_at", null);
      if (error) console.error(`[application-rooms] couldn't free invite ${inviteId}: ${error.message}`);
    }
    return result;
  };

  const lookup = await findExisting();
  if (lookup.error) {
    console.error(`[application-rooms] invite lookup failed: ${lookup.error.message}`);
    return unavailable("Couldn't look up the application. Try again.");
  }
  const existing = lookup.invite;
  const otherRoom = (sent: boolean): ApiResult =>
    sent
      ? {
          httpStatus: 400,
          body: {
            ok: false,
            status: "invalid_request",
            error: "This application already has an agreement for a different room.",
          },
        }
      : {
          httpStatus: 409,
          body: {
            ok: false,
            status: "in_progress",
            error: "This application's agreement is being sent for a different room.",
          },
        };

  if (existing) {
    if (existing.status === "used") {
      return existing.room_id === roomId ? forward(existing.token) : otherRoom(true);
    }
    if (existing.status === "cancelled") return forward(existing.token);
    if (existing.claimed_at) {
      const stale = existing.claimed_at < new Date(now.getTime() - CLAIM_STALE_MS).toISOString();
      if (!stale) return existing.room_id === roomId ? settle(existing.id, existing.token) : otherRoom(false);
      // The earlier attempt died. If its agreement went out, that's the
      // application's agreement; otherwise release the claim and carry on.
      let adopted: string | null;
      try {
        adopted = await adoptEarlierSend(supabase, existing);
      } catch (err) {
        console.error("[application-rooms] stale claim check failed:", err);
        return unavailable("Couldn't look up the application. Try again.");
      }
      if (adopted) return existing.room_id === roomId ? settle(existing.id, existing.token) : otherRoom(true);
      await supabase
        .from("application_invites")
        .update({ claimed_at: null })
        .eq("id", existing.id)
        .eq("claimed_at", existing.claimed_at);
    }
  }

  // First call, or an earlier attempt that never sent anything: check the
  // room now, whichever room it is.
  let candidate: Candidate | undefined;
  let taken = false;
  try {
    candidate = (await loadCandidates(supabase, roomId))[0];
    if (candidate && ineligibleReason(candidate, today) === null) {
      taken = (await takenRoomIds(supabase, [candidate.room], now, today, existing?.id)).has(roomId);
    }
  } catch (err) {
    console.error("[application-rooms] room lookup failed:", err);
    return unavailable("Room lookup failed.");
  }
  if (!candidate) {
    return { httpStatus: 404, body: { ok: false, status: "not_found", error: "That room isn't in the portal." } };
  }
  const reason = ineligibleReason(candidate, today, taken);
  if (reason) return roomGone(reason);

  const dateError = (error: string): ApiResult => ({
    httpStatus: 400,
    body: { ok: false, status: "invalid_dates", error },
  });
  if (!isRealIsoDate(applicant.start_date) || !isRealIsoDate(applicant.end_date)) {
    return dateError("The start and end dates must be real dates.");
  }
  if (applicant.start_date < today) return dateError("The start date must be today or later.");
  if (applicant.end_date <= applicant.start_date) {
    return dateError("The end date must be after the start date.");
  }
  const availableFrom = candidate.room.available_from;
  if (availableFrom && availableFrom > today && applicant.start_date < availableFrom) {
    return dateError(
      `This room is available from ${shortDate(availableFrom)}, so the start date can't be earlier.`,
    );
  }

  const total = money(candidate.room.total_rent)!;
  const terms = {
    property_id: candidate.room.property_id,
    room_id: roomId,
    applicant_email: applicant.email,
    applicant_name: applicant.full_name,
    rent: total,
    // One month's rent (Vinny, 6 Dec 2026).
    security_deposit: total,
    status: "sent",
    room_pick: true,
    // Held only while the agreement goes out (normally seconds).
    expires_at: new Date(now.getTime() + ROOM_PICK_HOLD_MS).toISOString(),
  };

  // A room pick whose hold ran out (never sent) mustn't keep the room: the
  // unique index ignores expiry.
  await supabase
    .from("application_invites")
    .update({ status: "expired" })
    .eq("room_id", roomId)
    .eq("room_pick", true)
    .eq("status", "sent")
    .lt("expires_at", now.toISOString());

  if (existing) {
    // Nothing was sent on it: point it at the room picked now (the first room
    // may have been taken meanwhile).
    const { data: moved, error: moveError } = await supabase
      .from("application_invites")
      .update(terms)
      .eq("id", existing.id)
      .in("status", ["sent", "expired"])
      .is("claimed_at", null)
      .is("agreement_request_id", null)
      .select("id")
      .maybeSingle<{ id: string }>();
    if (moveError) {
      if (isUniqueViolation(moveError)) return roomGone();
      console.error(`[application-rooms] invite update failed: ${moveError.message}`);
      return unavailable("Couldn't record the application. Try again.");
    }
    if (!moved) {
      // Claimed or sent by a concurrent call in between.
      return {
        httpStatus: 409,
        body: { ok: false, status: "in_progress", error: "This application is being completed right now." },
      };
    }
    return settle(existing.id, existing.token);
  }

  const token = roomApplicationToken(applicant.website_application_id);
  const { data: created, error: insertError } = await supabase
    .from("application_invites")
    .insert({ token, website_application_id: applicant.website_application_id, ...terms })
    .select("id")
    .single<{ id: string }>();
  if (insertError) {
    // A concurrent call for the same application made it first (unique
    // token): carry on with that one. Otherwise another application holds
    // the room (unique open room pick).
    const raced = await findExisting();
    if (raced.error) return unavailable("Couldn't record the application. Try again.");
    if (raced.invite) {
      return raced.invite.room_id === roomId ? settle(raced.invite.id, raced.invite.token) : otherRoom(false);
    }
    if (isUniqueViolation(insertError)) return roomGone();
    console.error(`[application-rooms] invite insert failed: ${insertError.message}`);
    return unavailable("Couldn't record the application.");
  }
  return settle(created.id, token);
}
