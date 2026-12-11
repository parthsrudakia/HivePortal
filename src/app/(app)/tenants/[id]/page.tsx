import Link from "next/link";
import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { one } from "@/lib/relations";
import { formatDate } from "@/lib/date";
import { TenantInfo } from "./tenant-info";
import { LedgerActions } from "./ledger-actions";
import {
  EndTenancyForm,
  DeleteTenantButton,
  DeletePaymentButton,
  DeleteChargeButton,
  ReactivateTenancyButton,
} from "./tenant-actions";
import { LeaseDownload } from "./lease-download";
import { LeaseUpload } from "./lease-upload";
import { AgreementResend } from "./agreement-resend";
import { BalanceReminderButtons } from "./balance-reminder-buttons";
import { isUnsignedLeasePath } from "@/lib/lease-path";
import { LeaseDateEdit } from "./lease-end-edit";
import { RentAmountEdit } from "./rent-edit";
import { TenantBackLink } from "./tenant-back-link";
import { TransferDialog } from "./transfer-dialog";
import { StartTenancyDialog } from "./start-tenancy-dialog";
import {
  computeTenantLedger,
  buildTenantLedgerEntries,
  type RentChange,
  type TenancyLedgerInput,
} from "@/lib/rent";
import { ledgerRows } from "@/lib/rent-data";

import { pauseTenancy, resumeTenancy } from "../actions";
import { fetchAssignableRooms, type RoomOption } from "../room-options";
import { getBlockedSections, hasPermission } from "@/lib/section-access";
import { todayISO } from "@/lib/date";
import { linkActive } from "@/lib/emergency-contact";

export const dynamic = "force-dynamic";

/** Calendar date (YYYY-MM-DD) of a timestamp in the server's zone (ET). */
function etDate(ts: string): string {
  return new Date(ts).toLocaleDateString("en-CA");
}

type PageProps = {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ from?: string }>;
};

/** Known referrers for the profile back link, so the fallback href/label point
 *  back to where the user actually came from (not always the Rent Tracker). */
const BACK_TARGETS: Record<string, { href: string; label: string }> = {
  reconciliation: { href: "/reconciliation", label: "Reconciliation" },
};

type PropertyRel = {
  id: string;
  building_name: string | null;
  street_address: string;
  unit_number: string;
};
type RoomRel = {
  id: string;
  room_number: string | null;
  properties: PropertyRel | PropertyRel[] | null;
};
type Tenancy = {
  id: string;
  monthly_rent: number;
  first_month_rent: number | null;
  last_month_rent: number | null;
  security_deposit: number | null;
  start_date: string;
  move_out_date: string | null;
  paused_at: string | null;
  pause_source: "tenant" | "property" | null;
  lease_start_date: string | null;
  lease_end_date: string | null;
  status: "active" | "ended" | "upcoming";
  lease_pdf_path: string | null;
  rooms: RoomRel | RoomRel[] | null;
};

type Charge = {
  id: string;
  kind: string;
  amount: number;
  charged_on: string;
  note: string | null;
  bill_id: string | null;
};
type Allocation = {
  id: string;
  kind: string;
  amount: number;
  note: string | null;
  created_at: string;
};

type Payment = {
  id: string;
  paid_on: string;
  amount: number;
  payment_type: string;
  method: string | null;
  notes: string | null;
  tenancy_id: string;
};

function fmtMoney(n: number | null) {
  if (n === null) return "—";
  return `$${Number(n).toLocaleString(undefined, { maximumFractionDigits: 2 })}`;
}

// Renders a ledger balance: red when owed, a honey "Credit" badge when the
// bucket is in credit (overpaid), muted "Settled" when flat.
function BalanceCell({ n }: { n: number }) {
  if (n > 0.005) {
    return <span className="text-red-700">{fmtMoney(n)}</span>;
  }
  if (n < -0.005) {
    // inline-block + nowrap: in the narrow balance column the pill used to
    // wrap between "Credit" and the amount, painting the rounded background
    // twice and reading as two broken badges.
    return (
      <span className="inline-block whitespace-nowrap rounded-full bg-accent/15 px-2 py-0.5 text-xs uppercase tracking-wide text-accent-text">
        Credit {fmtMoney(-n)}
      </span>
    );
  }
  return <span className="text-muted">Settled</span>;
}

