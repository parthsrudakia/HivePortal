import { logEmail } from "./email-log";
import { sendGmailMessage } from "./google-mail";
import { outlookConfigured, sendOutlookMessage } from "./graph-mail";
import { sendViaResend, type SendResult } from "./resend-quota";
import { formatDate, todayISO } from "./date";
import { addTrackingPixel, trackedPlainText } from "./email-tracking";
import type { CleanerCleaning } from "./cleaner-schedule";
import type { BalanceDetail } from "./balance-detail";

export type { SendResult };

// ----------------------------------------------------------------------------
// Cleaner weekly schedule digest + change notice. Both carry only a link to the
// cleaner's live schedule page (which holds the per-unit tenant/leaseholder/
// move-out details); the messages themselves stay short.
// ----------------------------------------------------------------------------

export type CleanerDigest = {
  cleanerName: string | null;
  weekStart: string; // ISO
  weekEnd: string; // ISO
  url: string;
  cleanings: CleanerCleaning[];
};

function weekRange(weekStart: string, weekEnd: string): string {
  return `${formatDate(weekStart)} – ${formatDate(weekEnd)}`;
}

/** Plain-text "schedule updated" notice (used verbatim by the SMS channel). */
export function cleanerUpdateText(d: CleanerDigest): string {
  const hi = d.cleanerName ? `Hi ${d.cleanerName.split(/\s+/)[0]},` : "Hi,";
  return [
    hi,
    "",
    `Your cleaning schedule for this week (${weekRange(d.weekStart, d.weekEnd)}) has been updated.`,
    "",
    `See the latest: ${d.url}`,
    "",
    "Thanks",
  ].join("\n");
}

function ctaButton(url: string, label: string): string {
  return `<a href="${url}" style="display:inline-block; background:#d4920b; color:#fefdfb; text-decoration:none; font-weight:600; font-size:15px; padding:12px 22px; border-radius:999px;">${label}</a>`;
}

/** Debounced "your schedule changed" notice — points to the live page. */
export async function sendCleanerScheduleUpdate(
  to: string,
  d: CleanerDigest,
): Promise<SendResult> {
  const subject = `Schedule updated — week of ${formatDate(d.weekStart)}`;
  const text = cleanerUpdateText(d);
  const html = `<div style="margin:0; padding:20px 12px; background:#f5f2ed; font-family:'DM Sans',Arial,Helvetica,sans-serif;">
  <div style="max-width:480px; margin:0 auto; background:#fefdfb; border:1px solid #e8e3db; border-radius:16px; overflow:hidden;">
    <div style="height:6px; background:#d4920b;"></div>
    <div style="padding:24px 20px;">
      <span style="display:inline-block; background:#fbeccc; color:#9a6f08; font-size:12px; font-weight:600; letter-spacing:0.04em; text-transform:uppercase; padding:4px 12px; border-radius:999px;">Updated</span>
      <h1 style="margin:14px 0 4px; font-size:22px; line-height:1.25; color:#1a1a18; font-weight:600;">Your schedule changed</h1>
      <p style="margin:0 0 18px; font-size:15px; color:#8a8378;">This week · ${weekRange(d.weekStart, d.weekEnd)}</p>
      <p style="margin:0 0 18px; font-size:15px; color:#1a1a18;">Your cleaning schedule for this week has been updated. Open the link below for the latest.</p>
      <div>${ctaButton(d.url, "View updated schedule")}</div>
    </div>
    <div style="padding:14px 20px; background:#f5f2ed; border-top:1px solid #e8e3db;">
      <p style="margin:0; font-size:12px; color:#8a8378;">Hive Portal · cleaning schedule update.</p>
    </div>
  </div>
</div>`;
  return sendViaResend(
    { to, from: resendFrom(), replyTo: process.env.RESEND_REPLY_TO, subject, text, html },
    { type: "cleaner_update", context: d.cleanerName ?? to },
  );
}

function resendFrom() {
  return process.env.RESEND_FROM || "onboarding@resend.dev";
}

const REMINDER_SUBJECT = "Rent Reminder";

// Exported so the SMS channel sends the exact same general-reminder copy.
export const REMINDER_TEXT = `Hi,

This is a friendly reminder that your rent is due. Please submit payment by the 5th of this month to avoid a $50 late fee. Please ignore if already paid.

Thanks`;

// Balance-reminder body — identical wording to the Gmail send, reused by the
// SMS channel so texts match emails. Once this month's late fee is already on
// the account, "avoid a late fee" would be a false promise — the wording
// flips to say the fee is included in the balance. After the 5th (ET) the
// "avoid a late fee" warning is dropped too — the reminder just asks for payment.
export function warnsOfLateFee(today: string = todayISO()): boolean {
  return Number(today.slice(8, 10)) <= 5;
}

/** "Hi Aviral," from a full name; plain "Hi," when there's no name. */
export function greeting(fullName?: string | null): string {
  const first = fullName?.trim().split(/\s+/)[0];
  return first ? `Hi ${first},` : "Hi,";
}

export function balanceReminderText(
  amountDue: number,
  monthLabel: string,
  lateFeeCharged = false,
  /** Texts greet the tenant by first name; the Gmail email passes none. */
  tenantName?: string | null,
  /** A former tenant settling up: no "rent" framing and no late-fee warning. */
  movedOut = false,
): string {
  const amount = `$${amountDue.toLocaleString(undefined, { maximumFractionDigits: 2 })}`;
  const hi = greeting(tenantName);
  if (movedOut)
    return `${hi}

My records show an outstanding balance of ${amount} on your account from your stay with us. Please submit payment as soon as possible. If you've already paid, let me know.

Thanks`;
  const avoid = warnsOfLateFee() ? " to avoid a $50 late fee" : "";
  return lateFeeCharged
    ? `${hi}

My records show an outstanding rent balance of ${amount} on your account, which includes a $50 late fee that has been applied. Please submit payment as soon as possible. If you've already paid, let me know.

Thanks`
    : `${hi}

My records show an outstanding rent balance of ${amount} on your account. Please submit payment as soon as possible${avoid}. If you've already paid, let me know.

Thanks`;
}

const REMINDER_HTML = `<div style="font-family: 'DM Sans', Arial, sans-serif; color:#1a1a18; max-width:560px; line-height:1.5;">
  <p>Hi,</p>
  <p>This is a friendly reminder that your rent is due. Please submit payment by the <strong>5th of this month</strong> to avoid a <strong>$50 late fee</strong>. Please ignore if already paid.</p>
  <p>Thanks</p>
</div>`;

// Plain, unbranded cover message for the Gmail (New York, no-letterhead) draft.
// Deliberately no Hive mention and no HTML — kept as simple as possible.
export function gmailAgreementBody(opts: {
  tenantName: string;
  signUrl: string;
  /** Optional extra paragraph shown before the signing link. */
  note?: string;
}): {
  subject: string;
  text: string;
} {
  const name = opts.tenantName.trim() || "there";
  const note = opts.note?.trim() ? `${opts.note.trim()}\n\n` : "";
  return {
    subject: "Agreement",
    text: `Hello ${name},

${note}Your agreement is attached. You can review and sign it online here — the link works for 48 hours:

${opts.signUrl}

Once you sign, you'll automatically get a copy of the signed agreement by email.`,
  };
}

// Operator-entered names land inside HTML bodies; neutralize markup so a
// stray "<" (or a pasted rich-text fragment) can't break or script the email.
function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

// Branded cover message for the Outlook (non-NY, with-letterhead) send. The PDF
// is attached separately; this is just the cover message.
export function agreementEmailTemplate(opts: {
  tenantName: string;
  signUrl: string;
  /** Optional extra paragraph shown before the signing link. */
  note?: string;
}): {
  subject: string;
  text: string;
  html: string;
} {
  const firstName = opts.tenantName.trim().split(/\s+/)[0] || "there";
  const note = opts.note?.trim() ?? "";
  const subject = "Your Hive agreement";
  const text = `Hi ${firstName},

${note ? `${note}\n\n` : ""}Welcome to Hive! Your agreement is attached. You can review and sign it online here — the link works for 48 hours:

${opts.signUrl}

Once you sign, you'll automatically get a copy of the signed agreement by email. Reply to this email if you have any questions.

Looking forward to having you with us.

Best,
Vineet
Hive`;
  const html = `<div style="margin:0; padding:20px 12px; background:#f5f2ed; font-family:'DM Sans',Arial,Helvetica,sans-serif;">
  <div style="max-width:480px; margin:0 auto; background:#fefdfb; border:1px solid #e8e3db; border-radius:16px; overflow:hidden;">
    <div style="height:6px; background:#d4920b;"></div>
    <div style="padding:24px 20px; color:#1a1a18; line-height:1.55; font-size:15px;">
      <p style="margin:0 0 14px;">Hi ${escapeHtml(firstName)},</p>
      ${note ? `<p style="margin:0 0 14px;">${escapeHtml(note)}</p>` : ""}
      <p style="margin:0 0 14px;">Welcome to Hive! Your agreement is attached. Review it, then sign it online — it only takes a minute.</p>
      <div style="margin:0 0 14px;">${ctaButton(opts.signUrl, "Review & sign agreement")}</div>
      <p style="margin:0 0 14px; font-size:13px; color:#8a8378;">The signing link is valid for 48 hours. Once you sign, a copy of the signed agreement will be emailed to you.</p>
      <p style="margin:0 0 14px;">Reply to this email if you have any questions. Looking forward to having you with us.</p>
      <p style="margin:18px 0 0;">Best,<br/>Vineet<br/><span style="color:#8a8378;">Hive</span></p>
    </div>
  </div>
</div>`;
  return { subject, text, html };
}

