import { createClient } from "@supabase/supabase-js";

export type EmailType =
  | "rent_reminder"
  | "rent_balance"
  | "room_change"
  | "cleaning_moveout"
  | "cleaning_reminder"
  | "cleaner_weekly"
  | "cleaner_update"
  | "lease_end"
  | "agreement"
  | "agreement_signed"
  | "application_invite"
  | "application_deposit"
  | "board"
  | "utility_charge"
  | "other_charge"
  | "late_fee"
  | "emergency_contact"
  | "move_out_notice"
  | "sales_kpi_alert"
  | "sales_kpi_waiting";

export const EMAIL_TYPE_LABELS: Record<EmailType, string> = {
  rent_reminder: "Rent reminder (monthly)",
  rent_balance: "Rent balance reminder",
  room_change: "Room change notice",
  cleaning_moveout: "Move-out cleaning",
  cleaning_reminder: "Cleaning reminder",
  cleaner_weekly: "Cleaner weekly schedule",
  cleaner_update: "Cleaner schedule update",
  lease_end: "Lease ending (45-day heads-up)",
  agreement: "Sublease agreement",
  agreement_signed: "Signed agreement copy",
  application_invite: "Application link",
  application_deposit: "Deposit request (after signing)",
  board: "Projects board notification",
  utility_charge: "Utility charge notice",
  other_charge: "Ledger charge notice",
  late_fee: "Late fee notice (charged / removed)",
  emergency_contact: "Emergency contact request",
  move_out_notice: "Move-out notice (day before)",
  sales_kpi_alert: "Sales KPIs: account gone quiet",
  sales_kpi_waiting: "Sales KPIs: people waiting for a reply",
};

/**
 * Records one outbound email in the email_log table. Uses the service role so
 * it works from any send path (cron, server action, route handler) regardless
 * of the caller's session. Best-effort: logging must never break sending, so
 * all failures are swallowed.
 */
export async function logEmail(entry: {
  type: EmailType;
  recipient: string;
  subject: string;
  status: "sent" | "failed";
  /** Which provider sent it. Only Resend sends count against the Resend cap. */
  channel?: "resend" | "gmail" | "outlook";
  error?: string | null;
  context?: string | null;
  resend_id?: string | null;
  /** Open-tracking pixel id embedded in the HTML (see email-tracking.ts). */
  track_id?: string | null;
  /** Provider attempts the send took (send-retry.ts). More than one adds
   *  "(after N attempts)" to the error of a failed row, or the context of a
   *  sent one — the row itself stays one per email, with the final outcome. */
  attempts?: number;
}): Promise<void> {
  try {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!url || !key) return;
    const sb = createClient(url, key, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const retried =
      entry.attempts && entry.attempts > 1 ? `(after ${entry.attempts} attempts)` : null;
    const noted = (s: string | null | undefined) =>
      retried ? (s ? `${s} ${retried}` : retried) : (s ?? null);
    await sb.from("email_log").insert({
      type: entry.type,
      recipient: entry.recipient,
      subject: entry.subject,
      status: entry.status,
      channel: entry.channel ?? "resend",
      error: entry.status === "failed" ? noted(entry.error) : (entry.error ?? null),
      context: entry.status === "sent" ? noted(entry.context) : (entry.context ?? null),
      resend_id: entry.resend_id ?? null,
      track_id: entry.track_id ?? null,
    });
  } catch {
    // Logging is best-effort and must never interfere with email delivery.
  }
}
