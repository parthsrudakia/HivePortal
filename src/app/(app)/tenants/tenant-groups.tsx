"use client";

import { Fragment, useState } from "react";
import Link from "next/link";
import { formatDate } from "@/lib/date";

export type DisplayRow = {
  id: string;
  tenant_id: string;
  tenant_name: string;
  tenant_email: string | null;
  tenant_phone: string | null;
  move_out_date: string | null;
  start_date: string;
  /** Moved in this calendar month on a first tenancy (not a room transfer). */
  newMoveIn?: boolean;
  room_number: string | null;
  due: number;
  paid: number;
  balance: number;
  /** Paused tenancies accrue no rent and get no reminders. */
  paused?: boolean;
  /** Unit label for this row — shown under the name in the flat balance view. */
  unitLabel?: string;
};

export type DisplayGroup = {
  label: string;
  propertyId: string | null;
  rows: DisplayRow[];
  subDue: number;
  subPaid: number;
  subBalance: number;
};

// Exact cents: balances are money, never a rounded approximation.
function fmtMoney(n: number) {
  return `$${n.toLocaleString(undefined, { maximumFractionDigits: 2 })}`;
}

// Running net balance: red amount when owed, honey "Credit" badge when in
// credit, green "Paid" when settled.
function BalanceBadge({ n }: { n: number }) {
  if (n > 0.005) return <span className="text-red-700">{fmtMoney(n)}</span>;
  if (n < -0.005) {
    return (
      <span className="rounded-full bg-accent/15 px-2 py-0.5 text-sm uppercase tracking-wide text-accent-text">
        Credit {fmtMoney(-n)}
      </span>
    );
  }
  return (
    <span className="rounded-full bg-green-100 px-2 py-0.5 text-sm uppercase tracking-wide text-green-800">
      Paid
    </span>
  );
}