// Cover messages for the automatic "here's your signed copy" send after the
// tenant signs on /sign/[token]. Same channel split as the original send.

/** NY variant: personal Gmail, plain text, no Hive mention. */
export function gmailSignedAgreementBody(opts: { tenantName: string }): {
  subject: string;
  text: string;
} {
  const name = opts.tenantName.trim() || "there";
  return {
    subject: "Signed agreement",
    text: `Hello ${name},

Thanks for signing! Your signed agreement is attached — keep it for your records.`,
  };
}

/** Non-NY variant: branded card sent from the Outlook work account. */
export function signedAgreementEmailTemplate(opts: { tenantName: string }): {
  subject: string;
  text: string;
  html: string;
} {
  const firstName = opts.tenantName.trim().split(/\s+/)[0] || "there";
  const subject = "Your signed Hive agreement";
  const text = `Hi ${firstName},

Thanks for signing! Your signed agreement is attached — keep it for your records.

Welcome to Hive — we're looking forward to having you with us.

Best,
Vineet
Hive`;
  const html = `<div style="margin:0; padding:20px 12px; background:#f5f2ed; font-family:'DM Sans',Arial,Helvetica,sans-serif;">
  <div style="max-width:480px; margin:0 auto; background:#fefdfb; border:1px solid #e8e3db; border-radius:16px; overflow:hidden;">
    <div style="height:6px; background:#d4920b;"></div>
    <div style="padding:24px 20px; color:#1a1a18; line-height:1.55; font-size:15px;">
      <span style="display:inline-block; background:#fbeccc; color:#9a6f08; font-size:12px; font-weight:600; letter-spacing:0.04em; text-transform:uppercase; padding:4px 12px; border-radius:999px;">Signed</span>
      <p style="margin:14px 0 14px;">Hi ${escapeHtml(firstName)},</p>
      <p style="margin:0 0 14px;">Thanks for signing! Your signed agreement is attached &mdash; keep it for your records.</p>
      <p style="margin:0 0 14px;">Welcome to Hive &mdash; we&rsquo;re looking forward to having you with us.</p>
      <p style="margin:18px 0 0;">Best,<br/>Vineet<br/><span style="color:#8a8378;">Hive</span></p>
    </div>
  </div>
</div>`;
  return { subject, text, html };
}

// Application invite: the applicant's link to apply for a room on hiveny.com.
// Branded, from the Outlook work account (New York units don't get invites).
export function applicationInviteEmailTemplate(opts: {
  applicantName: string | null;
  /** "Room 3", never the street address or unit number. */
  roomLabel: string;
  neighborhood: string | null;
  /** Formatted monthly rent, e.g. "$1,850". */
  rent: string;
  url: string;
}): {
  subject: string;
  text: string;
  html: string;
} {
  const firstName = opts.applicantName?.trim().split(/\s+/)[0] || "there";
  const place = opts.neighborhood?.trim()
    ? `${opts.roomLabel} in ${opts.neighborhood.trim()}`
    : opts.roomLabel;
  const subject = "Your Hive application link";
  const text = `Hi ${firstName},

Here is your link to apply for ${place}. The rent is ${opts.rent} a month.

${opts.url}

The application asks for your details, your lease dates and a photo ID, plus the application fee. The link works for 14 days. Once you've applied, we'll email you the agreement to sign.

Reply to this email if you have any questions.

Best,
Vineet
Hive`;
  const html = `<div style="margin:0; padding:20px 12px; background:#f5f2ed; font-family:'DM Sans',Arial,Helvetica,sans-serif;">
  <div style="max-width:480px; margin:0 auto; background:#fefdfb; border:1px solid #e8e3db; border-radius:16px; overflow:hidden;">
    <div style="height:6px; background:#d4920b;"></div>
    <div style="padding:24px 20px; color:#1a1a18; line-height:1.55; font-size:15px;">
      <p style="margin:0 0 14px;">Hi ${escapeHtml(firstName)},</p>
      <p style="margin:0 0 14px;">Here is your link to apply for ${escapeHtml(place)}. The rent is ${escapeHtml(opts.rent)} a month.</p>
      <div style="margin:0 0 14px;">${ctaButton(opts.url, "Apply for the room")}</div>
      <p style="margin:0 0 14px; font-size:13px; color:#8a8378;">The application asks for your details, your lease dates and a photo ID, plus the application fee. The link works for 14 days.</p>
      <p style="margin:0 0 14px;">Once you&rsquo;ve applied, we&rsquo;ll email you the agreement to sign. Reply to this email if you have any questions.</p>
      <p style="margin:18px 0 0;">Best,<br/>Vineet<br/><span style="color:#8a8378;">Hive</span></p>
    </div>
  </div>
</div>`;
  return { subject, text, html };
}

// After an invited applicant signs: ask for the security deposit to hold the
// room. Sent once, from the same mailbox the agreement went from. No amount:
// the agreement has it (Vinny, 12 Dec 2026: just say security deposit).
export function depositRequestEmailTemplate(opts: { tenantName: string }): {
  subject: string;
  text: string;
  html: string;
} {
  const firstName = opts.tenantName.trim().split(/\s+/)[0] || "there";
  const subject = "Reserve your room";
  const zelle = "Vineet.Dutta@hiveNY.com";
  const message = `Thanks for signing. To reserve the room and take it off the market, please send your security deposit by Zelle to ${zelle}. If you don't use Zelle, reach out to discuss other payment options.`;
  // The Zelle address is a link, so it's one tap to copy (Parth, 14 Dec 2026).
  const htmlMessage = escapeHtml(message).replace(
    escapeHtml(zelle),
    `<a href="mailto:${zelle}" style="color:#b7791f; font-weight:600; text-decoration:underline;">${zelle}</a>`,
  );
  const text = `Hi ${firstName},

${message}

Best,
Vineet
Hive`;
  const html = `<div style="margin:0; padding:20px 12px; background:#f5f2ed; font-family:'DM Sans',Arial,Helvetica,sans-serif;">
  <div style="max-width:480px; margin:0 auto; background:#fefdfb; border:1px solid #e8e3db; border-radius:16px; overflow:hidden;">
    <div style="height:6px; background:#d4920b;"></div>
    <div style="padding:24px 20px; color:#1a1a18; line-height:1.55; font-size:15px;">
      <p style="margin:0 0 14px;">Hi ${escapeHtml(firstName)},</p>
      <p style="margin:0 0 14px;">${htmlMessage}</p>
      <p style="margin:18px 0 0;">Best,<br/>Vineet<br/><span style="color:#8a8378;">Hive</span></p>
    </div>
  </div>
</div>`;
  return { subject, text, html };
}

// Plain, unbranded cover message for emailing the public inventory "Shareable
// Sheet". The .xlsx is attached separately; this is just the cover note. Sent
// from the personal Gmail, so NO Hive branding or name anywhere — plain text
// only, no HTML.
export function inventorySheetEmailTemplate(opts: { roomCount: number }): {
  subject: string;
  text: string;
} {
  const n = opts.roomCount;
  const roomsLabel = `${n} room${n === 1 ? "" : "s"}`;
  const subject = "Current room availability";
  const text = `Hi,

Attached is the current list of available rooms (${roomsLabel}), including neighborhood, pricing, availability and amenities. Reply to this email if anything looks like a fit and we'll set up a viewing.

Best,
Vineet`;
  return { subject, text };
}

// ----------------------------------------------------------------------------
// Bulk BCC rent reminders. The general monthly reminder carries no per-tenant
// detail (no name, no amount), so instead of one email per tenant we send a
// single BCC blast per channel — one Resend email for non-NY tenants, one Gmail
// email for NY. Recipients go in BCC so they never see each other. Providers
// cap recipients per message, so the lists are chunked; at current roster size
// each channel is a single send.
// ----------------------------------------------------------------------------

/** Aggregate outcome of a bulk send, counted by recipient. */
export type BulkSendResult = {
  attempted: number;
  sent: number; // recipients whose chunk went out immediately
  queued: number; // recipients whose chunk was parked over the Resend cap
  failed: number; // recipients whose chunk errored
  errors: string[];
};

