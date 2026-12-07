/**
 * POST /api/applications/complete: the website hands back a paid application
 * and the portal sends the agreement. Requires
 * `Authorization: Bearer $APPLICATIONS_API_KEY`.
 *
 * Two shapes:
 * - Invite: { token, full_name, email, phone, start_date, end_date,
 *   website_application_id }. Rent, deposit and room come from the invite;
 *   the agreement goes to the invite's email.
 * - NJ room picked on /apply-now: { room_id, full_name, ... } with no token.
 *   Rent is the room's total, the deposit one month's rent, and the
 *   agreement goes to the applicant's email (src/lib/application-rooms.ts).
 * Idempotent either way: a repeat call for the same application returns
 * { status: "already_sent" } and sends nothing.
 *
 * 200 sent | already_sent; 400 invalid_request | invalid_dates |
 * room_unavailable; 404 not_found; 410 expired | cancelled | used; 409
 * in_progress, 502 send_failed and 503 unavailable are worth retrying.
 */

import { NextResponse, type NextRequest } from "next/server";
import { requireBearer } from "@/lib/api-auth";
import { agreementsAdmin } from "@/lib/agreement-send";
import { completeInvite } from "@/lib/application-invites";
import { completeRoomApplication } from "@/lib/application-rooms";

export const dynamic = "force-dynamic";
// Generating the PDF and confirming the send can take a while.
export const maxDuration = 60;

export async function POST(req: NextRequest) {
  const denied = requireBearer(req, "APPLICATIONS_API_KEY");
  if (denied) return denied;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json(
      { ok: false, status: "invalid_request", error: "Body must be JSON." },
      { status: 400 },
    );
  }
  const isRoomApplication =
    body !== null &&
    typeof body === "object" &&
    "room_id" in body &&
    !("token" in body);
  const result = isRoomApplication
    ? await completeRoomApplication(agreementsAdmin(), body)
    : await completeInvite(agreementsAdmin(), body);
  return NextResponse.json(result.body, {
    status: result.httpStatus,
    headers: { "Cache-Control": "no-store" },
  });
}
