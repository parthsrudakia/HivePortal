import Link from "next/link";
import { Suspense } from "react";
import { getSessionUser } from "@/lib/session";
import { hasPermission } from "@/lib/section-access";
import { one } from "@/lib/relations";
import { SearchInput } from "@/components/search-input";
import { KpiRowSkeleton, TableSkeleton } from "@/components/section-skeletons";
import { BalanceFilter, NewMoveInsFilter } from "./balance-filter";
import { RentReminderButton } from "./rent-reminder-button";
import { computeLedger, depositReturn } from "@/lib/rent";
import {
  LedgerDataError,
  latestStayPerTenant,
  tenantLedger,
} from "@/lib/rent-data";
import { addDaysISO, todayISO } from "@/lib/date";
import { billsByUnit, utilityCoverage } from "@/lib/utility-coverage";
import { isMaster } from "@/lib/access";
import { OverageAlertsPopup, type OverageAlert } from "./overage-alerts";
import { FormerTenants, type FormerTenantRow } from "./former-tenants";
import { UpcomingTenants, type UpcomingTenantRow } from "./upcoming-tenants";
import {
  UpcomingMoveOuts,
  type RoomStatus,
  type UpcomingMoveOutRow,
} from "./upcoming-moveouts";
import {
  TenantsExplorer,
  type TrackerRow,
  type VacantProperty,
} from "./tenants-explorer";
import {
  getActiveTenancies,
  getAllProperties,
  getCoverageBills,
  getEndedTenancies,
  getUpcomingTenancies,
  getOverageAlerts,
  getSidecars,
  getTenantLedgers,
  getRowsWithStatus,
  getTenantsReminderInfo,
} from "./data";

export const dynamic = "force-dynamic";
// sendBalanceReminders (see actions.ts) sends an email + SMS per owing tenant,
// strictly serial (~2s each), so a full roster can outrun Vercel's default
// timeout and get hard-killed mid-send. Match the rent-reminder cron's 60s
// ceiling so the whole book can go out in one invocation. Per the Next docs,
// maxDuration set at the page level covers all Server Actions used on it.
export const maxDuration = 60;

// Exact cents: balances are money, never a rounded approximation.
function fmtMoney(n: number) {
  return `$${n.toLocaleString(undefined, { maximumFractionDigits: 2 })}`;
}

function unitLabel(p: {
  building_name: string | null;
  street_address: string;
  unit_number: string;
}) {
  return `${p.building_name?.trim() || p.street_address} Apt ${p.unit_number}`;
}

// Utility-overage shares that hit already-moved-out tenants pop up for the
// admin until acknowledged (their share was not posted to any ledger).
async function OverageAlertsSlot() {
  const [user, { data: overageAlertRows }] = await Promise.all([
    getSessionUser(),
    getOverageAlerts(),
  ]);
  if (!isMaster(user?.email)) return null;
  const alerts = (overageAlertRows ?? []) as OverageAlert[];
  if (alerts.length === 0) return null;
  return <OverageAlertsPopup alerts={alerts} />;
}

