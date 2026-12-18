"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { toast } from "sonner";
import { setDepositReturned } from "./actions";
import { formatDate } from "@/lib/date";
import type { UtilityCoverage } from "@/lib/utility-coverage";

export type UpcomingMoveOutRow = {
  tenancyId: string;
  tenantId: string;
  name: string;
  unitLabel: string | null;
  roomLabel: string | null;
  moveOutDate: string;
  monthlyRent: number;
  /** Past move-outs only: what has happened to the room since. */
  roomStatus?: RoomStatus;
  /** Past move-outs only: are the unit's utility bills in for the stay? */
  utilities?: UtilityCoverage;
  /** Past move-outs only: deposit to give back (deposit charged ± balance). */
  /** Past move-outs only: the "deposit given back" tick (null = not ticked). */
  returned?: { amount: number; at: string | null; by: string | null } | null;
  refund?: {
    deposit: number;
    balance: number;
    toReturn: number;
    /** False when the ledger has no deposit charge — needs a manual check. */
    hasDepositCharge: boolean;
  };
};

export type RoomStatus =
  | { kind: "inventory" }
  | { kind: "pending" }
  | {
      kind: "new" | "transfer";
      tenantId: string;
      name: string;
      startDate: string;
      upcoming: boolean;
    };

function RoomStatusLine({ status }: { status: RoomStatus }) {
  if (status.kind === "inventory") {
    return (
      <Link href="/inventory" className="text-accent-text hover:underline">
        In inventory
      </Link>
    );
  }
  if (status.kind === "pending") {
    return (
      <Link href="/tenants/new" className="text-accent-text hover:underline">
        Waiting for tenant info on Add tenant
      </Link>
    );
  }
  const label =
    status.kind === "transfer" ? "Transferred tenant" : "New tenant";
  return (
    <span className="text-ink/80">
      {label}:{" "}
      <Link
        href={`/tenants/${status.tenantId}`}
        className="text-ink hover:text-accent-text"
      >
        {status.name}
      </Link>
      {status.upcoming && (
        <span className="text-muted">
          {" "}
          · moves in {formatDate(status.startDate)}
        </span>
      )}
    </span>
  );
}

function fmtMoney(n: number) {
  return `$${n.toLocaleString(undefined, { maximumFractionDigits: 2 })}`;
}

type Refund = NonNullable<UpcomingMoveOutRow["refund"]>;

/** "$1,875 deposit − $64.23 owed": where the amount to return comes from. */
function depositMaths({ deposit, balance }: Refund) {
  const balancePart =
    balance > 0.005
      ? ` − ${fmtMoney(balance)} owed`
      : balance < -0.005
        ? ` + ${fmtMoney(-balance)} credit`
        : "";
  return `${fmtMoney(deposit)} deposit${balancePart}`;
}

function RefundAmount({ refund }: { refund: Refund | undefined }) {
  const toReturn = refund?.toReturn ?? 0;
  if (toReturn > 0.005) {
    return (
      <span className="font-medium text-green-700">{fmtMoney(toReturn)}</span>
    );
  }
  if (toReturn < -0.005) {
    return (
      <span className="font-medium text-red-700">
        Owes {fmtMoney(-toReturn)}
      </span>
    );
  }
  return <span className="text-muted">Nothing to return</span>;
}

/** Past move-outs are grouped by what the team has to do next. */
type GroupKey = "ready" | "waiting" | "check";

const GROUPS: {
  key: GroupKey;
  title: string;
  hint: string;
  tone: string;
  dot: string;
}[] = [
  {
    key: "ready",
    title: "Ready to return",
    hint: "utility bills are in for the whole stay",
    tone: "text-green-800",
    dot: "bg-green-600",
  },
  {
    key: "waiting",
    title: "Waiting on utility bills",
    hint: "don't settle yet",
    tone: "text-amber-800",
    dot: "bg-amber-500",
  },
  {
    key: "check",
    title: "Needs a check",
    hint: "no deposit charge in the ledger",
    tone: "text-red-700",
    dot: "bg-red-600",
  },
];

function groupOf(r: UpcomingMoveOutRow): GroupKey {
  if (r.refund && !r.refund.hasDepositCharge) return "check";
  if (r.utilities && r.utilities.status !== "covered") return "waiting";
  return "ready";
}

/** One compact line: tenant and room, a short note, who has the room now
 * (past) or the move-out date (upcoming), then the amount. */