// Resend caps a single send at 50 recipients (to+cc+bcc); Gmail SMTP tolerates
// ~100 per message. Stay comfortably under both.
const RESEND_BCC_CHUNK = 50;
const GMAIL_BCC_CHUNK = 90;

function chunk<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

/** One Resend email per ≤50-recipient chunk, tenants in BCC (non-NY roster). */
export async function sendRentReminderBulk(
  recipients: string[],
): Promise<BulkSendResult> {
  const res: BulkSendResult = {
    attempted: recipients.length,
    sent: 0,
    queued: 0,
    failed: 0,
    errors: [],
  };
  for (const group of chunk(recipients, RESEND_BCC_CHUNK)) {
    const r = await sendViaResend(
      {
        to: resendFrom(), // visible recipient is us; tenants are hidden in bcc
        bcc: group,
        from: resendFrom(),
        replyTo: process.env.RESEND_REPLY_TO,
        subject: REMINDER_SUBJECT,
        text: REMINDER_TEXT,
        html: REMINDER_HTML,
      },
      { type: "rent_reminder" },
    );
    if (!r.ok) {
      res.failed += group.length;
      res.errors.push(r.error);
    } else if ("queued" in r) {
      res.queued += group.length;
    } else {
      res.sent += group.length;
    }
  }
  return res;
}

// Branded general-reminder card for the Outlook (work account, non-NY) blast —
// same visual system as the balance-reminder card.
const REMINDER_HTML_BRANDED = `<div style="margin:0; padding:20px 12px; background:#f5f2ed; font-family:'DM Sans',Arial,Helvetica,sans-serif;">
  <div style="max-width:480px; margin:0 auto; background:#fefdfb; border:1px solid #e8e3db; border-radius:16px; overflow:hidden;">
    <div style="height:6px; background:#d4920b;"></div>
    <div style="padding:24px 20px;">
      <h1 style="margin:0 0 4px; font-size:22px; line-height:1.25; color:#1a1a18; font-weight:600;">Rent reminder</h1>
      <p style="margin:16px 0 0; font-size:15px; color:#1a1a18; line-height:1.5;">This is a friendly reminder that your rent is due. Please submit payment by the <strong>5th of this month</strong> to avoid a <strong>$50 late fee</strong>. Please ignore if already paid.</p>
      <p style="margin:16px 0 0; font-size:15px; color:#1a1a18;">Thanks</p>
    </div>
  </div>
</div>`;

const OUTLOOK_BCC_CHUNK = 90;

/** One Outlook email per ≤90-recipient chunk, non-NY tenants in BCC. Branded
 *  card, sent from the work account. Falls back to the Resend blast when the
 *  Outlook mailbox isn't configured. */
export async function sendRentReminderOutlookBulk(
  recipients: string[],
): Promise<BulkSendResult> {
  if (!outlookConfigured()) return sendRentReminderBulk(recipients);
  const res: BulkSendResult = {
    attempted: recipients.length,
    sent: 0,
    queued: 0,
    failed: 0,
    errors: [],
  };
  for (const group of chunk(recipients, OUTLOOK_BCC_CHUNK)) {
    // One BCC email per chunk: its opens can't say which recipient opened.
    const tracked = addTrackingPixel(REMINDER_HTML_BRANDED);
    const result = await sendOutlookMessage({
      to: "",
      bcc: group,
      subject: REMINDER_SUBJECT,
      text: REMINDER_TEXT,
      html: tracked.html,
    });
    await logEmail({
      type: "rent_reminder",
      recipient: group.join(", "),
      subject: REMINDER_SUBJECT,
      context: "outlook_bulk",
      channel: "outlook",
      status: result.ok ? "sent" : "failed",
      error: result.ok ? null : result.error,
      resend_id: null,
      track_id: result.ok ? tracked.trackId : null,
      attempts: result.attempts,
    });
    if (!result.ok) {
      res.failed += group.length;
      res.errors.push(result.error);
    } else {
      res.sent += group.length;
    }
  }
  return res;
}

// ----- New York variants -----
// New York tenants get personal, unbranded correspondence: sent from Vineet's
// personal Gmail (From "Vineet", no Hive mention). They read as plain text:
// the HTML part is the same text, unstyled, plus an open pixel served from the
// neutral SIGN_ORIGIN host (see trackedPlainText in email-tracking.ts).
// The reminder copy below is intentionally identical to the Resend versions,
// which already carry no branding; only the channel and format differ.

/** One Gmail email per ≤90-recipient chunk, NY tenants in BCC. Unbranded, from
 *  "Vineet", `to` the account itself. Each chunk logs one email_log row. */
export async function sendRentReminderGmailBulk(
  recipients: string[],
): Promise<BulkSendResult> {
  const res: BulkSendResult = {
    attempted: recipients.length,
    sent: 0,
    queued: 0,
    failed: 0,
    errors: [],
  };
  for (const group of chunk(recipients, GMAIL_BCC_CHUNK)) {
    // Looks plain-text; the HTML twin carries the open pixel (one BCC email
    // per chunk, so an open can't say which recipient opened).
    const tracked = trackedPlainText(REMINDER_TEXT);
    const result = await sendGmailMessage({
      to: process.env.GMAIL_USER ?? "",
      bcc: group,
      subject: REMINDER_SUBJECT,
      text: REMINDER_TEXT,
      html: tracked.html,
    });
    await logEmail({
      type: "rent_reminder",
      recipient: group.join(", "),
      subject: REMINDER_SUBJECT,
      context: "new_york_gmail",
      channel: "gmail",
      status: result.ok ? "sent" : "failed",
      error: result.ok ? null : result.error,
      resend_id: result.ok ? result.id || null : null,
      track_id: result.ok ? tracked.trackId : null,
      attempts: result.attempts,
    });
    if (!result.ok) {
      res.failed += group.length;
      res.errors.push(result.error);
    } else {
      res.sent += group.length;
    }
  }
  return res;
}

// ----------------------------------------------------------------------------
// Balance-reminder breakdown — the "mini ledger". Every line of the tenant's
// open balance (built by buildBalanceDetail) rendered for email, plus signed
// links to any utility statement behind an overcharge in that window. The SMS
// channel deliberately stays on the short balanceReminderText copy.
// ----------------------------------------------------------------------------

// Ledger lines are cent-precision; show cents only when they exist.
function fmtLedgerAmount(n: number): string {
  const hasCents = Math.round(n * 100) % 100 !== 0;
  return `$${n.toLocaleString(undefined, {
    minimumFractionDigits: hasCents ? 2 : 0,
    maximumFractionDigits: 2,
  })}`;
}

/** Plain-text breakdown, shared by the Resend text part and the Gmail body. */
function balanceBreakdownText(detail: BalanceDetail, amountDue: number): string {
  const lines: string[] = ["Here's what makes up this balance:", ""];
  if (detail.broughtForward !== null) {
    lines.push(`  Balance brought forward: ${fmtLedgerAmount(detail.broughtForward)}`);
  }
  for (const l of detail.lines) {
    const amount =
      l.charge > 0
        ? fmtLedgerAmount(l.charge)
        : `-${fmtLedgerAmount(l.payment)}`;
    lines.push(`  ${formatDate(l.date)}  ${l.description}: ${amount}`);
  }
  lines.push(`  Total due: ${fmtLedgerAmount(amountDue)}`);
  if (detail.utilityLinks.length > 0) {
    lines.push("");
    lines.push(
      detail.utilityLinks.length === 1
        ? "This balance includes a utility charge — the statement is here:"
        : "This balance includes utility charges — the statements are here:",
    );
    for (const u of detail.utilityLinks) lines.push(`  ${u.label}: ${u.url}`);
  }
  return lines.join("\n");
}

