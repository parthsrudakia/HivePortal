/**
 * GET /api/applications/rooms: the rooms an approved applicant can pick on
 * hiveny.com/apply-now and get their agreement automatically. Requires
 * `Authorization: Bearer $APPLICATIONS_API_KEY`.
 *
 * Only New Jersey rooms that are in inventory, numbered, priced and have a
 * complete agreement address (src/lib/application-rooms.ts). New York rooms
 * never appear: their agreements stay manual.
 *
 * 200 { as_of, rooms: [{ room_id, property_id, building_name, street_address,
 * unit_number, room_number, neighborhood, address, rent: { base, services,
 * total }, available_from }] }
 */

import { NextResponse, type NextRequest } from "next/server";
import { requireBearer } from "@/lib/api-auth";
import { agreementsAdmin } from "@/lib/agreement-send";
import { listApplicationRooms } from "@/lib/application-rooms";
import { todayISO } from "@/lib/date";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const denied = requireBearer(req, "APPLICATIONS_API_KEY");
  if (denied) return denied;

  const today = todayISO();
  try {
    const rooms = await listApplicationRooms(agreementsAdmin(), today);
    return NextResponse.json(
      { as_of: today, rooms },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (err) {
    console.error("[applications/rooms]", err);
    return NextResponse.json({ error: "Room lookup failed." }, { status: 500 });
  }
}