function unitTitle(t: Tenancy) {
  const room = one(t.rooms);
  const p = one(room?.properties ?? null);
  if (!p) return "—";
  return `${p.building_name?.trim() || p.street_address} Apt ${p.unit_number}`;
}

export default async function TenantDetailPage({
  params,
  searchParams,
}: PageProps) {
  const { id } = await params;
  const { from } = await searchParams;
  const back = (from ? BACK_TARGETS[from] : undefined) ?? {
    href: "/tenants",
    label: "Rent Tracker",
  };
  const supabase = await createClient();

  // Every ledger input is a must-succeed read (LedgerDataError otherwise):
  // a balance is never rendered from a partial picture.
  const [{ data: tenant }, tenancies, payments] =
    await Promise.all([
      supabase
        .from("tenants")
        .select(
          "id, full_name, email, phone, pays_as, notes, age, gender, profession, social_links",
        )
        .eq("id", id)
        .maybeSingle(),
      ledgerRows("tenancies", () =>
        supabase
          .from("tenancies")
          .select(
            `id, monthly_rent, first_month_rent, last_month_rent, security_deposit, start_date, move_out_date, paused_at, pause_source, lease_start_date, lease_end_date, status,
             lease_pdf_path,
             rooms(id, room_number,
                   properties(id, building_name, street_address, unit_number))`,
          )
          .eq("tenant_id", id)
          .order("start_date", { ascending: false })
          .returns<Tenancy[]>(),
      ),
      ledgerRows("payments", () =>
        supabase
          .from("payments")
          .select(
            `id, paid_on, amount, payment_type, method, notes, tenancy_id,
             tenancies!inner(tenant_id)`,
          )
          .eq("tenancies.tenant_id", id)
          .order("paid_on", { ascending: false })
          .returns<Payment[]>(),
      ),
    ]);

  if (!tenant) notFound();

  // Other names reconciliation has learned this tenant's deposits arrive under.
  const { data: payerAliases, error: payerAliasesError } = await supabase
    .from("tenant_payer_aliases")
    .select("payer_key, display_name")
    .eq("tenant_id", id)
    .order("created_at", { ascending: true });
  if (payerAliasesError) throw payerAliasesError;
  const ownPayerKey = (tenant.pays_as?.trim() || tenant.full_name)
    .trim()
    .replace(/\s+/g, " ")
    .toLowerCase();
  const payerNames = (payerAliases ?? [])
    .filter((a) => a.payer_key !== ownPayerKey)
    .map((a) => a.display_name?.trim() || a.payer_key);

  const { data: emergency, error: emergencyError } = await supabase
    .from("emergency_contacts")
    .select("contact_name, relationship, contact_email, contact_phone, requested_at, submitted_at, expires_at")
    .eq("tenant_id", id)
    .maybeSingle();
  if (emergencyError) throw emergencyError;
  const emergencyLinkOpen = linkActive(emergency?.expires_at ?? null);

  // An agreement this tenant was sent but hasn't signed yet: linked to one of
  // their tenancies (profile created from the outstanding tally) or sent to
  // their email. Surfaces the tally's resend / renew button on the profile.
  // Resending is an Agreements action, so it's only offered with that access.
  let pendingAgreement: { id: string; sentAt: string; expired: boolean } | null =
    null;
  if (!(await getBlockedSections()).has("agreements")) {
    const { data: pendingRows } = await supabase
      .from("agreement_requests")
      .select(
        "id, status, sent_at, signed_at, expires_at, assigned_tenancy_id, recipient_email",
      )
      .in("status", ["pending", "signed"])
      .order("sent_at", { ascending: false });
    const tenantEmail = tenant.email?.trim().toLowerCase() ?? "";
    const ownTenancyIds = new Set(tenancies.map((t) => t.id));
    const mine = (pendingRows ?? []).filter(
      (r) =>
        (r.assigned_tenancy_id && ownTenancyIds.has(r.assigned_tenancy_id)) ||
        (tenantEmail !== "" &&
          r.recipient_email.trim().toLowerCase() === tenantEmail),
    );
    const candidate = mine.find((r) => r.status === "pending");
    // Once they've signed through a signing link there is nothing left to
    // chase: an unsigned request sent before that signature is a stale
    // duplicate. Only a request sent after it (e.g. a renewal) still counts.
    const row =
      candidate &&
      !mine.some(
        (r) =>
          r.status === "signed" &&
          r.signed_at !== null &&
          Date.parse(r.signed_at) >= Date.parse(candidate.sent_at),
      )
        ? candidate
        : null;
    if (row) {
      pendingAgreement = {
        id: row.id,
        sentAt: row.sent_at,
        expired: !linkActive(row.expires_at),
      };
    }
  }

  // Ledger charges (add/delete) are operator-only; payments stay open to all.
  const ledgerAdmin = await hasPermission("ledger");

  const active = tenancies.find((t) => t.status === "active") ?? null;
  const upcoming = tenancies.filter((t) => t.status === "upcoming");
  const past = tenancies.filter((t) => t.status === "ended");

  // ONE ledger per tenant: every tenancy (past, active, upcoming) feeds the
  // same running balance, so a room change never starts a fresh ledger. New
  // charges and payments post to the active tenancy, or — so a move-out with
  // money still owed can be settled here — the most recent one.
  const ledgerTenancy =
    active ?? upcoming[0] ?? past.find((t) => t.status === "ended") ?? null;

  // Room options for the transfer / start-new-tenancy dialogs — only
  // fetched when a ledger admin can actually see one of those buttons.
  const canTransfer = ledgerAdmin && !!active && !active.move_out_date;
  const canStartNew = ledgerAdmin && !active && upcoming.length === 0;
  let assignableRooms: RoomOption[] = [];
  if (canTransfer || canStartNew) {
    assignableRooms = await fetchAssignableRooms(supabase);
    if (canTransfer && active) {
      const currentRoomId = one(active.rooms)?.id;
      assignableRooms = assignableRooms.filter((r) => r.id !== currentRoomId);
    }
  }

  // Running ledger: auto monthly rent + ad-hoc charges (deposit / late fee)
  // + payments across every tenancy, in one carry-forward balance.
  const tenancyIds = tenancies.map((t) => t.id);
  let charges: (Charge & { tenancy_id: string })[] = [];
  let allocations: (Allocation & { tenancy_id: string })[] = [];
  let rentChanges: (RentChange & { tenancy_id: string })[] = [];
  if (tenancyIds.length > 0) {
    [charges, allocations, rentChanges] = await Promise.all([
      ledgerRows("charges", () =>
        supabase
          .from("tenancy_charges")
          .select("id, kind, amount, charged_on, note, bill_id, tenancy_id")
          .in("tenancy_id", tenancyIds)
          .order("charged_on", { ascending: false }),
      ),
      // Legacy credit allocations are no longer created, but existing rows are
      // still fed to computeLedger so historical balances stay consistent.
      ledgerRows("credit allocations", () =>
        supabase
          .from("credit_allocations")
          .select("id, kind, amount, note, created_at, tenancy_id")
          .in("tenancy_id", tenancyIds)
          .order("created_at", { ascending: false }),
      ),
      ledgerRows("rent history", () =>
        supabase
          .from("tenancy_rent_history")
          .select("effective_month, monthly_rent, tenancy_id")
          .in("tenancy_id", tenancyIds),
      ),
    ]);
  }
  const ledgerInputs: TenancyLedgerInput[] = tenancies.map((t) => ({
    id: t.id,
    tenancy: t,
    unitLabel: `${unitTitle(t)} · ${one(t.rooms)?.room_number ?? "—"}`,
    payments: payments.filter((p) => p.tenancy_id === t.id),
    charges: charges.filter((c) => c.tenancy_id === t.id),
    allocations: allocations.filter((a) => a.tenancy_id === t.id),
    rentChanges: rentChanges.filter((r) => r.tenancy_id === t.id),
  }));
  const today = todayISO();
  const ledger = ledgerTenancy ? computeTenantLedger(ledgerInputs, today) : null;
  const ledgerEntries = ledgerTenancy
    ? buildTenantLedgerEntries(ledgerInputs, today)
    : [];
  // The deposit row shows only what was charged. A "paid" figure here misled:
  // a deposit usually arrives in one transfer with the first rent (typed
  // 'rent' or 'other'), so payments typed to the deposit bucket rarely match
  // what was actually collected. The overall balance below is the truth.
  const summaryRows: { label: string; amount: number; detail: string | null }[] =
    ledger
    ? [
        {
          label: "Security deposit charged",
          amount: ledger.deposit.owed,
          detail: null,
        },
        {
          label: "Late fees",
          amount: ledger.lateFee.owed,
          detail: null,
        },
      ]
    : [];

  return (
    <div className="mx-auto w-full max-w-5xl">
      <header className="flex flex-wrap items-end justify-between gap-3 border-b border-stone/60 pb-6">
        <div>
          <TenantBackLink fallbackHref={back.href} label={back.label} />
          <h1 className="mt-2 text-3xl tracking-tight text-ink">
            {tenant.full_name}
            {active?.paused_at && (
              <span className="ml-3 align-middle rounded-full bg-accent/15 px-3 py-1 text-xs font-medium uppercase tracking-wide text-accent-text">
                Paused{active.pause_source === "property" ? " (property)" : ""}
              </span>
            )}
          </h1>
          {active && (
            <p className="mt-1 text-sm text-muted">
              {unitTitle(active)} · {one(active.rooms)?.room_number ?? "—"}
            </p>
          )}
          {active?.paused_at && (
            <p className="mt-1 text-sm text-accent-text">
              Paused since {formatDate(active.paused_at.slice(0, 10))} — no new
              rent accrues, and this tenant is excluded from all reminders,
              late fees, and other automatic actions.
            </p>
          )}
        </div>
        {ledgerAdmin && active && (
          <form action={active.paused_at ? resumeTenancy : pauseTenancy}>
            <input type="hidden" name="tenancy_id" value={active.id} />
            <input type="hidden" name="tenant_id" value={tenant.id} />
            {active.paused_at ? (
              <button
                type="submit"
                className="rounded-full border border-stone bg-white px-4 py-2 text-sm text-ink hover:bg-warm"
                title={
                  active.pause_source === "property"
                    ? "This pause came from the property — resuming here lifts it for this tenant only."
                    : undefined
                }
              >
                Resume actions
              </button>
            ) : (
              <button
                type="submit"
                className="rounded-full border border-accent bg-accent/10 px-4 py-2 text-sm text-accent-text hover:bg-accent/20"
                title="Stop rent accrual, reminders, late fees, and every automatic action for this tenant."
              >
                Pause actions
              </button>
            )}
          </form>
        )}
      </header>

      <div className="mt-8 grid grid-cols-1 gap-6 md:grid-cols-2">
        <TenantInfo
          id={tenant.id}
          full_name={tenant.full_name}
          email={tenant.email}
          phone={tenant.phone}
          pays_as={tenant.pays_as}
          payer_names={payerNames}
          notes={tenant.notes}
          age={tenant.age}
          gender={tenant.gender}
          profession={tenant.profession}
          social_links={tenant.social_links ?? []}
        />

        <div className="rounded-2xl bg-white p-6 shadow-sm">
          <h2 className="text-sm font-medium uppercase tracking-wide text-muted">
            Current tenancy
          </h2>
          {active ? (
            <>
              <dl className="mt-4 grid grid-cols-[max-content_minmax(0,1fr)] gap-x-6 gap-y-3 text-sm">
                <dt className="text-muted">Unit</dt>
                <dd className="text-ink">
                  <Link
                    href={`/properties/${one(one(active.rooms)?.properties ?? null)?.id ?? ""}`}
                    className="hover:text-accent-text"
                  >
                    {unitTitle(active)} · {one(active.rooms)?.room_number ?? "—"}
                  </Link>
                </dd>
                <dt className="text-muted">Monthly</dt>
                <dd className="text-ink">
                  {ledgerAdmin ? (
                    <RentAmountEdit
                      field="monthly_rent"
                      tenancyId={active.id}
                      tenantId={tenant.id}
                      value={Number(active.monthly_rent)}
                    />
                  ) : (
                    fmtMoney(Number(active.monthly_rent))
                  )}
                </dd>
                <dt className="text-muted">First month (prorated)</dt>
                <dd className="text-ink">
                  {ledgerAdmin ? (
                    <RentAmountEdit
                      field="first_month_rent"
                      tenancyId={active.id}
                      tenantId={tenant.id}
                      value={
                        active.first_month_rent !== null
                          ? Number(active.first_month_rent)
                          : null
                      }
                    />
                  ) : active.first_month_rent !== null ? (
                    fmtMoney(Number(active.first_month_rent))
                  ) : (
                    "—"
                  )}
                </dd>
                <dt className="text-muted">Deposit (lease reference)</dt>
                <dd className="text-ink">
                  {ledgerAdmin ? (
                    <RentAmountEdit
                      field="security_deposit"
                      tenancyId={active.id}
                      tenantId={tenant.id}
                      value={
                        active.security_deposit !== null
                          ? Number(active.security_deposit)
                          : null
                      }
                    />
                  ) : active.security_deposit !== null ? (
                    fmtMoney(Number(active.security_deposit))
                  ) : (
                    "—"
                  )}
                  <p className="mt-1 text-[11px] text-muted">
                    Ledger amount is controlled by security-deposit charges.
                  </p>
                </dd>
                <dt className="text-muted">Lease Start Date</dt>
                <dd className="text-ink">
                  {ledgerAdmin ? (
                    <LeaseDateEdit
                      field="start"
                      tenancyId={active.id}
                      tenantId={tenant.id}
                      value={active.lease_start_date ?? active.start_date}
                    />
                  ) : (
                    formatDate(active.lease_start_date ?? active.start_date)
                  )}
                </dd>
                <dt className="text-muted">Lease End Date</dt>
                <dd className="text-ink">
                  <LeaseDateEdit
                    field="end"
                    tenancyId={active.id}
                    tenantId={tenant.id}
                    value={active.lease_end_date}
                  />
                </dd>
                {active.move_out_date && (
                  <>
                    <dt className="text-muted">Moving out</dt>
                    <dd className="text-ink">
                      {ledgerAdmin ? (
                        <LeaseDateEdit
                          field="moveout"
                          tenancyId={active.id}
                          tenantId={tenant.id}
                          value={active.move_out_date}
                        />
                      ) : (
                        formatDate(active.move_out_date)
                      )}
                    </dd>
                  </>
                )}
              </dl>
              {/* Actions as labelled rows. Their own grid, not the fields'
                  columns: the narrower label column leaves room for two
                  buttons side by side. */}
              <div className="mt-5 grid grid-cols-[max-content_minmax(0,1fr)] items-center gap-x-6 gap-y-2.5 border-t border-stone/40 pt-4 text-sm">
                {ledgerAdmin && (
                  <>
                    <span className="text-muted">Tenancy</span>
                    <div className="flex flex-wrap items-center gap-2">
                      {!active.move_out_date ? (
                        <>
                          <EndTenancyForm
                            tenancyId={active.id}
                            tenantId={tenant.id}
                          />
                          <TransferDialog
                            tenancyId={active.id}
                            tenantId={tenant.id}
                            tenantName={tenant.full_name}
                            currentRoomLabel={`${unitTitle(active)} · ${one(active.rooms)?.room_number ?? "—"}`}
                            // Carry preview only — the server recomputes the
                            // exact balance at transfer time.
                            netBalance={ledger?.netBalance ?? 0}
                            currentDeposit={
                              active.security_deposit !== null
                                ? Number(active.security_deposit)
                                : null
                            }
                            rooms={assignableRooms}
                          />
                        </>
                      ) : (
                        <ReactivateTenancyButton
                          tenancyId={active.id}
                          tenantId={tenant.id}
                          label="Cancel move out"
                          variant="primary"
                        />
                      )}
                    </div>
                  </>
                )}
                {ledgerAdmin &&
                  !active.paused_at &&
                  (ledger?.netBalance ?? 0) > 0.01 && (
                    <>
                      <span className="text-muted">Balance reminder</span>
                      <div className="flex flex-wrap items-center gap-2">
                        <BalanceReminderButtons
                          tenantId={tenant.id}
                          tenantName={tenant.full_name}
                          hasEmail={!!tenant.email?.trim()}
                          hasPhone={!!tenant.phone?.trim()}
                        />
                      </div>
                    </>
                  )}
                <span className="text-muted">Lease PDF</span>
                <div className="flex flex-wrap items-center gap-2">
                  {active.lease_pdf_path && (
                    <LeaseDownload
                      tenancyId={active.id}
                      unsigned={isUnsignedLeasePath(active.lease_pdf_path)}
                    />
                  )}
                  <LeaseUpload
                    tenancyId={active.id}
                    hasLease={!!active.lease_pdf_path}
                  />
                </div>
              </div>
            </>
          ) : (
            <>
              <p className="mt-4 text-sm text-muted">
                No active tenancy. Past tenancies are listed below if any.
              </p>
              {canStartNew && (
                <div className="mt-4">
                  <StartTenancyDialog
                    tenantId={tenant.id}
                    tenantName={tenant.full_name}
                    rooms={assignableRooms}
                  />
                </div>
              )}
              {/* A moved-out tenant who still owes can be reminded too. */}
              {ledgerAdmin &&
                upcoming.length === 0 &&
                past.length > 0 &&
                (ledger?.netBalance ?? 0) > 0.01 && (
                  <div className="mt-4 flex flex-wrap items-center gap-4">
                    <BalanceReminderButtons
                      tenantId={tenant.id}
                      tenantName={tenant.full_name}
                      hasEmail={!!tenant.email?.trim()}
                      hasPhone={!!tenant.phone?.trim()}
                    />
                  </div>
                )}
            </>
          )}
        </div>
      </div>

      {pendingAgreement && (
        <div className="mt-6 flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-white p-6 shadow-sm">
          <div>
            <h2 className="text-sm font-medium uppercase tracking-wide text-muted">
              Agreement
            </h2>
            <p className="mt-1 text-sm text-ink">
              Sent {formatDate(etDate(pendingAgreement.sentAt))}, not signed
              yet
              {pendingAgreement.expired ? " — the signing link has expired." : "."}
            </p>
          </div>
          <AgreementResend
            requestId={pendingAgreement.id}
            expired={pendingAgreement.expired}
          />
        </div>
      )}

      <div className="mt-6 rounded-2xl bg-white p-6 shadow-sm">
        <h2 className="text-sm font-medium uppercase tracking-wide text-muted">
          Emergency contact
        </h2>
        {emergency?.submitted_at ? (
          <dl className="mt-4 grid grid-cols-1 gap-y-3 text-sm sm:grid-cols-4">
            <div>
              <dt className="text-muted">Name</dt>
              <dd className="text-ink">{emergency.contact_name}</dd>
            </div>
            <div>
              <dt className="text-muted">Relationship</dt>
              <dd className="text-ink">{emergency.relationship}</dd>
            </div>
            <div>
              <dt className="text-muted">Phone</dt>
              <dd className="text-ink">
                <a href={`tel:${emergency.contact_phone}`} className="hover:text-accent-text">
                  {emergency.contact_phone}
                </a>
              </dd>
            </div>
            <div className="min-w-0">
              <dt className="text-muted">Email</dt>
              <dd className="truncate text-ink">
                <a href={`mailto:${emergency.contact_email}`} className="hover:text-accent-text">
                  {emergency.contact_email}
                </a>
              </dd>
            </div>
          </dl>
        ) : (
          <p className="mt-3 text-sm text-muted">
            {!emergency?.requested_at
              ? "Not collected yet."
              : emergencyLinkOpen && emergency.expires_at
                ? `Requested ${formatDate(etDate(emergency.requested_at))}, no response yet. The link expires ${formatDate(etDate(emergency.expires_at))}.`
                : `Requested ${formatDate(etDate(emergency.requested_at))}. The link expired with no response.`}
          </p>
        )}
      </div>

      {upcoming.length > 0 && (
        <section className="mt-10">
          <h2 className="text-xl tracking-tight text-ink">
            <span className="font-display text-accent-text">
              Upcoming tenancy
            </span>
          </h2>
          <ul className="mt-4 flex flex-col gap-3">
            {upcoming.map((t) => (
              <li
                key={t.id}
                className="flex flex-wrap items-start justify-between gap-3 rounded-2xl bg-white px-5 py-4 shadow-sm"
              >
                <div className="min-w-0 flex-1">
                  <p className="text-sm text-ink">
                    {unitTitle(t)} · {one(t.rooms)?.room_number ?? "—"}
                  </p>
                  <p className="text-xs text-muted">
                    Starts {formatDate(t.start_date)} ·{" "}
                    {fmtMoney(t.monthly_rent)}/mo
                  </p>
                </div>
                <span className="flex shrink-0 flex-wrap items-center gap-3">
                  {t.lease_pdf_path && (
                    <LeaseDownload
                      tenancyId={t.id}
                      unsigned={isUnsignedLeasePath(t.lease_pdf_path)}
                    />
                  )}
                  <LeaseUpload
                    tenancyId={t.id}
                    hasLease={!!t.lease_pdf_path}
                  />
                  <span className="rounded-full bg-accent/15 px-3 py-1 text-xs font-medium uppercase tracking-wide text-accent-text">
                    Reserved
                  </span>
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {ledgerTenancy && ledger && (
        <section className="mt-10">
          <LedgerActions
            heading={
              <div>
                <h2 className="text-xl tracking-tight text-ink">
                  <span className="font-display text-accent-text">Ledger</span>
                  {ledgerTenancy.status === "ended" && (
                    <span className="ml-2 rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 align-middle text-xs font-medium text-amber-800">
                      moved out{" "}
                      {ledgerTenancy.move_out_date
                        ? formatDate(ledgerTenancy.move_out_date)
                        : ""}
                    </span>
                  )}
                </h2>
                <p className="mt-1 text-xs text-muted">
                  Every rent charge, fee, and payment in one running balance
                  {ledgerInputs.length > 1
                    ? " — carried across every room this tenant has had."
                    : "."}
                  {ledger.availableCredit > 0.005
                    ? ` ${fmtMoney(ledger.availableCredit)} in credit.`
                    : ""}
                </p>
              </div>
            }
            exportHref={`/tenants/${tenant.id}/ledger/export`}
            tenancyId={ledgerTenancy.id}
            tenantId={tenant.id}
            defaultAmount={Number(ledgerTenancy.monthly_rent)}
            canAddCharge={ledgerAdmin}
          />

          {/* Summary — fee totals charged so far, plus the overall balance/credit. */}
          <h3 className="mt-4 px-1 text-xs font-medium uppercase tracking-wide text-muted">
            Summary
          </h3>
          <div className="mt-2 overflow-hidden rounded-2xl bg-white shadow-sm">
            <table className="w-full text-sm">
              <tbody>
                {summaryRows.map((r) => (
                  <tr key={r.label} className="border-b border-stone/30">
                    <td className="px-5 py-3 text-muted">{r.label}</td>
                    <td className="px-5 py-3 text-right tabular-nums text-ink">
                      {fmtMoney(r.amount)}
                      {r.detail && (
                        <span className="block text-xs text-muted">
                          {r.detail}
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
                <tr className="bg-cream/40">
                  <td className="px-5 py-3 font-medium text-ink">
                    {ledger.netBalance < -0.005 ? "Credit" : "Balance"}
                  </td>
                  <td className="px-5 py-3 text-right tabular-nums font-medium">
                    <BalanceCell n={ledger.netBalance} />
                  </td>
                </tr>
              </tbody>
            </table>
          </div>

          {/* Running ledger — oldest first, balance carried down. */}
          <h3 className="mt-4 px-1 text-xs font-medium uppercase tracking-wide text-muted">
            Transactions
          </h3>
          {ledgerEntries.length === 0 ? (
            <p className="mt-2 rounded-2xl bg-white px-6 py-10 text-center text-sm text-muted shadow-sm">
              No charges or payments yet.
            </p>
          ) : (
            <div className="mt-2 overflow-x-auto rounded-2xl bg-white shadow-sm">
              <table className="w-full text-sm">
                <thead className="bg-warm/60 text-left text-xs uppercase tracking-wide text-muted">
                  <tr>
                    <th className="whitespace-nowrap px-5 py-3 font-medium">
                      Date
                    </th>
                    {/* Takes the slack so the numeric columns stay snug
                        against the right edge. */}
                    <th className="w-full px-5 py-3 font-medium">
                      Description
                    </th>
                    <th className="whitespace-nowrap px-5 py-3 text-right font-medium">
                      Charge
                    </th>
                    <th className="whitespace-nowrap px-5 py-3 text-right font-medium">
                      Payment
                    </th>
                    <th className="whitespace-nowrap px-5 py-3 text-right font-medium">
                      Balance
                    </th>
                    <th className="px-5 py-3">
                      <span className="sr-only">Actions</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {ledgerEntries.map((e) => (
                    <tr key={e.id} className="border-t border-stone/40">
                      <td className="whitespace-nowrap px-5 py-3 align-top text-ink">
                        {formatDate(e.date)}
                      </td>
                      {/* Bank-imported payments carry the raw wire memo, which
                          runs to several lines and dwarfs every other row.
                          Clamp it to two and keep the full text on hover. */}
                      <td
                        className="px-5 py-3 align-top text-ink"
                        title={e.description}
                      >
                        {e.billId ? (
                          <Link
                            href={`/utilities?bill=${e.billId}`}
                            title="Open the utility bill behind this charge"
                            className="line-clamp-2 break-words underline decoration-stone underline-offset-2 hover:text-accent-text"
                          >
                            {e.description}
                          </Link>
                        ) : (
                          <span className="line-clamp-2 break-words">
                            {e.description}
                          </span>
                        )}
                        {e.unit && (
                          <span className="mt-0.5 block text-xs text-muted">
                            {e.unit}
                          </span>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-5 py-3 text-right align-top tabular-nums text-ink">
                        {e.charge > 0 ? fmtMoney(e.charge) : ""}
                      </td>
                      <td className="whitespace-nowrap px-5 py-3 text-right align-top tabular-nums text-accent-text">
                        {e.payment > 0 ? `−${fmtMoney(e.payment)}` : ""}
                      </td>
                      <td className="whitespace-nowrap px-5 py-3 text-right align-top tabular-nums">
                        <BalanceCell n={e.balance} />
                      </td>
                      <td className="px-5 py-3 text-right align-top">
                        {e.deletable === "payment" && ledgerAdmin ? (
                          <DeletePaymentButton
                            paymentId={e.refIds[0]}
                            tenantId={tenant.id}
                          />
                        ) : e.deletable === "charge" && ledgerAdmin ? (
                          <DeleteChargeButton
                            chargeIds={e.refIds}
                            tenantId={tenant.id}
                          />
                        ) : null}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {past.length > 0 && (
        <section className="mt-10">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-xl tracking-tight text-ink">
              <span className="font-display text-accent-text">
                Past tenancies
              </span>
            </h2>
            {canStartNew && (
              <StartTenancyDialog
                tenantId={tenant.id}
                tenantName={tenant.full_name}
                rooms={assignableRooms}
              />
            )}
          </div>
          <ul className="mt-4 flex flex-col gap-3">
            {past.map((t) => (
              <li
                key={t.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-white px-5 py-4 shadow-sm"
              >
                <div className="min-w-0 flex-1">
                  <p className="text-sm text-ink">
                    {unitTitle(t)} · {one(t.rooms)?.room_number ?? "—"}
                  </p>
                  <p className="text-xs text-muted">
                    {formatDate(t.start_date)} – {formatDate(t.move_out_date)} ·{" "}
                    {fmtMoney(t.monthly_rent)}/mo
                  </p>
                </div>
                <span className="flex shrink-0 flex-wrap items-center gap-3">
                  {t.lease_pdf_path && (
                    <LeaseDownload
                      tenancyId={t.id}
                      unsigned={isUnsignedLeasePath(t.lease_pdf_path)}
                    />
                  )}
                  <LeaseUpload
                    tenancyId={t.id}
                    hasLease={!!t.lease_pdf_path}
                  />
                  {ledgerAdmin && (
                    <ReactivateTenancyButton
                      tenancyId={t.id}
                      tenantId={tenant.id}
                      label="Undo move-out"
                    />
                  )}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {ledgerAdmin && (
        <section className="mt-16 border-t border-stone/60 pt-6">
          <DeleteTenantButton id={tenant.id} name={tenant.full_name} />
        </section>
      )}
    </div>
  );
}