/** Branded HTML breakdown table + statement links for the Resend send. */
function balanceBreakdownHtml(detail: BalanceDetail, amountDue: number): string {
  const row = (date: string, desc: string, amount: string, color: string) =>
    `<tr>
      <td style="padding:7px 0; font-size:13px; color:#8a8378; white-space:nowrap; vertical-align:top;">${date}</td>
      <td style="padding:7px 10px; font-size:14px; color:#1a1a18;">${escapeHtml(desc)}</td>
      <td style="padding:7px 0; font-size:14px; color:${color}; text-align:right; white-space:nowrap; vertical-align:top;">${amount}</td>
    </tr>`;

  const rows: string[] = [];
  if (detail.broughtForward !== null) {
    rows.push(
      row("", "Balance brought forward", fmtLedgerAmount(detail.broughtForward), "#1a1a18"),
    );
  }
  for (const l of detail.lines) {
    rows.push(
      l.charge > 0
        ? row(formatDate(l.date), l.description, fmtLedgerAmount(l.charge), "#1a1a18")
        : row(formatDate(l.date), l.description, `−${fmtLedgerAmount(l.payment)}`, "#1e7d3c"),
    );
  }

  const links =
    detail.utilityLinks.length > 0
      ? `<p style="margin:16px 0 0; font-size:14px; color:#1a1a18; line-height:1.5;">
          ${detail.utilityLinks.length === 1 ? "This balance includes a utility charge — you can view the statement here:" : "This balance includes utility charges — you can view the statements here:"}
        </p>
        ${detail.utilityLinks
          .map(
            (u) =>
              `<p style="margin:8px 0 0;"><a href="${u.url}" style="font-size:14px; color:#9a6f08; font-weight:600;">${escapeHtml(u.label)} →</a></p>`,
          )
          .join("")}`
      : "";

  return `<div style="margin:20px 0 0;">
    <p style="margin:0 0 8px; font-size:12px; text-transform:uppercase; letter-spacing:0.06em; color:#8a8378;">What this balance covers</p>
    <table role="presentation" cellpadding="0" cellspacing="0" style="width:100%; border-collapse:collapse; border-top:1px solid #e8e3db;">
      ${rows.join("")}
      <tr>
        <td style="padding:9px 0 0; border-top:1px solid #e8e3db;"></td>
        <td style="padding:9px 10px 0; border-top:1px solid #e8e3db; font-size:14px; font-weight:600; color:#1a1a18;">Total due</td>
        <td style="padding:9px 0 0; border-top:1px solid #e8e3db; font-size:14px; font-weight:600; color:#1a1a18; text-align:right;">${fmtLedgerAmount(amountDue)}</td>
      </tr>
    </table>
    ${links}
  </div>`;
}

/** The NY (personal Gmail, unbranded, plain-text) balance-reminder body. */
export function balanceReminderGmailEmail(
  amountDue: number,
  monthLabel: string,
  detail?: BalanceDetail,
  lateFeeCharged = false,
  tenantName?: string | null,
  movedOut = false,
): { subject: string; text: string } {
  const subject = movedOut
    ? "Outstanding balance on your account"
    : `Rent balance due — ${monthLabel}`;
  const amount = `$${amountDue.toLocaleString(undefined, { maximumFractionDigits: 2 })}`;
  const closing = movedOut
    ? "Please submit payment as soon as possible. If you've already paid, let me know."
    : lateFeeCharged
      ? "A $50 late fee has already been applied to your account and is included in the balance above. Please submit payment as soon as possible. If you've already paid, let me know."
      : `Please submit payment as soon as possible${warnsOfLateFee() ? " to avoid a $50 late fee" : ""}. If you've already paid, let me know.`;
  const text = detail
    ? `${greeting(tenantName)}

My records show an outstanding balance of ${amount} on your account.

${balanceBreakdownText(detail, amountDue)}

${closing}

Thanks`
    : balanceReminderText(amountDue, monthLabel, lateFeeCharged, tenantName, movedOut);
  return { subject, text };
}

export async function sendBalanceReminderGmail(
  to: string,
  amountDue: number,
  monthLabel: string,
  detail?: BalanceDetail,
  lateFeeCharged = false,
  tenantName?: string | null,
  movedOut = false,
): Promise<SendResult> {
  const { subject, text } = balanceReminderGmailEmail(
    amountDue,
    monthLabel,
    detail,
    lateFeeCharged,
    tenantName,
    movedOut,
  );
  const tracked = trackedPlainText(text);
  const result = await sendGmailMessage({ to, subject, text, html: tracked.html });
  await logEmail({
    type: "rent_balance",
    recipient: to,
    subject,
    context: `${monthLabel} · new_york_gmail`,
    channel: "gmail",
    status: result.ok ? "sent" : "failed",
    error: result.ok ? null : result.error,
    resend_id: result.ok ? result.id || null : null,
    track_id: result.ok ? tracked.trackId : null,
    attempts: result.attempts,
  });
  return result;
}

// ----------------------------------------------------------------------------
// Utility-charge notice: sent to a tenant the moment their share of a unit's
// over-allowance utility bill is posted to their ledger, asking them to add
// it to next month's rent. Branded via Resend for non-NY; plain unbranded
// Gmail for NY.
// ----------------------------------------------------------------------------

export type UtilityChargeNotice = {
  /** Their share, e.g. 43.75 */
  amount: number;
  /** e.g. "June 2026 · electric (ConEd)" */
  period: string;
  unitLabel: string;
  /** The rent month to include it with, e.g. "August" */
  nextMonthLabel: string;
  /**
   * The tenant moves out before that rent month, so there is no next rent
   * payment to add it to: ask them to send it now.
   */
  payNow?: boolean;
  /** Signed link to the original bill statement, when available. */
  statementUrl: string | null;
};

function utilityChargeSubject(n: UtilityChargeNotice): string {
  return n.payNow
    ? "Utility charge — please send it now"
    : `Utility charge — please include with your ${n.nextMonthLabel} rent`;
}

function utilityChargeText(n: UtilityChargeNotice, signoff: string): string {
  const amount = `$${n.amount.toLocaleString(undefined, { maximumFractionDigits: 2 })}`;
  return `Hi,

Your unit's utility usage went over the monthly allowance, and your share of the bill comes to ${amount}* (${n.period}, ${n.unitLabel}). This has been added to your account.

${
    n.payNow
      ? "Since you are moving out, please send it now."
      : `Please include it with your ${n.nextMonthLabel} rent payment.`
  }${
    n.statementUrl ? `\n\nYou can see the bill here: ${n.statementUrl}` : ""
  }

* The utility overage is divided among the tenants with AC in their room.

${signoff}`;
}

/** The same notice as a text: no statement link, no sign-off name. */
export function utilityChargeSmsText(n: UtilityChargeNotice): string {
  const amount = `$${n.amount.toLocaleString(undefined, { maximumFractionDigits: 2 })}`;
  return `Hi, your unit's utility usage went over the monthly allowance and your share of the bill is ${amount} (${n.period}). It has been added to your account. ${
    n.payNow
      ? "Since you are moving out, please send it now."
      : `Please include it with your ${n.nextMonthLabel} rent payment.`
  } Thanks`;
}

export async function sendUtilityChargeNotice(
  to: string,
  n: UtilityChargeNotice,
): Promise<SendResult> {
  const amount = `$${n.amount.toLocaleString(undefined, { maximumFractionDigits: 2 })}`;
  const subject = utilityChargeSubject(n);
  const text = utilityChargeText(n, "Thanks");
  const html = `<div style="margin:0; padding:20px 12px; background:#f5f2ed; font-family:'DM Sans',Arial,Helvetica,sans-serif;">
  <div style="max-width:480px; margin:0 auto; background:#fefdfb; border:1px solid #e8e3db; border-radius:16px; overflow:hidden;">
    <div style="height:6px; background:#d4920b;"></div>
    <div style="padding:24px 20px;">
      <h1 style="margin:0 0 4px; font-size:22px; line-height:1.25; color:#1a1a18; font-weight:600;">Utility charge</h1>
      <p style="margin:0; font-size:15px; color:#8a8378;">${escapeHtml(n.period)} · ${escapeHtml(n.unitLabel)}</p>
      <div style="margin:20px 0; background:#f5f2ed; border-radius:12px; padding:16px 18px;">
        <p style="margin:0; font-size:12px; text-transform:uppercase; letter-spacing:0.06em; color:#8a8378;">Your share</p>
        <p style="margin:4px 0 0; font-size:24px; font-weight:600; color:#1a1a18;">${amount}*</p>
      </div>
      <p style="margin:0; font-size:15px; color:#1a1a18; line-height:1.5;">Your unit&rsquo;s utility usage went over the monthly allowance, and this is your share of the bill. It has been added to your account &mdash; ${
        n.payNow
          ? "since you are moving out, please <strong>send it now</strong>"
          : `please include it with your <strong>${escapeHtml(n.nextMonthLabel)} rent payment</strong>`
      }.</p>
      ${n.statementUrl ? `<p style="margin:16px 0 0;"><a href="${n.statementUrl}" style="font-size:14px; color:#9a6f08; font-weight:600;">View the bill statement →</a></p>` : ""}
      <p style="margin:16px 0 0; font-size:13px; color:#8a8378;">* The utility overage is divided among the tenants with AC in their room.</p>
      <p style="margin:16px 0 0; font-size:15px; color:#1a1a18;">Thanks</p>
    </div>
  </div>
</div>`;
  return sendViaResend(
    { to, from: resendFrom(), replyTo: process.env.RESEND_REPLY_TO, subject, text, html },
    { type: "utility_charge", context: `${n.unitLabel} · ${n.period}` },
  );
}

export async function sendUtilityChargeNoticeGmail(
  to: string,
  n: UtilityChargeNotice,
): Promise<SendResult> {
  const subject = utilityChargeSubject(n);
  const text = utilityChargeText(n, "Thanks");
  const tracked = trackedPlainText(text);
  const result = await sendGmailMessage({ to, subject, text, html: tracked.html });
  await logEmail({
    type: "utility_charge",
    recipient: to,
    subject,
    context: `${n.unitLabel} · ${n.period} · new_york_gmail`,
    channel: "gmail",
    status: result.ok ? "sent" : "failed",
    error: result.ok ? null : result.error,
    resend_id: result.ok ? result.id || null : null,
    track_id: result.ok ? tracked.trackId : null,
    attempts: result.attempts,
  });
  return result;
}

