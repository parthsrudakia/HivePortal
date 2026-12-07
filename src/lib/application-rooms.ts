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

const NY_ADDRESS_RE = /\bnew york\b|,\s*ny\b/i;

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
): string | null {
  if (!property || property.archived_at) return "That room is no longer listed.";
  if (property.is_new_york) return "New York rooms get their agreement from the team.";
  if (room.pending_tenant || !inInventory(room.status, room.available_from, today)) {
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
  if (NY_ADDRESS_RE.test(address.full_address)) {
    return "New York rooms get their agreement from the team.";
  }
  return null;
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
): Promise<ApplicationRoom[]> {
  const candidates = await loadCandidates(supabase);
  return candidates
    .filter((c) => ineligibleReason(c.room, c.property, c.address, today) === null)
    .map(toApplicationRoom)
    .sort((a, b) =>
      (a.building_name ?? a.street_address).localeCompare(b.building_name ?? b.street_address) ||
      a.unit_number.localeCompare(b.unit_number, undefined, { numeric: true }) ||
      a.room_number.localeCompare(b.room_number, undefined, { numeric: true }),
    );
}

/**
 * The invite token for a website application. Deterministic, so a retried
 * completion finds the invite it already made instead of making a second
 * one; keyed with the API key so it can't be derived from the application id.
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

function shortDate(iso: string): string {
  return new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-US", {
    timeZone: "UTC",
    month: "short",
    day: "numeric",
    year: "numeric",
  });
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
  const token = roomApplicationToken(applicant.website_application_id);
  const forward = () => completeInvite(supabase, { ...applicant, token }, deps);

  // A retry for an application that already has its invite goes straight to
  // the invite path, which answers already_sent (or finishes the send) even
  // if the room has since been taken.
  const { data: existing } = await supabase
    .from("application_invites")
    .select("id, room_id")
    .eq("token", token)
    .maybeSingle<{ id: string; room_id: string }>();
  if (existing) {
    if (existing.room_id !== roomId) {
      return {
        httpStatus: 400,
        body: {
          ok: false,
          status: "invalid_request",
          error: "This application already has an agreement for a different room.",
        },
      };
    }
    return forward();
  }

  let candidates: Candidate[];
  try {
    candidates = await loadCandidates(supabase, roomId);
  } catch (err) {
    console.error("[application-rooms] room lookup failed:", err);
    return { httpStatus: 503, body: { ok: false, status: "unavailable", error: "Room lookup failed." } };
  }
  const candidate = candidates[0];
  if (!candidate) {
    return { httpStatus: 404, body: { ok: false, status: "not_found", error: "That room isn't in the portal." } };
  }
  const reason = ineligibleReason(candidate.room, candidate.property, candidate.address, today);
  if (reason) {
    return { httpStatus: 400, body: { ok: false, status: "room_unavailable", error: reason } };
  }

  const dateError = (error: string): ApiResult => ({
    httpStatus: 400,
    body: { ok: false, status: "invalid_dates", error },
  });
  const isDate = (v: string) =>
    /^\d{4}-\d{2}-\d{2}$/.test(v) &&
    new Date(`${v}T00:00:00Z`).toISOString().slice(0, 10) === v;
  if (!isDate(applicant.start_date) || !isDate(applicant.end_date)) {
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
  const { error: insertError } = await supabase.from("application_invites").insert({
    token,
    property_id: candidate.room.property_id,
    room_id: roomId,
    applicant_email: applicant.email,
    applicant_name: applicant.full_name,
    rent: total,
    // One month's rent (Vinny, 6 Dec 2026).
    security_deposit: total,
    status: "sent",
    expires_at: new Date(now.getTime() + INVITE_DAYS * 86_400_000).toISOString(),
  });
  if (insertError) {
    // A concurrent call for the same application made it first (unique
    // token): carry on with that one.
    const { data: raced } = await supabase
      .from("application_invites")
      .select("id, room_id")
      .eq("token", token)
      .maybeSingle<{ id: string; room_id: string }>();
    if (!raced) {
      console.error(`[application-rooms] invite insert failed: ${insertError.message}`);
      return {
        httpStatus: 503,
        body: { ok: false, status: "unavailable", error: "Couldn't record the application." },
      };
    }
  }
  return forward();
}