async function RentKpisSection() {
  const [{ rows }, reminderInfo] = await Promise.all([
    getRowsWithStatus(),
    getTenantsReminderInfo(),
  ]);
  if (rows.length === 0) return null;

  // Only users with Financial edits see the aggregate collection
  // totals and per-tenant "paid" amounts. Everyone else still sees each
  // tenant's rent and pending balance.
  const admin = await hasPermission("ledger");
  const expectedTotal = rows.reduce((s, r) => s + r.due, 0);
  // Rent money only — security_deposit charges applied this cycle are
  // deducted per tenancy (Zelle deposits arrive typed "rent"; the applied
  // charge is what marks them as deposit money, see RowWithStatus).
  const paidTotal = rows.reduce((s, r) => s + r.rentPaidThisMonth, 0);
  const outstandingTotal = rows.reduce(
    (s, r) => s + Math.max(0, r.balance),
    0,
  );
  const depositTotal = rows.reduce(
    (s, r) => s + Number(r.security_deposit ?? 0),
    0,
  );
  const depositCollected = rows.reduce(
    (s, r) => s + r.depositCollectedThisMonth,
    0,
  );
  const {
    outstandingCount,
    outstandingTenants,
    lastBalanceText,
    lastBalanceEmailText,
    lastBalanceSmsText,
  } = reminderInfo;

  const pct =
    expectedTotal > 0
      ? Math.min(100, Math.round((paidTotal / expectedTotal) * 100))
      : 0;
  const fullyPaid = paidTotal >= expectedTotal && expectedTotal > 0;

  return (
    <>
      <section className="mt-6 grid grid-cols-1 gap-4 lg:grid-cols-3">
        {/* The four money tiles stack 2×2 to the left of Outstanding. */}
        {admin && (
          <div className="grid auto-rows-fr grid-cols-1 gap-4 sm:grid-cols-2 lg:col-span-2">
            <div className="flex flex-col justify-center rounded-2xl bg-white p-5 shadow-sm ring-1 ring-stone/30 transition hover:-translate-y-0.5 hover:shadow-md hover:ring-accent/40">
              <p className="text-xs font-medium uppercase tracking-wide text-muted">
                Expected this month:
              </p>
              <p className="mt-1 text-lg font-semibold tabular-nums text-ink">
                {fmtMoney(expectedTotal)}
              </p>
            </div>
            <div className="flex flex-col justify-center rounded-2xl bg-white p-5 shadow-sm ring-1 ring-stone/30 transition hover:-translate-y-0.5 hover:shadow-md hover:ring-accent/40">
              <p className="text-xs font-medium uppercase tracking-wide text-muted">
                Collected:
              </p>
              <p className="mt-1 text-lg font-semibold tabular-nums text-ink">
                {fmtMoney(paidTotal)}
              </p>
            </div>
            <div className="flex flex-col justify-center rounded-2xl bg-white p-5 shadow-sm ring-1 ring-stone/30 transition hover:-translate-y-0.5 hover:shadow-md hover:ring-accent/40">
              <p className="text-xs font-medium uppercase tracking-wide text-muted">
                Security deposit collected this month:
              </p>
              <p className="mt-1 text-lg font-semibold tabular-nums text-ink">
                {fmtMoney(depositCollected)}
              </p>
            </div>
            <div className="flex flex-col justify-center rounded-2xl bg-white p-5 shadow-sm ring-1 ring-stone/30 transition hover:-translate-y-0.5 hover:shadow-md hover:ring-accent/40">
              <p className="text-xs font-medium uppercase tracking-wide text-muted">
                Total security deposit with you:
              </p>
              <p className="mt-1 text-lg font-semibold tabular-nums text-ink">
                {fmtMoney(depositTotal)}
              </p>
            </div>
          </div>
        )}
        {/* Outstanding card: the total is admin-only, but the balance
            reminders + last-sent stay visible to everyone. Raised above the
            sections below so the exclude picker isn't painted over. */}
        <div className="relative z-10 rounded-2xl bg-white p-5 shadow-sm ring-1 ring-stone/30 transition hover:-translate-y-0.5 hover:shadow-md hover:ring-accent/40">
          {admin ? (
            <>
              <p className="text-xs font-medium uppercase tracking-wide text-muted">
                Total outstanding:
              </p>
              <p className="mt-1 text-lg font-semibold tabular-nums text-ink">
                {fmtMoney(outstandingTotal)}
              </p>
            </>
          ) : (
            <p className="text-xs font-medium uppercase tracking-wide text-muted">
              Balance reminders
            </p>
          )}
          <RentReminderButton
            minimal
            outstandingCount={outstandingCount}
            outstandingTenants={outstandingTenants}
            lastGeneralText={null}
            lastBalanceText={lastBalanceText}
            lastBalanceEmailText={lastBalanceEmailText}
            lastBalanceSmsText={lastBalanceSmsText}
          />
        </div>
      </section>

      {admin && (
        <section className="mt-4 rounded-2xl bg-white p-4 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="flex flex-wrap items-baseline gap-2">
              <span className="uppercase tracking-wide text-muted">
                Collected this month
              </span>
              <span
                className={`tabular-nums ${fullyPaid ? "text-green-700" : "text-ink"}`}
              >
                {fmtMoney(paidTotal)}
                <span className="text-muted"> / {fmtMoney(expectedTotal)}</span>
              </span>
            </span>
            <span className="tabular-nums text-muted">{pct}%</span>
          </div>
          <div className="relative mt-2 h-2.5 w-full overflow-hidden rounded-full bg-warm/60">
            <div
              className={`absolute inset-y-0 left-0 rounded-full ${fullyPaid ? "bg-green-600" : "bg-accent"}`}
              style={{ width: `${pct}%` }}
            />
          </div>
        </section>
      )}
    </>
  );
}