// ----------------------------------------------------------------------------
// Other-charge notice: sent to a tenant the moment an ad-hoc "Other" charge
// (penalty, replacement key, damage, ...) is posted to their ledger, asking
// them to include it with a rent payment. Which month is the caller's call:
// this month if nothing has been paid yet, otherwise next month. Branded via
// Resend for non-NY; plain unbranded Gmail for NY.
// ----------------------------------------------------------------------------

export type OtherChargeNotice = {
  amount: number;
  /** The operator's description, shown verbatim. */
  description: string;
  /** ISO date the charge was posted for (YYYY-MM-DD). */
  chargedOn: string;
  unitLabel: string;
  /** The rent month to include it with, e.g. "September" */
  rentMonthLabel: string;
};

function otherChargeText(n: OtherChargeNotice, signoff: string): string {
  const amount = `$${n.amount.toLocaleString(undefined, { maximumFractionDigits: 2 })}`;
  return `Hi,

A charge of ${amount} has been added to your account for the following:

  ${n.description} (${formatDate(n.chargedOn)} · ${n.unitLabel})

Please include it with your ${n.rentMonthLabel} rent payment. If you have any questions about this charge, just reply to this email.

${signoff}`;
}

export async function sendOtherChargeNotice(
  to: string,
  n: OtherChargeNotice,
): Promise<SendResult> {
  const amount = `$${n.amount.toLocaleString(undefined, { maximumFractionDigits: 2 })}`;
  const subject = `New charge on your account — please include with your ${n.rentMonthLabel} rent`;
  const text = otherChargeText(n, "Thanks");
  const html = `<div style="margin:0; padding:20px 12px; background:#f5f2ed; font-family:'DM Sans',Arial,Helvetica,sans-serif;">
  <div style="max-width:480px; margin:0 auto; background:#fefdfb; border:1px solid #e8e3db; border-radius:16px; overflow:hidden;">
    <div style="height:6px; background:#d4920b;"></div>
    <div style="padding:24px 20px;">
      <h1 style="margin:0 0 4px; font-size:22px; line-height:1.25; color:#1a1a18; font-weight:600;">New charge</h1>
      <p style="margin:0; font-size:15px; color:#8a8378;">${escapeHtml(formatDate(n.chargedOn))} · ${escapeHtml(n.unitLabel)}</p>
      <div style="margin:20px 0; background:#f5f2ed; border-radius:12px; padding:16px 18px;">
        <p style="margin:0; font-size:12px; text-transform:uppercase; letter-spacing:0.06em; color:#8a8378;">Amount</p>
        <p style="margin:4px 0 0; font-size:24px; font-weight:600; color:#1a1a18;">${amount}</p>
        <p style="margin:14px 0 0; font-size:12px; text-transform:uppercase; letter-spacing:0.06em; color:#8a8378;">For</p>
        <p style="margin:4px 0 0; font-size:15px; color:#1a1a18; line-height:1.5;">${escapeHtml(n.description)}</p>
      </div>
      <p style="margin:0; font-size:15px; color:#1a1a18; line-height:1.5;">This has been added to your account &mdash; please include it with your <strong>${escapeHtml(n.rentMonthLabel)} rent payment</strong>.</p>
      <p style="margin:16px 0 0; font-size:13px; color:#8a8378;">Questions about this charge? Reply to this email.</p>
      <p style="margin:16px 0 0; font-size:15px; color:#1a1a18;">Thanks</p>
    </div>
  </div>
</div>`;
  return sendViaResend(
    { to, from: resendFrom(), replyTo: process.env.RESEND_REPLY_TO, subject, text, html },
    { type: "other_charge", context: `${n.unitLabel} · ${n.description}` },
  );
}

export async function sendOtherChargeNoticeGmail(
  to: string,
  n: OtherChargeNotice,
): Promise<SendResult> {
  const subject = `New charge on your account — please include with your ${n.rentMonthLabel} rent`;
  const text = otherChargeText(n, "Thanks");
  const tracked = trackedPlainText(text);
  const result = await sendGmailMessage({ to, subject, text, html: tracked.html });
  await logEmail({
    type: "other_charge",
    recipient: to,
    subject,
    context: `${n.unitLabel} · ${n.description} · new_york_gmail`,
    channel: "gmail",
    status: result.ok ? "sent" : "failed",
    error: result.ok ? null : result.error,
    resend_id: result.ok ? result.id || null : null,
    track_id: result.ok ? tracked.trackId : null,
    attempts: result.attempts,
  });
  return result;
}

// ----------------------------------------------------------------------------
// Late-fee notices: one when a late fee is charged (automatic monthly run or
// added by hand) and one when a late fee the tenant was told about is removed.
// Email and text both (see charge-notices.ts). Branded via Resend and signed
// by Parth for non-NY; plain unbranded Gmail for NY.
// ----------------------------------------------------------------------------

export type LateFeeNotice = {
  event: "charged" | "removed";
  amount: number;
  /** The month the fee is for, e.g. "December". */
  monthLabel: string;
  unitLabel: string;
  /** Tenant's full name, for the greeting. */
  tenantName?: string | null;
};

function lateFeeAmount(n: LateFeeNotice): string {
  return `$${n.amount.toLocaleString(undefined, { maximumFractionDigits: 2 })}`;
}

function lateFeeSubject(n: LateFeeNotice): string {
  return n.event === "charged"
    ? "Late fee added to your account"
    : "Late fee removed from your account";
}

/** The two sentences of the notice, shared by the email and the text. */
function lateFeeLines(n: LateFeeNotice): [string, string] {
  const amount = lateFeeAmount(n);
  return n.event === "charged"
    ? [
        `A ${amount} late fee for ${n.monthLabel} has been added to your account because payment was not received on time.`,
        "Please send your outstanding balance, including this fee, as soon as possible. If you've already paid, let us know.",
      ]
    : [
        `The ${amount} late fee for ${n.monthLabel} has been removed from your account.`,
        "You do not need to pay it. If you already paid it, it stays on your account as a credit toward your next payment.",
      ];
}

function lateFeeText(n: LateFeeNotice, signoff: string): string {
  const [first, second] = lateFeeLines(n);
  return `${greeting(n.tenantName)}\n\n${first}\n\n${second}\n\n${signoff}`;
}

/** The same notice as a text: one paragraph, no sign-off name. */
export function lateFeeSmsText(n: LateFeeNotice): string {
  const [first, second] = lateFeeLines(n);
  // Follows "Hi Sam," on the same line, so it starts lower-case.
  const lead = first.charAt(0).toLowerCase() + first.slice(1);
  return `${greeting(n.tenantName)} ${lead} ${second} Thanks`;
}

export async function sendLateFeeNotice(
  to: string,
  n: LateFeeNotice,
): Promise<SendResult> {
  const subject = lateFeeSubject(n);
  const [first, second] = lateFeeLines(n);
  const text = lateFeeText(n, "Thanks,\nParth");
  const html = `<div style="margin:0; padding:20px 12px; background:#f5f2ed; font-family:'DM Sans',Arial,Helvetica,sans-serif;">
  <div style="max-width:480px; margin:0 auto; background:#fefdfb; border:1px solid #e8e3db; border-radius:16px; overflow:hidden;">
    <div style="height:6px; background:#d4920b;"></div>
    <div style="padding:24px 20px;">
      <h1 style="margin:0 0 4px; font-size:22px; line-height:1.25; color:#1a1a18; font-weight:600;">${n.event === "charged" ? "Late fee added" : "Late fee removed"}</h1>
      <p style="margin:0; font-size:15px; color:#8a8378;">${escapeHtml(n.monthLabel)} · ${escapeHtml(n.unitLabel)}</p>
      <div style="margin:20px 0; background:#f5f2ed; border-radius:12px; padding:16px 18px;">
        <p style="margin:0; font-size:12px; text-transform:uppercase; letter-spacing:0.06em; color:#8a8378;">${n.event === "charged" ? "Late fee" : "Late fee removed"}</p>
        <p style="margin:4px 0 0; font-size:24px; font-weight:600; color:#1a1a18;">${lateFeeAmount(n)}</p>
      </div>
      <p style="margin:0; font-size:15px; color:#1a1a18; line-height:1.5;">${escapeHtml(greeting(n.tenantName))}</p>
      <p style="margin:14px 0 0; font-size:15px; color:#1a1a18; line-height:1.5;">${escapeHtml(first)}</p>
      <p style="margin:14px 0 0; font-size:15px; color:#1a1a18; line-height:1.5;">${escapeHtml(second)}</p>
      <p style="margin:20px 0 0; font-size:15px; color:#1a1a18; line-height:1.5;">Thanks,<br>Parth</p>
    </div>
  </div>
</div>`;
  return sendViaResend(
    { to, from: resendFrom(), replyTo: process.env.RESEND_REPLY_TO, subject, text, html },
    { type: "late_fee", context: `${n.unitLabel} · ${n.monthLabel} · ${n.event}` },
  );
}

