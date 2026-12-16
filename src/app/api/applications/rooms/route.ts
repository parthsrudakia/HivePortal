/**
 * GET /api/applications/rooms: the rooms an approved applicant can pick on
 * hiveny.com/apply-now and get their agreement automatically. Requires
 * `Authorization: Bearer $APPLICATIONS_API_KEY`.
 *
 * Only New Jersey rooms that are in Inventory or waiting for a tenant to be
 * added (Listings to fill), numbered, priced, with a complete agreement
 * address. A room stays listed while it is in Inventory, even with an
 * agreement out for it; only another application's agreement being sent at
 * that moment hides it (src/lib/application-rooms.ts). New York rooms never
 * appear: their agreements stay manual.
 *
 * 200 { as_of, first_month: { full_month_until_day }, rooms: [{ room_id,
 * property_id, building_name, street_address, unit_number, room_number,
 * neighborhood, address, rent: { base, services, total }, deposit,
 * available_from, waiting_for_tenant }] }
 *
 * first_month: a move-in after that day of the month pays a prorated first
 * month (total rent / days in the month x days from the move-in), which the
 * agreement prints; the 1st up to that day pays the full month.
 */

import { NextResponse, type NextRequest } from "next/server";
import { requireBearer } from "@/lib/api-auth";
import { agreementsAdmin } from "@/lib/agreement-send";
import { listApplicationRooms } from "@/lib/application-rooms";
import { FULL_MONTH_UNTIL_DAY } from "@/lib/application-invites";
import { todayISO } from "@/lib/date";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const denied = requireBearer(req, "APPLICATIONS_API_KEY");
  if (denied) return denied;

  const today = todayISO();
  try {
    const rooms = await listApplicationRooms(agreementsAdmin(), today);
    return NextResponse.json(
      { as_of: today, first_month: { full_month_until_day: FULL_MONTH_UNTIL_DAY }, rooms },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (err) {
    console.error("[applications/rooms]", err);
    return NextResponse.json({ error: "Room lookup failed." }, { status: 500 });
  }
}