async function SideListsSection() {
  const [endedRes, upcomingRes, activeRes, sidecars, tl, coverageBills] =
    await Promise.all([
      getEndedTenancies(),
      getUpcomingTenancies(),
      getActiveTenancies(),
      getSidecars(),
      getTenantLedgers(),
      getCoverageBills(),
    ]);
  const unitBills = billsByUnit(coverageBills);
  // Are the unit's electric/gas bills in for the whole stay, so the balance
  // can be settled without another overage landing later?
  const coverageFor = (t: EndedRow) => {
    const room = one(t.rooms);
    if (!room || !t.move_out_date) return undefined;
    return utilityCoverage(unitBills.get(room.property_id ?? "") ?? [], {
      startDate: t.start_date,
      moveOutDate: t.move_out_date,
      hasAc: room.has_ac,
    });
  };
  // Money integrity: a failed tenancy read throws instead of rendering a
  // tracker with rows (and their balances) silently missing.
  for (const [what, res] of [
    ["ended tenancies", endedRes],
    ["upcoming tenancies", upcomingRes],
    ["active tenancies", activeRes],
  ] as const) {
    if (res.error) throw new LedgerDataError(what, res.error.message);
  }
  const { data: endedData } = endedRes;
  const { data: upcomingData } = upcomingRes;
  const { data: activeData } = activeRes;
  const { charges, allocations, rentChanges } = sidecars;
  const today = todayISO();

  // Departed tenants who still owe: same ledger math as the active rows.
  type EndedRow = {
    id: string;
    monthly_rent: number;
    first_month_rent: number | null;
    last_month_rent: number | null;
    security_deposit: number | null;
    start_date: string;
    move_out_date: string | null;
    paused_at: string | null;
    balance_dismissed_at: string | null;
    room_id: string | null;
    deposit_returned_amount: number | null;
    deposit_returned_at: string | null;
    deposit_returned_by: string | null;
    tenants:
      | { id: string; full_name: string }
      | { id: string; full_name: string }[]
      | null;
    rooms:
      | {
          room_number: string | null;
          pending_tenant: boolean;
          has_ac: boolean;
          property_id: string | null;
          properties:
            | { building_name: string | null; street_address: string; unit_number: string }
            | { building_name: string | null; street_address: string; unit_number: string }[]
            | null;
        }
      | {
          room_number: string | null;
          pending_tenant: boolean;
          has_ac: boolean;
          property_id: string | null;
          properties:
            | { building_name: string | null; street_address: string; unit_number: string }
            | { building_name: string | null; street_address: string; unit_number: string }[]
            | null;
        }[]
      | null;
    payments: { amount: number; paid_on: string; payment_type: string }[];
  };
  // One ledger per tenant: a departed tenant's balance is their tenant-wide
  // position. Tenants who moved to another room aren't "moved out" — their
  // balance shows on the active row instead. Someone with several ended stays
  // is listed once, under the stay they left last.
  const formerRows: FormerTenantRow[] = latestStayPerTenant(
    (endedData ?? []) as EndedRow[],
    (t) => one(t.tenants)?.id,
  )
    .map((t) => {
      const tenant = one(t.tenants);
      const { netBalance } = tenantLedger(tl, tenant?.id, () =>
        computeLedger(
          t,
          t.payments ?? [],
          charges.get(t.id) ?? [],
          allocations.get(t.id) ?? [],
          today,
          rentChanges.get(t.id) ?? [],
        ),
      );
      const room = one(t.rooms);
      const property = one(room?.properties ?? null);
      return {
        tenancyId: t.id,
        tenantId: tenant?.id ?? "",
        name: tenant?.full_name ?? "—",
        unitLabel: property ? unitLabel(property) : null,
        roomLabel: room?.room_number ?? null,
        movedOut: t.move_out_date,
        utilities: coverageFor(t),
        balance: netBalance,
        dismissed: !!t.balance_dismissed_at,
      };
    })
    .filter(
      (r) =>
        r.tenantId && r.balance > 0.005 && !tl.activeTenants.has(r.tenantId),
    )
    .sort((a, b) => b.balance - a.balance);

  type UpcomingQueryRow = {
    id: string;
    start_date: string;
    monthly_rent: number;
    room_id: string | null;
    tenants:
      | { id: string; full_name: string }
      | { id: string; full_name: string }[]
      | null;
    rooms:
      | {
          room_number: string | null;
          properties:
            | { building_name: string | null; street_address: string; unit_number: string }
            | { building_name: string | null; street_address: string; unit_number: string }[]
            | null;
        }
      | {
          room_number: string | null;
          properties:
            | { building_name: string | null; street_address: string; unit_number: string }
            | { building_name: string | null; street_address: string; unit_number: string }[]
            | null;
        }[]
      | null;
  };
  const upcomingRows: UpcomingTenantRow[] = (
    (upcomingData ?? []) as UpcomingQueryRow[]
  )
    .map((t) => {
      const tenant = one(t.tenants);
      const room = one(t.rooms);
      const property = one(room?.properties ?? null);
      return {
        tenancyId: t.id,
        tenantId: tenant?.id ?? "",
        name: tenant?.full_name ?? "—",
        unitLabel: property ? unitLabel(property) : null,
        roomLabel: room?.room_number ?? null,
        startDate: t.start_date,
        monthlyRent: Number(t.monthly_rent),
      };
    })
    .filter((r) => r.tenantId);

  // Still-active tenants with a scheduled move-out of today or later — the
  // cron only flips them to 'ended' after the date passes. Reuses the
  // request-cached active-tenancies query already fetched by the tracker.
  const moveOutRows: UpcomingMoveOutRow[] = (activeData ?? [])
    .filter((t) => t.move_out_date && t.move_out_date >= today)
    .map((t) => {
      const tenant = one(t.tenants);
      const room = one(t.rooms);
      const property = one(room?.properties ?? null);
      return {
        tenancyId: t.id,
        tenantId: tenant?.id ?? "",
        name: tenant?.full_name ?? "—",
        unitLabel: property ? unitLabel(property) : null,
        roomLabel: room?.room_number ?? null,
        moveOutDate: t.move_out_date as string,
        monthlyRent: Number(t.monthly_rent),
      };
    })
    .filter((r) => r.tenantId)
    .sort((a, b) => a.moveOutDate.localeCompare(b.moveOutDate));

  // Ended tenancies whose last day fell in the previous calendar month (in
  // December: any day in November), most recent first. Tenants who just
  // moved to another room aren't departures.
  const thisMonthStart = `${today.slice(0, 7)}-01`;
  const pastMonthStart = `${addDaysISO(thisMonthStart, -1).slice(0, 7)}-01`;
  const pastMonthName = new Date(`${pastMonthStart}T00:00:00Z`).toLocaleString(
    "en-US",
    { month: "long", timeZone: "UTC" },
  );
  const endedRows = (endedData ?? []) as EndedRow[];

  // Who holds each room now: active tenancies first, then upcoming move-ins
  // (an active occupant wins over a future one). A transfer is an incoming
  // tenant with an ended tenancy in some other room.
  type Occupant = {
    tenantId: string;
    name: string;
    startDate: string;
    upcoming: boolean;
  };
  const occupantByRoom = new Map<string, Occupant>();
  for (const t of (upcomingData ?? []) as UpcomingQueryRow[]) {
    const tenant = one(t.tenants);
    if (!t.room_id || !tenant) continue;
    const prev = occupantByRoom.get(t.room_id);
    if (prev && prev.startDate <= t.start_date) continue;
    occupantByRoom.set(t.room_id, {
      tenantId: tenant.id,
      name: tenant.full_name,
      startDate: t.start_date,
      upcoming: true,
    });
  }
  for (const t of activeData ?? []) {
    const tenant = one(t.tenants);
    const roomId = one(t.rooms)?.id;
    if (!roomId || !tenant) continue;
    occupantByRoom.set(roomId, {
      tenantId: tenant.id,
      name: tenant.full_name,
      startDate: t.start_date,
      upcoming: false,
    });
  }
  const endedRoomsByTenant = new Map<string, Set<string>>();
  for (const t of endedRows) {
    const tid = one(t.tenants)?.id;
    if (!tid || !t.room_id) continue;
    const set = endedRoomsByTenant.get(tid) ?? new Set<string>();
    set.add(t.room_id);
    endedRoomsByTenant.set(tid, set);
  }
  const roomStatusFor = (t: EndedRow): RoomStatus => {
    const occ = t.room_id ? occupantByRoom.get(t.room_id) : undefined;
    if (occ) {
      const priorRooms = endedRoomsByTenant.get(occ.tenantId);
      const transferred =
        !!priorRooms && [...priorRooms].some((r) => r !== t.room_id);
      return {
        kind: transferred ? "transfer" : "new",
        tenantId: occ.tenantId,
        name: occ.name,
        startDate: occ.startDate,
        upcoming: occ.upcoming,
      };
    }
    if (one(t.rooms)?.pending_tenant) return { kind: "pending" };
    return { kind: "inventory" };
  };

  const pastMoveOutRows: UpcomingMoveOutRow[] = endedRows
    .filter(
      (t) =>
        t.move_out_date &&
        t.move_out_date >= pastMonthStart &&
        t.move_out_date < thisMonthStart,
    )
    .map((t) => {
      const tenant = one(t.tenants);
      const room = one(t.rooms);
      const property = one(room?.properties ?? null);
      return {
        tenancyId: t.id,
        tenantId: tenant?.id ?? "",
        name: tenant?.full_name ?? "—",
        unitLabel: property ? unitLabel(property) : null,
        roomLabel: room?.room_number ?? null,
        moveOutDate: t.move_out_date as string,
        monthlyRent: Number(t.monthly_rent),
        roomStatus: roomStatusFor(t),
        utilities: coverageFor(t),
        returned:
          t.deposit_returned_amount == null
            ? null
            : {
                amount: Number(t.deposit_returned_amount),
                at: t.deposit_returned_at,
                by: t.deposit_returned_by,
              },
        // Tenant-wide, like the balance: deposit charged ± what's owed.
        refund: tenant?.id
          ? depositReturn(
              tl.inputs.get(tenant.id) ?? [],
              tl.ledgers.get(tenant.id)?.netBalance ?? 0,
              today,
            )
          : undefined,
      };
    })
    .filter((r) => r.tenantId && !tl.activeTenants.has(r.tenantId))
    .sort((a, b) => b.moveOutDate.localeCompare(a.moveOutDate));

  const canLedger = await hasPermission("ledger");
  return (
    <>
      <UpcomingTenants rows={upcomingRows} />
      <UpcomingMoveOuts rows={moveOutRows} />
      <UpcomingMoveOuts
        rows={pastMoveOutRows}
        past
        monthName={pastMonthName}
        canMarkReturned={canLedger}
      />
      <FormerTenants rows={formerRows} canDismiss={canLedger} />
    </>
  );
}