export async function sendLateFeeNoticeGmail(
  to: string,
  n: LateFeeNotice,
): Promise<SendResult> {
  const subject = lateFeeSubject(n);
  const text = lateFeeText(n, "Thanks");
  const tracked = trackedPlainText(text);
  const result = await sendGmailMessage({ to, subject, text, html: tracked.html });
  await logEmail({
    type: "late_fee",
    recipient: to,
    subject,
    context: `${n.unitLabel} · ${n.monthLabel} · ${n.event} · new_york_gmail`,
    channel: "gmail",
    status: result.ok ? "sent" : "failed",
    error: result.ok ? null : result.error,
    resend_id: result.ok ? result.id || null : null,
    track_id: result.ok ? tracked.trackId : null,
    attempts: result.attempts,
  });
  return result;
}

// Internal heads-up to the operator that a tenant's lease is ending soon (45
// days out by default). Not sent to the tenant.
export async function sendLeaseEndReminder(
  to: string,
  opts: {
    tenantName: string;
    unitLabel: string;
    endDate: string; // ISO "YYYY-MM-DD"
    daysUntil: number;
  },
): Promise<SendResult> {
  const prettyEnd = (() => {
    const d = new Date(opts.endDate + "T00:00:00");
    if (Number.isNaN(d.getTime())) return opts.endDate;
    return d.toLocaleDateString("en-US", {
      weekday: "short",
      month: "short",
      day: "numeric",
      year: "numeric",
    });
  })();

  const subject = `Lease ending in ${opts.daysUntil} days — ${opts.tenantName}`;
  const text = `Heads-up:

${opts.tenantName}'s tenancy at ${opts.unitLabel} is ending in ${opts.daysUntil} days, on ${prettyEnd}.

— Hive Portal`;
  const html = `<div style="margin:0; padding:20px 12px; background:#f5f2ed; font-family:'DM Sans',Arial,Helvetica,sans-serif;">
  <div style="max-width:480px; margin:0 auto; background:#fefdfb; border:1px solid #e8e3db; border-radius:16px; overflow:hidden;">
    <div style="height:6px; background:#d4920b;"></div>
    <div style="padding:24px 20px;">
      <span style="display:inline-block; background:#fbeccc; color:#9a6f08; font-size:12px; font-weight:600; letter-spacing:0.04em; text-transform:uppercase; padding:4px 12px; border-radius:999px;">Lease ending</span>
      <h1 style="margin:14px 0 4px; font-size:22px; line-height:1.25; color:#1a1a18; font-weight:600;">${opts.tenantName}</h1>
      <p style="margin:0; font-size:15px; color:#8a8378;">${opts.unitLabel}</p>
      <div style="margin:20px 0; background:#f5f2ed; border-radius:12px; padding:16px 18px;">
        <p style="margin:0; font-size:12px; text-transform:uppercase; letter-spacing:0.06em; color:#8a8378;">Lease ends</p>
        <p style="margin:4px 0 0; font-size:20px; font-weight:600; color:#1a1a18;">${prettyEnd}</p>
        <p style="margin:6px 0 0; font-size:13px; color:#8a8378;">In ${opts.daysUntil} days.</p>
      </div>
    </div>
  </div>
</div>`;

  return sendViaResend(
    { to, from: resendFrom(), replyTo: process.env.RESEND_REPLY_TO, subject, text, html },
    { type: "lease_end", context: `${opts.unitLabel} · ${opts.tenantName}` },
  );
}

// Balance-specific reminder: sent manually to a tenant who still owes rent for
// the month, with the outstanding amount called out. Mobile-first card. When a
// BalanceDetail is provided the card carries the mini ledger (and statement
// links) so the tenant can see exactly what the balance is for.
export function balanceReminderEmail(
  amountDue: number,
  monthLabel: string,
  detail?: BalanceDetail,
  lateFeeCharged = false,
  tenantName?: string | null,
  /** A former tenant settling up: no "rent" framing and no late-fee warning. */
  movedOut = false,
): { subject: string; text: string; html: string } {
  const hi = greeting(tenantName);
  const amount = `$${amountDue.toLocaleString(undefined, { maximumFractionDigits: 2 })}`;
  const subject = movedOut
    ? "Outstanding balance on your account"
    : `Rent balance due — ${monthLabel}`;
  const balanceNoun = movedOut ? "outstanding balance" : "outstanding rent balance";
  // Once this month's late fee is on the account, "avoid a late fee" is a
  // false promise — acknowledge the fee instead. After the 5th, no warning.
  // A former tenant accrues no late fee, so never warns.
  const warn = warnsOfLateFee() && !movedOut;
  const closingText = lateFeeCharged
    ? "A $50 late fee has already been applied to your account and is included in the balance above. Please submit payment as soon as possible. If you've already paid, let us know."
    : `Please submit payment as soon as possible${warn ? " to avoid a $50 late fee" : ""}. If you've already paid, let us know.`;
  const text = detail
    ? `${hi}

Our records show an outstanding balance of ${amount} on your account.

${balanceBreakdownText(detail, amountDue)}

${closingText}

Thanks`
    : lateFeeCharged
      ? `${hi}

Our records show an outstanding rent balance of ${amount} on your account, which includes a $50 late fee that has been applied. Please submit payment as soon as possible. If you've already paid, let us know.

Thanks`
      : `${hi}

Our records show an ${balanceNoun} of ${amount} on your account. Please submit payment as soon as possible${warn ? " to avoid a $50 late fee" : ""}. If you've already paid, let us know.

Thanks`;
  const html = `<div style="margin:0; padding:20px 12px; background:#f5f2ed; font-family:'DM Sans',Arial,Helvetica,sans-serif;">
  <div style="max-width:480px; margin:0 auto; background:#fefdfb; border:1px solid #e8e3db; border-radius:16px; overflow:hidden;">
    <div style="height:6px; background:#d4920b;"></div>
    <div style="padding:24px 20px;">
      <h1 style="margin:0 0 4px; font-size:22px; line-height:1.25; color:#1a1a18; font-weight:600;">${movedOut ? "Balance reminder" : "Rent reminder"}</h1>
      <p style="margin:0; font-size:15px; color:#8a8378;">${monthLabel}</p>
      <div style="margin:20px 0; background:#f5f2ed; border-radius:12px; padding:16px 18px;">
        <p style="margin:0; font-size:12px; text-transform:uppercase; letter-spacing:0.06em; color:#8a8378;">Outstanding balance</p>
        <p style="margin:4px 0 0; font-size:24px; font-weight:600; color:#1a1a18;">${amount}</p>
      </div>${detail ? balanceBreakdownHtml(detail, amountDue) : ""}
      <p style="margin:20px 0 0; font-size:15px; color:#1a1a18; line-height:1.5;">${escapeHtml(hi)}</p>
      <p style="margin:12px 0 0; font-size:15px; color:#1a1a18; line-height:1.5;">${
        lateFeeCharged
          ? "A <strong>$50 late fee</strong> has already been applied to your account and is included in the balance above. Please submit payment as soon as possible. If you&rsquo;ve already paid, let us know."
          : `Please submit payment as soon as possible${warn ? " to avoid a <strong>$50 late fee</strong>" : ""}. If you&rsquo;ve already paid, let us know.`
      }</p>
      <p style="margin:16px 0 0; font-size:15px; color:#1a1a18;">Thanks</p>
    </div>
  </div>
</div>`;

  return { subject, text, html };
}

export async function sendBalanceReminder(
  to: string,
  amountDue: number,
  monthLabel: string,
  detail?: BalanceDetail,
  lateFeeCharged = false,
  tenantName?: string | null,
  movedOut = false,
): Promise<SendResult> {
  const { subject, text, html } = balanceReminderEmail(
    amountDue,
    monthLabel,
    detail,
    lateFeeCharged,
    tenantName,
    movedOut,
  );
  return sendViaResend(
    { to, from: resendFrom(), replyTo: process.env.RESEND_REPLY_TO, subject, text, html },
    { type: "rent_balance", context: monthLabel },
  );
}

/** The non-NY balance reminder: branded card via the Outlook work account.
 *  Falls back to the Resend send when Outlook isn't configured. */