function MoveOutRow({
  r,
  past,
  group,
  canMarkReturned = false,
}: {
  r: UpcomingMoveOutRow;
  past: boolean;
  group?: GroupKey;
  canMarkReturned?: boolean;
}) {
  // "Deposit given back" tick: a tally only, saved on the tenancy. Ticking
  // records what is due; the amount can then be clicked and changed.
  const due = Math.max(r.refund?.toReturn ?? 0, 0);
  const [given, setGiven] = useState<number | null>(r.returned?.amount ?? null);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const [saving, startSaving] = useTransition();
  const ticked = given !== null || editing;

  const save = (amount: number | null) => {
    const before = given;
    setGiven(amount);
    setEditing(false);
    startSaving(async () => {
      const res = await setDepositReturned(r.tenancyId, amount);
      if (res.error) {
        setGiven(before);
        toast.error(res.error);
      }
    });
  };
  const openEditor = () => {
    setDraft(given !== null ? String(given) : "");
    setEditing(true);
  };
  const commitDraft = () => {
    const text = draft.replace(/[$,\s]/g, "");
    const amount = Number(text);
    if (text === "") return setEditing(false); // nothing typed: leave as it was
    if (!Number.isFinite(amount) || amount < 0) {
      toast.error("Enter a valid amount.");
      return;
    }
    save(amount);
  };
  // Only worth pointing out when there is a known amount due to compare with.
  const gap = given !== null && r.refund?.hasDepositCharge ? given - due : 0;

  // The note says why the row sits in its group; the rest is in the hover.
  const note =
    group === "check" ? (
      <Link
        href={`/tenants/${r.tenantId}`}
        className="font-medium text-amber-800 hover:underline"
      >
        Check the full ledger
      </Link>
    ) : group === "waiting" && r.utilities?.detail ? (
      // Why it is waiting ("Bills logged through 11/25/26"): the thing to
      // act on, so it stands out from the muted text around it.
      <span className="rounded-md bg-amber-100 px-1.5 py-0.5 font-medium text-amber-900">
        {capitalize(r.utilities.detail)}
      </span>
    ) : group === "ready" && r.refund && Math.abs(r.refund.balance) > 0.005 ? (
      depositMaths(r.refund)
    ) : null;

  const hover = past
    ? [
        r.refund?.hasDepositCharge ? depositMaths(r.refund) : null,
        r.utilities
          ? r.utilities.status === "covered"
            ? "Full Utility Period Covered"
            : "Full Utility Period Coverage Pending"
          : null,
        r.utilities?.detail || null,
        r.returned
          ? `Marked returned${r.returned.at ? ` ${formatDate(r.returned.at.slice(0, 10))}` : ""}${r.returned.by ? ` by ${r.returned.by}` : ""}`
          : null,
        `Moved out ${formatDate(r.moveOutDate)}`,
      ]
        .filter(Boolean)
        .join(" · ")
    : undefined;

  const amount = (
    <>
      {past && editing ? (
        <input
          autoFocus
          inputMode="decimal"
          value={draft}
          placeholder="Amount"
          aria-label={`Amount given back to ${r.name}`}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={commitDraft}
          onKeyDown={(e) => {
            if (e.key === "Enter") commitDraft();
            if (e.key === "Escape") setEditing(false);
          }}
          className="w-28 rounded-lg border border-stone bg-white px-2 py-1 text-sm outline-none focus:border-accent"
        />
      ) : past && given !== null ? (
        <>
          <button
            type="button"
            disabled={!canMarkReturned}
            onClick={openEditor}
            title={canMarkReturned ? "Click to change the amount" : undefined}
            className="font-medium text-ink enabled:hover:text-accent-text"
          >
            Returned {fmtMoney(given)}
          </button>
          {Math.abs(gap) > 0.005 && (
            <span className="block text-xs text-amber-800">
              {fmtMoney(Math.abs(gap))} {gap < 0 ? "less" : "more"} than due
            </span>
          )}
        </>
      ) : past ? (
        <RefundAmount refund={r.refund} />
      ) : (
        <span className="text-ink/80">{fmtMoney(r.monthlyRent)}/mo</span>
      )}
    </>
  );

  return (
    <li
      title={hover}
      className={`grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-5 gap-y-1 px-5 py-3 ${
        past
          ? "md:grid-cols-[12rem_minmax(0,1.5fr)_minmax(0,1.1fr)_minmax(0,1.1fr)]"
          : "md:grid-cols-[minmax(0,1.5fr)_minmax(0,1.1fr)_minmax(0,1.1fr)_10rem]"
      }`}
    >
      {/* Past: the tick and the amount it is about sit together, first. */}
      {past && (
        <div className="col-span-2 flex min-w-0 items-center gap-3 tabular-nums md:col-span-1">
          <input
            type="checkbox"
            checked={ticked}
            disabled={!canMarkReturned || saving}
            aria-label={`Deposit given back to ${r.name}`}
            title={
              canMarkReturned
                ? "Tick once the deposit is given back"
                : "Only ledger operators can tick this"
            }
            onChange={(e) => {
              if (!e.target.checked) save(null);
              // Nothing known to be due: ask for the amount instead of saving $0.
              else if (due > 0.005) save(due);
              else openEditor();
            }}
            className="size-4 shrink-0 cursor-pointer accent-accent disabled:cursor-not-allowed"
          />
          <div className="min-w-0">{amount}</div>
        </div>
      )}
      <div className="col-span-2 min-w-0 md:col-span-1 md:truncate">
        <Link
          href={`/tenants/${r.tenantId}`}
          className={`font-medium hover:text-accent-text ${
            given !== null ? "text-muted" : "text-ink"
          }`}
        >
          {r.name}
        </Link>
        <span className="ml-2 text-xs text-muted">
          {[r.unitLabel, r.roomLabel].filter(Boolean).join(" · ") || "—"}
        </span>
      </div>
      <div className="col-span-2 min-w-0 text-xs text-muted empty:hidden md:col-span-1 md:truncate md:empty:block">
        {note}
      </div>
      <div className="col-span-2 min-w-0 text-xs md:col-span-1 md:truncate">
        {past ? (
          r.roomStatus && <RoomStatusLine status={r.roomStatus} />
        ) : (
          <span className="tabular-nums text-muted">
            Moves out {formatDate(r.moveOutDate)}
          </span>
        )}
      </div>
      {!past && (
        <div className="col-span-2 tabular-nums md:col-span-1 md:text-right">
          {amount}
        </div>
      )}
    </li>
  );
}