async function TenantTrackerSection() {
  const [{ rows, error }, { data: allProps }, endedRes] = await Promise.all([
    getRowsWithStatus(),
    getAllProperties(),
    getEndedTenancies(),
  ]);

  if (error) {
    return <p className="mt-6 text-sm text-red-700">{error.message}</p>;
  }

  const admin = await hasPermission("ledger");

  // "New move-ins" filter: tenancies that started this calendar month. A
  // tenant with an earlier, ended stay changed rooms (or came back), so they
  // aren't new.
  const monthStart = `${todayISO().slice(0, 7)}-01`;
  const hadEarlierStay = new Set<string>();
  for (const t of endedRes.data ?? []) {
    const tid = one(t.tenants)?.id;
    if (tid) hadEarlierStay.add(tid);
  }

  const trackerRows: TrackerRow[] = rows.map((r) => {
    const tenant = one(r.tenants);
    const room = one(r.rooms);
    const p = one(room?.properties ?? null);
    return {
      id: r.id,
      tenant_id: r.tenant_id,
      tenant_name: tenant?.full_name ?? "—",
      tenant_email: tenant?.email ?? null,
      tenant_phone: tenant?.phone ?? null,
      move_out_date: r.move_out_date,
      start_date: r.start_date,
      newMoveIn:
        r.start_date >= monthStart && !hadEarlierStay.has(r.tenant_id),
      room_number: room?.room_number ?? null,
      due: r.due,
      paid: r.paidThisMonth,
      balance: r.balance,
      paused: !!r.paused_at,
      unitLabel: p ? unitLabel(p) : "Unassigned",
      groupLabel: p ? unitLabel(p) : "Unassigned",
      propertyId: p?.id ?? null,
      haystack: [
        tenant?.full_name,
        tenant?.email,
        tenant?.phone,
        room?.room_number,
        p?.building_name,
        p?.street_address,
        p?.unit_number,
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase(),
    };
  });

  const vacantProperties: VacantProperty[] = (allProps ?? []).map((p) => ({
    id: p.id,
    label: unitLabel(p),
    haystack: [p.building_name, p.street_address, p.unit_number]
      .filter(Boolean)
      .join(" ")
      .toLowerCase(),
  }));

  return (
    <TenantsExplorer
      rows={trackerRows}
      vacantProperties={vacantProperties}
      admin={admin}
    />
  );
}

export default function TenantsPage() {
  return (
    <div className="mx-auto w-full max-w-6xl">
      <Suspense fallback={null}>
        <OverageAlertsSlot />
      </Suspense>

      <header className="flex flex-wrap items-end justify-between gap-3 border-b border-stone/60 pb-6">
        <div>
          <h1 className="text-3xl tracking-tight text-ink">
            Rent <span className="font-display text-accent-text">Tracker</span>
          </h1>
          <p className="mt-1 text-sm text-muted">
            Active tenancies and their rent status for the current month.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <Link
            href="/tenants/history"
            className="text-xs uppercase tracking-wide text-ink hover:text-accent-text"
          >
            Past tenants
          </Link>
          <Link
            href="/properties/new"
            className="rounded-full bg-ink px-4 py-2 text-sm font-medium text-white shadow-sm transition hover:bg-accent-dark"
          >
            Add property
          </Link>
          <Link
            href="/tenants/new"
            className="rounded-full bg-ink px-4 py-2 text-sm font-medium text-white shadow-sm transition hover:bg-accent-dark"
          >
            Add tenant
          </Link>
        </div>
      </header>

      <Suspense
        fallback={
          <div className="mt-6">
            <KpiRowSkeleton />
          </div>
        }
      >
        <RentKpisSection />
      </Suspense>

      <Suspense fallback={null}>
        <SideListsSection />
      </Suspense>

      <div className="mt-6 flex flex-wrap items-center gap-3">
        <SearchInput
          placeholder="Search by tenant, email, phone, or unit…"
          ariaLabel="Search tenants"
        />
        <BalanceFilter />
        <NewMoveInsFilter />
      </div>

      <Suspense
        fallback={
          <div className="mt-6">
            <TableSkeleton rows={8} />
          </div>
        }
      >
        <TenantTrackerSection />
      </Suspense>
    </div>
  );
}