export async function sendBalanceReminderOutlook(
  to: string,
  amountDue: number,
  monthLabel: string,
  detail?: BalanceDetail,
  lateFeeCharged = false,
  tenantName?: string | null,
  movedOut = false,
): Promise<SendResult> {
  if (!outlookConfigured())
    return sendBalanceReminder(
      to,
      amountDue,
      monthLabel,
      detail,
      lateFeeCharged,
      tenantName,
      movedOut,
    );
  const { subject, text, html } = balanceReminderEmail(
    amountDue,
    monthLabel,
    detail,
    lateFeeCharged,
    tenantName,
    movedOut,
  );
  const tracked = addTrackingPixel(html);
  const result = await sendOutlookMessage({ to, subject, text, html: tracked.html });
  await logEmail({
    type: "rent_balance",
    recipient: to,
    subject,
    context: `${monthLabel} · outlook`,
    channel: "outlook",
    status: result.ok ? "sent" : "failed",
    error: result.ok ? null : result.error,
    resend_id: null,
    track_id: result.ok ? tracked.trackId : null,
    attempts: result.attempts,
  });
  return result;
}

// ----------------------------------------------------------------------------
// Month-end balance + rent reminder — replaces the generic blast for tenants
// who reach the end of the month still owing. One email per tenant: next
// month's rent is due AND here's your outstanding balance (mini ledger) —
// send both together. Branded card via Outlook for non-NY; plain unbranded
// Gmail for NY. The SMS channel uses the short text version.
// ----------------------------------------------------------------------------

export function monthEndBalanceText(amountDue: number, tenantName?: string | null): string {
  const amount = `$${amountDue.toLocaleString(undefined, { maximumFractionDigits: 2 })}`;
  return `${greeting(tenantName)}

This is a friendly reminder that your rent is due. Our records also show an outstanding balance of ${amount} on your account — please include it along with your rent payment by the 5th to avoid a $50 late fee.

Thanks`;
}

export function monthEndBalanceEmail(
  amountDue: number,
  monthLabel: string,
  nextMonthLabel: string,
  detail?: BalanceDetail,
  tenantName?: string | null,
): { subject: string; text: string; html: string } {
  const hi = greeting(tenantName);
  const amount = `$${amountDue.toLocaleString(undefined, { maximumFractionDigits: 2 })}`;
  const subject = `Rent reminder — please include your ${amount} balance`;
  const breakdown = detail ? `\n${balanceBreakdownText(detail, amountDue)}\n` : "";
  const text = `${hi}

This is a friendly reminder that your ${nextMonthLabel} rent is due. Our records also show an outstanding balance of ${amount} on your account as of ${monthLabel}.
${breakdown}
Please include this balance along with your ${nextMonthLabel} rent payment, by the 5th, to avoid a $50 late fee. If you've already taken care of it, please disregard this message.

Thanks`;
  const html = `<div style="margin:0; padding:20px 12px; background:#f5f2ed; font-family:'DM Sans',Arial,Helvetica,sans-serif;">
  <div style="max-width:480px; margin:0 auto; background:#fefdfb; border:1px solid #e8e3db; border-radius:16px; overflow:hidden;">
    <div style="height:6px; background:#d4920b;"></div>
    <div style="padding:24px 20px;">
      <h1 style="margin:0 0 4px; font-size:22px; line-height:1.25; color:#1a1a18; font-weight:600;">Rent reminder</h1>
      <p style="margin:0; font-size:15px; color:#8a8378;">${escapeHtml(nextMonthLabel)} rent · outstanding balance</p>
      <div style="margin:20px 0; background:#f5f2ed; border-radius:12px; padding:16px 18px;">
        <p style="margin:0; font-size:12px; text-transform:uppercase; letter-spacing:0.06em; color:#8a8378;">Outstanding balance</p>
        <p style="margin:4px 0 0; font-size:24px; font-weight:600; color:#1a1a18;">${amount}</p>
      </div>${detail ? balanceBreakdownHtml(detail, amountDue) : ""}
      <p style="margin:20px 0 0; font-size:15px; color:#1a1a18; line-height:1.5;">${escapeHtml(hi)}</p>
      <p style="margin:12px 0 0; font-size:15px; color:#1a1a18; line-height:1.5;">Your <strong>${escapeHtml(nextMonthLabel)} rent</strong> is due — please include the balance above along with your rent payment, by the <strong>5th</strong>, to avoid a <strong>$50 late fee</strong>. If you&rsquo;ve already taken care of it, please disregard this message.</p>
      <p style="margin:16px 0 0; font-size:15px; color:#1a1a18;">Thanks</p>
    </div>
  </div>
</div>`;
  return { subject, text, html };
}

export async function sendMonthEndBalanceReminderOutlook(
  to: string,
  amountDue: number,
  monthLabel: string,
  nextMonthLabel: string,
  detail?: BalanceDetail,
  tenantName?: string | null,
): Promise<SendResult> {
  const { subject, text, html } = monthEndBalanceEmail(
    amountDue,
    monthLabel,
    nextMonthLabel,
    detail,
    tenantName,
  );
  if (!outlookConfigured()) {
    return sendViaResend(
      { to, from: resendFrom(), replyTo: process.env.RESEND_REPLY_TO, subject, text, html },
      { type: "rent_reminder", context: `${monthLabel} · month_end_balance` },
    );
  }
  const tracked = addTrackingPixel(html);
  const result = await sendOutlookMessage({ to, subject, text, html: tracked.html });
  await logEmail({
    type: "rent_reminder",
    recipient: to,
    subject,
    context: `${monthLabel} · month_end_balance · outlook`,
    channel: "outlook",
    status: result.ok ? "sent" : "failed",
    error: result.ok ? null : result.error,
    resend_id: null,
    track_id: result.ok ? tracked.trackId : null,
    attempts: result.attempts,
  });
  return result;
}

export async function sendMonthEndBalanceReminderGmail(
  to: string,
  amountDue: number,
  monthLabel: string,
  nextMonthLabel: string,
  detail?: BalanceDetail,
  tenantName?: string | null,
): Promise<SendResult> {
  const amount = `$${amountDue.toLocaleString(undefined, { maximumFractionDigits: 2 })}`;
  const subject = `Rent reminder — please include your ${amount} balance`;
  const breakdown = detail ? `\n${balanceBreakdownText(detail, amountDue)}\n` : "";
  const text = `${greeting(tenantName)}

This is a friendly reminder that your ${nextMonthLabel} rent is due. My records also show an outstanding balance of ${amount} on your account as of ${monthLabel}.
${breakdown}
Please include this balance along with your ${nextMonthLabel} rent payment, by the 5th, to avoid a $50 late fee. If you've already taken care of it, please disregard this message.

Thanks`;
  const tracked = trackedPlainText(text);
  const result = await sendGmailMessage({ to, subject, text, html: tracked.html });
  await logEmail({
    type: "rent_reminder",
    recipient: to,
    subject,
    context: `${monthLabel} · month_end_balance · new_york_gmail`,
    channel: "gmail",
    status: result.ok ? "sent" : "failed",
    error: result.ok ? null : result.error,
    resend_id: result.ok ? result.id || null : null,
    track_id: result.ok ? tracked.trackId : null,
    attempts: result.attempts,
  });
  return result;
}

// ----------------------------------------------------------------------------
// Emergency contact request: asks a tenant to fill in the public token form
// (/emergency-contact/<token>). Branded, signed by Parth.
// ----------------------------------------------------------------------------

export type EmergencyContactRequest = {
  firstName: string;
  unitLabel: string; // e.g. "Singh Tower 606"
  url: string;
  /** Follow-up to a tenant who hasn't answered yet. */
  reminder?: boolean;
};