function capitalize(s: string) {
  return s ? s[0].toUpperCase() + s.slice(1) : s;
}

const listCard =
  "divide-y divide-stone/30 overflow-hidden rounded-xl bg-white text-sm shadow-sm";

/**
 * "Upcoming move-outs" — still-active tenancies with a scheduled move-out
 * date of today or later. The daily cron only ends a tenancy once the date
 * has passed, so these tenants remain in the tracker; this section surfaces
 * who is leaving soon. (Distinct from "Moved out with balance", which lists
 * already-departed tenants who still owe.) Collapsed by default.
 *
 * With `past`, the same list renders as "Past move-outs" — tenants whose
 * move-out fell in the previous calendar month (`monthName`), regardless of balance, grouped by what
 * to do next: ready to return, waiting on utility bills, needs a check.
 */
export function UpcomingMoveOuts({
  rows,
  past = false,
  monthName,
  canMarkReturned = false,
}: {
  rows: UpcomingMoveOutRow[];
  past?: boolean;
  /** Past only: the month the list covers, e.g. "November". */
  monthName?: string;
  /** Past only: may this user tick "deposit given back"? (ledger permission) */
  canMarkReturned?: boolean;
}) {
  if (rows.length === 0) return null;

  return (
    <details className="group mt-10">
      <summary className="flex cursor-pointer list-none items-end justify-between gap-3 [&::-webkit-details-marker]:hidden">
        <h2 className="flex items-center gap-2 text-xl tracking-tight text-ink">
          <span className="text-sm text-muted transition-transform group-open:rotate-90">
            ▸
          </span>
          {past ? "Past" : "Upcoming"}{" "}
          <span className="font-display text-accent-text">move-outs</span>
        </h2>
        <span className="text-xs text-muted">
          {rows.length}{" "}
          {past ? `in ${monthName ?? "the previous month"}` : "scheduled"}
        </span>
      </summary>

      {past ? (
        GROUPS.map((g) => {
          const groupRows = rows.filter((r) => groupOf(r) === g.key);
          if (groupRows.length === 0) return null;
          return (
            <div key={g.key} className="mt-5">
              <div className="mb-2 flex flex-wrap items-baseline justify-between gap-x-3 px-1">
                <h3
                  className={`flex items-center gap-2 text-xs font-semibold uppercase tracking-wide ${g.tone}`}
                >
                  <span
                    aria-hidden
                    className={`size-1.5 rounded-full ${g.dot}`}
                  />
                  {g.title} ({groupRows.length})
                  <span className="font-normal normal-case tracking-normal text-muted">
                    · {g.hint}
                  </span>
                </h3>
              </div>
              <ul className={listCard}>
                {groupRows.map((r) => (
                  <MoveOutRow
                    key={r.tenancyId}
                    r={r}
                    past
                    group={g.key}
                    canMarkReturned={canMarkReturned}
                  />
                ))}
              </ul>
            </div>
          );
        })
      ) : (
        <ul className={`mt-4 ${listCard}`}>
          {rows.map((r) => (
            <MoveOutRow key={r.tenancyId} r={r} past={false} />
          ))}
        </ul>
      )}
    </details>
  );
}