export function TenantGroups({
  groups,
  defaultExpanded = false,
  admin = false,
  hideGroupHeaders = false,
  openInNewTab = false,
  showMoveIn = false,
}: {
  groups: DisplayGroup[];
  defaultExpanded?: boolean;
  // Admins see the "Paid" column and per-property subtotals (collection
  // totals). Everyone else still sees each tenant's Due (rent) and Balance.
  admin?: boolean;
  // When true, drop the per-unit "Unit total" header rows and show a flat
  // list — used for the balance-only + sort-by-balance ranked view.
  hideGroupHeaders?: boolean;
  // Open tenant pages in a new tab — used in the balance-only view so the
  // operator can work down the owing list without losing their place.
  openInNewTab?: boolean;
  // Show each tenant's move-in date: used in the "New move-ins" view.
  showMoveIn?: boolean;
}) {
  // Track collapsed groups by label; empty = everything expanded. Start with
  // every property collapsed each time the page opens — unless defaultExpanded
  // (e.g. the "Balance due only" filter is active), where we expand all so the
  // owing tenants are visible immediately.
  const [collapsed, setCollapsed] = useState<Set<string>>(() =>
    defaultExpanded ? new Set() : new Set(groups.map((g) => g.label)),
  );

  const collapseAll = () => setCollapsed(new Set(groups.map((g) => g.label)));
  const expandAll = () => setCollapsed(new Set());
  const toggle = (label: string) =>
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(label)) next.delete(label);
      else next.add(label);
      return next;
    });

  return (
    <section className="mt-8">
      {!hideGroupHeaders && (
        <div className="mb-3 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={collapseAll}
            className="rounded-full border border-stone px-3 py-1 text-sm font-medium text-ink transition hover:bg-warm"
          >
            Collapse all
          </button>
          <button
            type="button"
            onClick={expandAll}
            className="rounded-full border border-stone px-3 py-1 text-sm font-medium text-ink transition hover:bg-warm"
          >
            Expand all
          </button>
        </div>
      )}

      <div className="overflow-x-auto rounded-2xl bg-white shadow-sm md:overflow-x-visible">
        <table className="w-full text-sm md:text-base">
          <thead className="z-10 bg-warm text-left text-sm uppercase tracking-wide text-muted shadow-sm md:sticky md:top-14">
            <tr>
              <th className="rounded-tl-2xl bg-warm px-5 py-3 font-medium">
                Unit/Tenant
              </th>
              <th className="bg-warm px-5 py-3 font-medium">Room</th>
              <th className="bg-warm px-5 py-3 text-right font-medium">Due</th>
              {admin && (
                <th className="bg-warm px-5 py-3 text-right font-medium">
                  Paid
                </th>
              )}
              <th className="rounded-tr-2xl bg-warm px-5 py-3 text-right font-medium">
                Balance
              </th>
            </tr>
          </thead>
          <tbody>
            {groups.map((g, i) => {
              // With headers hidden there's nothing to collapse — always show.
              const isCollapsed = hideGroupHeaders ? false : collapsed.has(g.label);
              return (
                <Fragment key={g.label}>
                  {!hideGroupHeaders && (
                  <tr className="border-t border-stone/60 bg-warm/80">
                    <td colSpan={2} className="px-3 py-2">
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => toggle(g.label)}
                          aria-expanded={!isCollapsed}
                          aria-label={
                            isCollapsed
                              ? `Expand ${g.label}`
                              : `Collapse ${g.label}`
                          }
                          className="flex h-6 w-6 shrink-0 items-center justify-center rounded text-ink transition hover:bg-warm"
                        >
                          <svg
                            width="14"
                            height="14"
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="2.5"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            className={`transition-transform ${isCollapsed ? "-rotate-90" : ""}`}
                            aria-hidden="true"
                          >
                            <polyline points="6 9 12 15 18 9" />
                          </svg>
                        </button>
                        <span className="text-xs font-semibold tabular-nums text-muted">
                          {i + 1}.
                        </span>
                        {g.propertyId ? (
                          <Link
                            href={`/properties/${g.propertyId}`}
                            className="text-xs font-semibold uppercase tracking-wide text-ink hover:text-accent-text"
                          >
                            {g.label}
                          </Link>
                        ) : (
                          <span className="text-xs font-semibold uppercase tracking-wide text-ink">
                            {g.label}
                          </span>
                        )}
                        {g.rows.length > 0 ? (
                          <span className="text-xs text-muted">
                            ({g.rows.length})
                          </span>
                        ) : (
                          <span className="rounded-full bg-warm px-2 py-0.5 text-[11px] font-medium uppercase tracking-wide text-muted">
                            Vacant
                          </span>
                        )}
                        {admin && g.rows.length > 0 && (
                          <span className="ml-auto text-[11px] font-semibold uppercase tracking-wide text-muted">
                            Unit total
                          </span>
                        )}
                      </div>
                    </td>
                    {admin && g.rows.length > 0 ? (
                      <>
                        <td className="px-5 py-2 text-right tabular-nums text-sm font-semibold text-ink">
                          {fmtMoney(g.subDue)}
                        </td>
                        <td className="px-5 py-2 text-right tabular-nums text-sm font-semibold text-ink">
                          {fmtMoney(g.subPaid)}
                        </td>
                        <td className="px-5 py-2 text-right tabular-nums text-sm font-semibold">
                          <BalanceBadge n={g.subBalance} />
                        </td>
                      </>
                    ) : (
                      <>
                        <td />
                        <td />
                        {admin && <td />}
                      </>
                    )}
                  </tr>
                  )}

                  {!isCollapsed && g.rows.length === 0 && (
                    <tr className="border-t border-stone/30">
                      <td
                        colSpan={admin ? 5 : 4}
                        className="px-5 py-3 text-sm text-muted"
                      >
                        No active tenants in this unit.
                      </td>
                    </tr>
                  )}

                  {!isCollapsed &&
                    g.rows.map((r) => {
                      const rowTxt =
                        r.balance > 0.005 ? "text-red-700" : "text-ink";
                      return (
                        <tr
                          key={r.id}
                          className="border-t border-stone/30 transition hover:bg-cream/60"
                        >
                          <td className="px-5 py-3">
                            <Link
                              href={`/tenants/${r.tenant_id}`}
                              className={`${rowTxt} hover:text-accent-text`}
                              {...(openInNewTab
                                ? { target: "_blank", rel: "noopener noreferrer" }
                                : {})}
                            >
                              {r.tenant_name}
                            </Link>
                            {r.paused && (
                              <span
                                className="ml-2 rounded-full bg-accent/15 px-2 py-0.5 text-[11px] font-medium uppercase tracking-wide text-accent-text"
                                title="Paused — no new rent accrues; excluded from all reminders and automatic actions."
                              >
                                Paused
                              </span>
                            )}
                            {/* In the flat balance view the unit header rows
                                are hidden, so surface the property under each
                                tenant (same style as their contact line). */}
                            {hideGroupHeaders && r.unitLabel && (
                              <p className="text-sm text-muted">{r.unitLabel}</p>
                            )}
                            {(r.tenant_email || r.tenant_phone) && (
                              <p className="text-sm text-muted">
                                {[r.tenant_email, r.tenant_phone]
                                  .filter(Boolean)
                                  .join(" · ")}
                              </p>
                            )}
                            {showMoveIn && (
                              <p className="mt-1 text-sm text-accent-text">
                                Moved in {formatDate(r.start_date)}
                              </p>
                            )}
                            {r.move_out_date && (
                              <p className="mt-1 text-sm text-accent-text">
                                Moving out {formatDate(r.move_out_date)}
                              </p>
                            )}
                          </td>
                          <td className="px-5 py-3 text-ink">
                            {r.room_number ?? "—"}
                          </td>
                          <td className="px-5 py-3 text-right tabular-nums text-ink">
                            {fmtMoney(r.due)}
                          </td>
                          {admin && (
                            <td className="px-5 py-3 text-right tabular-nums text-ink">
                              {fmtMoney(r.paid)}
                            </td>
                          )}
                          <td className="px-5 py-3 text-right tabular-nums">
                            <BalanceBadge n={r.balance} />
                          </td>
                        </tr>
                      );
                    })}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}