export function emergencyContactRequestEmail(r: EmergencyContactRequest): {
  subject: string;
  text: string;
  html: string;
} {
  const subject = r.reminder
    ? "Reminder: please add your emergency contact"
    : "Action needed: your emergency contact";
  const intro = r.reminder
    ? `A quick reminder: we still need your emergency contact for ${r.unitLabel}.`
    : `For everyone's safety, we're collecting an emergency contact for each resident at ${r.unitLabel}.`;
  const ignoreLine = r.reminder
    ? "\n\nIf you've already filled it in, thank you. You can ignore this email."
    : "";
  const text = `Hi ${r.firstName},

${intro}

It takes about a minute. Please fill it out here (the link is valid for 48 hours):
${r.url}

We'll ask for your contact's name, their relationship to you, their email and their phone number. All fields are required. This information is only used in an emergency.${ignoreLine}

Thanks,
Parth`;
  const html = `<div style="margin:0; padding:20px 12px; background:#f5f2ed; font-family:'DM Sans',Arial,Helvetica,sans-serif;">
  <div style="max-width:480px; margin:0 auto; background:#fefdfb; border:1px solid #e8e3db; border-radius:16px; overflow:hidden;">
    <div style="height:6px; background:#d4920b;"></div>
    <div style="padding:24px 20px;">
      <span style="display:inline-block; background:#fbeccc; color:#9a6f08; font-size:12px; font-weight:600; letter-spacing:0.04em; text-transform:uppercase; padding:4px 12px; border-radius:999px;">${r.reminder ? "Reminder" : "Action needed"}</span>
      <h1 style="margin:14px 0 4px; font-size:22px; line-height:1.25; color:#1a1a18; font-weight:600;">Your emergency contact</h1>
      <p style="margin:0; font-size:15px; color:#8a8378;">${escapeHtml(r.unitLabel)}</p>
      <p style="margin:20px 0 0; font-size:15px; color:#1a1a18; line-height:1.5;">Hi ${escapeHtml(r.firstName)},</p>
      <p style="margin:12px 0 0; font-size:15px; color:#1a1a18; line-height:1.5;">${r.reminder ? "A quick reminder: we still need your emergency contact. It takes about a minute." : "For everyone&rsquo;s safety, we&rsquo;re collecting an emergency contact for each resident. It takes about a minute."}</p>
      <div style="margin:20px 0; background:#f5f2ed; border-radius:12px; padding:16px 18px;">
        <p style="margin:0; font-size:12px; text-transform:uppercase; letter-spacing:0.06em; color:#8a8378;">We&rsquo;ll ask for your contact&rsquo;s</p>
        <p style="margin:6px 0 0; font-size:15px; color:#1a1a18; line-height:1.6;">Name &middot; Relationship to you &middot; Email &middot; Phone number</p>
        <p style="margin:6px 0 0; font-size:13px; color:#8a8378;">All fields are required.</p>
      </div>
      <p style="margin:0;">${ctaButton(r.url, "Add my emergency contact")}</p>
      <p style="margin:10px 0 0; font-size:13px; color:#8a8378;">This link is valid for 48 hours.</p>
      <p style="margin:20px 0 0; font-size:13px; color:#8a8378; line-height:1.5;">This information is only used in an emergency.${r.reminder ? " If you&rsquo;ve already filled it in, thank you. You can ignore this email." : ""}</p>
      <p style="margin:16px 0 0; font-size:15px; color:#1a1a18; line-height:1.5;">Thanks,<br>Parth</p>
    </div>
  </div>
</div>`;
  return { subject, text, html };
}

export async function sendEmergencyContactRequest(
  to: string,
  r: EmergencyContactRequest,
  context: string,
  scheduledAt?: string,
): Promise<SendResult> {
  const { subject, text, html } = emergencyContactRequestEmail(r);
  return sendViaResend(
    { to, from: resendFrom(), replyTo: process.env.RESEND_REPLY_TO, subject, text, html, scheduledAt },
    { type: "emergency_contact", context },
  );
}

// ----------------------------------------------------------------------------
// Move-out notice: sent the day before a tenant's move-out date (text + email,
// see move-out-notice.ts). Branded via Resend and signed by Parth for non-NY;
// plain unbranded Gmail for NY. The text message is MOVE_OUT_NOTICE_TEXT alone.
// ----------------------------------------------------------------------------

export const MOVE_OUT_NOTICE_TEXT =
  "Please throw out any items in the refrigerator/freezer. Also any big trash items in your room.";

const MOVE_OUT_NOTICE_SUBJECT = "Move-out reminder";

export async function sendMoveOutNotice(
  to: string,
  n: { firstName: string; unitLabel: string },
): Promise<SendResult> {
  const text = `Hi ${n.firstName},\n\n${MOVE_OUT_NOTICE_TEXT}\n\nThanks,\nParth`;
  const html = `<div style="margin:0; padding:20px 12px; background:#f5f2ed; font-family:'DM Sans',Arial,Helvetica,sans-serif;">
  <div style="max-width:480px; margin:0 auto; background:#fefdfb; border:1px solid #e8e3db; border-radius:16px; overflow:hidden;">
    <div style="height:6px; background:#d4920b;"></div>
    <div style="padding:24px 20px;">
      <h1 style="margin:0 0 16px; font-size:22px; line-height:1.25; color:#1a1a18; font-weight:600;">Move-out reminder</h1>
      <p style="margin:0; font-size:15px; color:#1a1a18; line-height:1.5;">Hi ${escapeHtml(n.firstName)},</p>
      <p style="margin:14px 0 0; font-size:15px; color:#1a1a18; line-height:1.5;">${escapeHtml(MOVE_OUT_NOTICE_TEXT)}</p>
      <p style="margin:20px 0 0; font-size:15px; color:#1a1a18; line-height:1.5;">Thanks,<br>Parth</p>
    </div>
  </div>
</div>`;
  return sendViaResend(
    { to, from: resendFrom(), replyTo: process.env.RESEND_REPLY_TO, subject: MOVE_OUT_NOTICE_SUBJECT, text, html },
    { type: "move_out_notice", context: n.unitLabel },
  );
}

export async function sendMoveOutNoticeGmail(
  to: string,
  n: { firstName: string; unitLabel: string },
): Promise<SendResult> {
  const text = `Hi ${n.firstName},\n\n${MOVE_OUT_NOTICE_TEXT}\n\nThanks`;
  const tracked = trackedPlainText(text);
  const result = await sendGmailMessage({
    to,
    subject: MOVE_OUT_NOTICE_SUBJECT,
    text,
    html: tracked.html,
  });
  await logEmail({
    type: "move_out_notice",
    recipient: to,
    subject: MOVE_OUT_NOTICE_SUBJECT,
    context: `${n.unitLabel} · new_york_gmail`,
    channel: "gmail",
    status: result.ok ? "sent" : "failed",
    error: result.ok ? null : result.error,
    resend_id: result.ok ? result.id || null : null,
    track_id: result.ok ? tracked.trackId : null,
    attempts: result.attempts,
  });
  return result;
}

// ----------------------------------------------------------------------------
// Sales KPIs: internal heads-up that an account's agent has stopped sending
// data (see sales-kpi-watch.ts). Not sent to tenants.
// ----------------------------------------------------------------------------

export type QuietKpiAccount = {
  accountName: string;
  agent: string;
  /** Hours since anything arrived from the account. */
  hoursQuiet: number;
  /** When the last data arrived, already formatted for reading. */
  lastSeen: string;
};

export async function sendSalesKpiQuietAlert(
  to: string,
  accounts: QuietKpiAccount[],
): Promise<SendResult> {
  const names = accounts.map((a) => a.accountName).join(", ");
  const subject = `Sales KPIs: no data from ${names}`;
  const line = (a: QuietKpiAccount) =>
    `${a.accountName} (${a.agent}): nothing for ${Math.round(a.hoursQuiet)} hours, last data ${a.lastSeen} ET`;
  const text = `The sales agent${accounts.length === 1 ? " for this account has" : "s for these accounts have"} stopped sending data to the portal:

${accounts.map((a) => `  ${line(a)}`).join("\n")}

The KPIs page will show a gap until the agent posts again. Check that its daily job is still running.`;
  const html = `<div style="margin:0; padding:20px 12px; background:#f5f2ed; font-family:'DM Sans',Arial,Helvetica,sans-serif;">
  <div style="max-width:480px; margin:0 auto; background:#fefdfb; border:1px solid #e8e3db; border-radius:16px; overflow:hidden;">
    <div style="height:6px; background:#d4920b;"></div>
    <div style="padding:24px 20px;">
      <h1 style="margin:0 0 4px; font-size:22px; line-height:1.25; color:#1a1a18; font-weight:600;">Sales KPIs: no data</h1>
      <p style="margin:0; font-size:15px; color:#8a8378;">The sales agent${accounts.length === 1 ? " has" : "s have"} stopped sending data to the portal.</p>
      <div style="margin:20px 0; background:#f5f2ed; border-radius:12px; padding:16px 18px;">
        ${accounts
          .map(
            (a) =>
              `<p style="margin:0 0 10px; font-size:15px; color:#1a1a18; line-height:1.5;"><strong>${escapeHtml(a.accountName)}</strong> (${escapeHtml(a.agent)})<br><span style="color:#8a8378;">Nothing for ${Math.round(a.hoursQuiet)} hours &middot; last data ${escapeHtml(a.lastSeen)} ET</span></p>`,
          )
          .join("\n        ")}
      </div>
      <p style="margin:0; font-size:15px; color:#1a1a18; line-height:1.5;">The KPIs page will show a gap until the agent posts again. Check that its daily job is still running.</p>
    </div>
  </div>
</div>`;
  return sendViaResend(
    { to, from: resendFrom(), replyTo: process.env.RESEND_REPLY_TO, subject, text, html },
    { type: "sales_kpi_alert", context: names },
  );
}

/** The daily list of renters waiting for a reply (see sales-kpi-waiting.ts). Plain on purpose: it is read on a phone. */
export async function sendSalesKpiWaitingList(to: string, subject: string, text: string): Promise<SendResult> {
  const html = `<div style="margin:0; padding:20px 12px; font-family:'DM Sans',Arial,Helvetica,sans-serif; font-size:15px; line-height:1.6; color:#1a1a18;">${escapeHtml(text).replace(/\n/g, "<br>")}</div>`;
  return sendViaResend(
    { to, from: resendFrom(), replyTo: process.env.RESEND_REPLY_TO, subject, text, html },
    { type: "sales_kpi_waiting", context: subject },
  );
}
