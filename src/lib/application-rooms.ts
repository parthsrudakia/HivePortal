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
 * deposit are fixed by the portal and the "send half the deposit by Zelle"
 * email follows the signature as usual) and completes it through
 * completeInvite, which owns the idempotent claim-and-send.
 */

import { createHmac } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { todayISO } from "@/lib/date";
import { composeFullAddress } from "@/lib/agreement-address";
import {
  INVITE_DAYS,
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
  /** Null or a past date means the room is available now. */
  available_from: string | null;
};

// The city/state tail of an address: ", New York, NY 10005", ", Brooklyn, NY",
// ", New York". Only the tail, so an NJ street named New York Ave passes.
const NY_ADDRESS_TAIL_RE = /,\s*(?:new york|ny)(?:\s+\d{5}(?:-\d{4})?)?\s*$/i;

// How long a signed agreement still holds a room the portal hasn't been told
// about yet (no tenancy assigned): long enough for the team to book the move-in.
const SIGNED_HOLD_DAYS = 120;

function money(v: number | string | null): number | null {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function bareRoomNumber(v: string | null): string {
  return (v ?? "").trim().replace(/^room\s+/i, "");
}

/** Why a room can't get an automatic agreement, or null when it can. */
function ineligibleReason(
  room: RoomRecord,
  property: PropertyRecord | undefined,
  address: { full_address: string; complete: boolean } | null,
  today: string,
  taken = false,
): string | null {
  if (!property || property.archived_at) return "That room is no longer listed.";
  if (property.is_new_york) return "New York rooms get their agreement from the team.";
  if (taken || room.pending_tenant || !inInventory(room.status, room.available_from, today)) {
    return "That room is no longer available.";
  }
  if (!bareRoomNumber(room.room_number)) return "That room has no number in the portal yet.";
  const total = money(room.total_rent);
  if (!total || total <= 0) return "That room has no rent set in the portal.";
  if (!address || !address.complete) {
    return "That unit's address has no city and state on file, so the agreement would be incomplete.";
  }
  // Belt and braces: a unit whose New York flag was never set must still
  // never get the branded NJ agreement.
  if (NY_ADDRESS_TAIL_RE.test(address.full_address)) {
    return "New York rooms get their agreement from the team.";
  }
  return null;
}

/**
 * Rooms already spoken for, so a second applicant can't get an agreement for
 * the same room: an open application link (another application's), an
 * agreement still waiting for its signature, or a signed one for a move-in on
 * or after the date the room frees up (the next tenant, not booked into the
 * portal yet). The current tenant's own older agreement doesn't count.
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
  const ids = rooms.map((r) => r.id);
  const nowIso = now.toISOString();
  const holdFrom = new Date(now.getTime() - SIGNED_HOLD_DAYS * 86_400_000).toISOString();

  const [{ data: invites, error: iErr }, { data: agreements, error: aErr }] = await Promise.all([
    supabase
      .from("application_invites")
      .select("id, room_id, status, expires_at")
      .in("room_id", ids)
      .eq("status", "sent")
      .gt("expires_at", nowIso)
      .returns<{ id: string; room_id: string; status: string; expires_at: string }[]>(),
    supabase
      .from("agreement_requests")
      .select("room_id, status, expires_at, signed_at, input, assigned_tenancy_id")
      .in("room_id", ids)
      .in("status", ["pending", "signed"])
      .returns<{
        room_id: string;
        status: string;
        expires_at: string;
        signed_at: string | null;
        input: { leaseStartDate?: string } | null;
        assigned_tenancy_id: string | null;
      }[]>(),
  ]);
  if (iErr) throw new Error(`application_invites: ${iErr.message}`);
  if (aErr) throw new Error(`agreement_requests: ${aErr.message}`);

  for (const i of invites ?? []) {
    if (i.id !== exceptInviteId) taken.add(i.room_id);
  }
  const roomById = new Map(rooms.map((r) => [r.id, r]));
  for (const a of agreements ?? []) {
    const room = roomById.get(a.room_id);
    if (!room) continue;
    if (a.status === "pending") {
      if (a.expires_at > nowIso) taken.add(a.room_id);
      continue;
    }
    // Signed: holds the room when it's for the next tenancy and that tenancy
    // isn't in the portal yet (once it is, the room's own dates say it).
    if (a.assigned_tenancy_id || !a.signed_at || a.signed_at < holdFrom) continue;
    const frees = room.available_from && room.available_from > today ? room.available_from : null;
    const start = a.input?.leaseStartDate ?? "";
    if (frees ? start >= frees : start >= addDays(today, -SIGNED_HOLD_DAYS)) {
      taken.add(a.room_id);
    }
  }
  return taken;
}

function addDays(iso: string, days: number): string {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

type Candidate = {
  room: RoomRecord;
  property: PropertyRecord | undefined;
  address: { full_address: string; complete: boolean } | null;
};

async function loadCandidates(
  supabase: SupabaseClient,
  roomId?: string,
): Promise<Candidate[]> {
  let roomQuery = supabase
    .from("rooms")
    .select(
      "id, property_id, room_number, base_rent, bundle_fee, total_rent, status, available_from, pending_tenant",
    );
  roomQuery = roomId ? roomQuery.eq("id", roomId) : roomQuery.in("status", ["available", "occupied"]);
  const { data: rooms, error } = await roomQuery.returns<RoomRecord[]>();
  if (error) throw new Error(`rooms: ${error.message}`);
  const list = rooms ?? [];
  if (list.length === 0) return [];

  const propertyIds = [...new Set(list.map((r) => r.property_id))];
  const [{ data: properties, error: pErr }, { data: saved, error: aErr }] = await Promise.all([
    supabase
      .from("properties")
      .select("id, building_name, street_address, unit_number, neighborhood, is_new_york, archived_at")
      .in("id", propertyIds)
      .returns<PropertyRecord[]>(),
    supabase
      .from("agreement_addresses")
      .select("property_id, full_address")
      .in("property_id", propertyIds)
      .returns<{ property_id: string; full_address: string }[]>(),
  ]);
  if (pErr) throw new Error(`properties: ${pErr.message}`);
  if (aErr) throw new Error(`agreement_addresses: ${aErr.message}`);

  const propertyById = new Map((properties ?? []).map((p) => [p.id, p]));
  const savedById = new Map((saved ?? []).map((a) => [a.property_id, a.full_address]));
  return list.map((room) => {
    const property = propertyById.get(room.property_id);
    let address: Candidate["address"] = null;
    if (property) {
      // Same address the Agreements form and the invites use: the one
      // confirmed on an earlier agreement, else the composed one.
      const savedAddress = savedById.get(property.id);
      const composed = composeFullAddress(property);
      address = savedAddress
        ? { full_address: savedAddress, complete: true }
        : { full_address: composed.full_address, complete: !composed.needs_city_state };
    }
    return { room, property, address };
  });
}

function toApplicationRoom(c: Candidate): ApplicationRoom {
  const p = c.property!;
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
      total: money(c.room.total_rent)!,
    },
    available_from: c.room.available_from,
  };
}

/**
 * Every room that can get an automatic agreement right now: in inventory, New
 * Jersey, numbered, priced, and with a complete address. Sorted by building,
 * unit and room.
 */
export async function listApplicationRooms(
  supabase: SupabaseClient,
  today: string = todayISO(),
  now: Date = new Date(),
): Promise<ApplicationRoom[]> {
  const candidates = await loadCandidates(supabase);
  const taken = await takenRoomIds(supabase, candidates.map((c) => c.room), now, today);
  return candidates
    .filter((c) => ineligibleReason(c.room, c.property, c.address, today, taken.has(c.room.id)) === null)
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

/**
 * POST /api/applications/complete with a room_id instead of an invite token.
 * Rent and deposit come from the room, never from the website. Idempotent
 * per website application, like the invite path.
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
    const { data } = await supabase
      .from("application_invites")
      .select("id, token, room_id, status, claimed_at")
      .eq("website_application_id", applicant.website_application_id)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle<ExistingInvite>();
    return data;
  };

  // A retry for this application. Once an agreement went out (used), or a send
  // is under way or died mid-send (claimed), the invite path answers: it says
  // already_sent, in_progress, or finishes the send without sending twice.
  const existing = await findExisting();
  if (existing && (existing.status === "used" || existing.claimed_at)) {
    if (existing.room_id !== roomId) {
      return existing.status === "used"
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
    }
    return forward(existing.token);
  }
  if (existing && existing.status === "cancelled") return forward(existing.token);

  // First call, or an earlier attempt that never sent anything: check the
  // room now, whichever room it is.
  let candidate: Candidate | undefined;
  let taken: Set<string>;
  try {
    candidate = (await loadCandidates(supabase, roomId))[0];
    taken = candidate
      ? await takenRoomIds(supabase, [candidate.room], now, today, existing?.id)
      : new Set();
  } catch (err) {
    console.error("[application-rooms] room lookup failed:", err);
    return { httpStatus: 503, body: { ok: false, status: "unavailable", error: "Room lookup failed." } };
  }
  if (!candidate) {
    return { httpStatus: 404, body: { ok: false, status: "not_found", error: "That room isn't in the portal." } };
  }
  const reason = ineligibleReason(
    candidate.room,
    candidate.property,
    candidate.address,
    today,
    taken.has(candidate.room.id),
  );
  if (reason) {
    return { httpStatus: 400, body: { ok: false, status: "room_unavailable", error: reason } };
  }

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
    expires_at: new Date(now.getTime() + INVITE_DAYS * 86_400_000).toISOString(),
  };

  if (existing) {
    // Nothing was sent on it: point it at the room picked now (the first room
    // may have been taken meanwhile). Only while still unclaimed; if a
    // concurrent call claimed it in between, the invite path answers.
    await supabase
      .from("application_invites")
      .update(terms)
      .eq("id", existing.id)
      .eq("status", "sent")
      .is("claimed_at", null);
    return forward(existing.token);
  }

  const token = roomApplicationToken(applicant.website_application_id);
  const { error: insertError } = await supabase.from("application_invites").insert({
    token,
    website_application_id: applicant.website_application_id,
    ...terms,
  });
  if (insertError) {
    // A concurrent call for the same application made it first (unique
    // token): carry on with that one.
    const raced = await findExisting();
    if (!raced) {
      console.error(`[application-rooms] invite insert failed: ${insertError.message}`);
      return {
        httpStatus: 503,
        body: { ok: false, status: "unavailable", error: "Couldn't record the application." },
      };
    }
    return forward(raced.token);
  }
  return forward(token);
}
