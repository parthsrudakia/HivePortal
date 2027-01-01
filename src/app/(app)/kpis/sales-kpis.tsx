import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { getSessionUser } from "@/lib/session";
import { todayISO } from "@/lib/date";
import { addDaysISO } from "@/lib/date";
import {
  BUILTIN_FILTERS,
  ListingSchema,
  OVERALL,
  RANGES,
  TREND_WINDOW_DAYS,
  aggregateByAccount,
  aggregateOverall,
  COMPARED_COUNTS,
  filtersFromParams,
  hasKpiParams,
  inventoryResolver,
  kpiMismatches,
  normalizeFilters,
  parseList,
  previousBounds,
  priceChangeTrends,
  rangeBounds,
  resolveDayRow,
  resolveStreamRow,
  streetBuildings,
  weekdayAverages,
  weekdayIndex,
  type AccountKpis,
  type DailyPoint,
  type DayRow,
  type StreamRow,
  type PriceTrend,
  type UnitDemand,
} from "@/lib/sales-kpis";
import { loadActivity } from "@/lib/sales-kpi-activity";
import { deriveKpis, handoffPhones } from "@/lib/sales-kpi-derive";
import { SalesKpiFilters } from "./sales-kpi-filters";
import { SalesKpiChart } from "./sales-kpi-chart";
import { KpiTabs } from "./kpi-tabs";

const NY = "America/New_York";
const PAGE = 1000;

type Params = Record<string, string | string[] | undefined>;
type Bounds = { from: string | null; to: string | null };

function fmtNum(n: number | null, suffix = "") {
  if (n === null) return "—";
  return `${n.toLocaleString(undefined, { maximumFractionDigits: 1 })}${suffix}`;
}

function fmtDay(d: string, opts: Intl.DateTimeFormatOptions = { month: "short", day: "numeric" }) {
  return new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", ...opts });
}
const fmtDayLong = (d: string) => fmtDay(d, { weekday: "short", month: "short", day: "numeric" });
const fmtDayYear = (d: string) => fmtDay(d, { month: "short", day: "numeric", year: "numeric" });

function fmtUpdated(ts: string) {
  return new Date(ts).toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZone: NY,
  });
}

const leadsPerDay = (a: AccountKpis) =>
  a.daysWithData > 0 ? Math.round((a.totalLeads / a.daysWithData) * 10) / 10 : null;

// ---------------------------------------------------------------- stat tiles

type Delta = { text: string; good: boolean | null } | null;

/**
 * Change vs the previous period. `kind`: pct = relative change, pts =
 * percentage points (for rates), abs = plain difference. `good` follows
 * whether up is good for that metric; null when nothing moved.
 */
function delta(
  cur: number | null,
  prev: number | null | undefined,
  kind: "pct" | "pts" | "abs",
  upIsGood: boolean,
  unit = "",
): Delta {
  if (cur === null || prev === null || prev === undefined) return null;
  const diff = cur - prev;
  if (Math.abs(diff) < 0.05) return { text: "no change", good: null };
  let body: string;
  if (kind === "pct") {
    if (prev === 0) return null;
    body = `${Math.abs(Math.round((diff / prev) * 100))}%`;
  } else {
    body = `${fmtNum(Math.abs(Math.round(diff * 10) / 10))}${kind === "pts" ? " pts" : unit}`;
  }
  return { text: `${diff > 0 ? "▲" : "▼"} ${body}`, good: diff > 0 === upIsGood };
}

const CARD = "rounded-2xl bg-white shadow-sm ring-1 ring-stone/40";

/** One figure in the summary row: quiet label, big number, then change and context. */
function Stat({
  label,
  value,
  hint,
  change,
}: {
  label: string;
  value: string;
  hint?: string;
  change?: Delta;
}) {
  return (
    <div className="min-w-0 border-l border-stone/40 pl-5 pr-4">
      <div className="truncate text-base font-medium text-muted">{label}</div>
      <div className="mt-1.5 text-4xl font-semibold leading-none tracking-tight tabular-nums text-ink">{value}</div>
      <div className="mt-2 min-h-[1.25rem] truncate text-sm text-muted">
        {change && (
          <span
            className={`mr-1.5 font-medium tabular-nums ${
              change.good === null ? "text-muted" : change.good ? "text-green-800" : "text-red-800"
            }`}
          >
            {change.text}
            <span className="sr-only">{change.good === null ? "" : change.good ? " (better)" : " (worse)"}</span>
          </span>
        )}
        {hint}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- day insights

function Insight({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="min-w-0">
      <div className="text-[11px] uppercase tracking-wide text-muted">{label}</div>
      <div className="truncate text-sm font-semibold text-ink">{value}</div>
      {sub && <div className="truncate text-[11px] text-muted">{sub}</div>}
    </div>
  );
}

/** Average leads by weekday — which days of the week bring the work. */
function WeekdayStrip({ a }: { a: AccountKpis }) {
  const wk = weekdayAverages(a.daily);
  const max = Math.max(1, ...wk.map((w) => w.avg ?? 0));
  const best = Math.max(...wk.map((w) => w.avg ?? -1));
  return (
    <div>
      <h4 className="text-xs uppercase tracking-wide text-muted">Average leads by weekday</h4>
      <div className="mt-2 flex items-end gap-2" style={{ height: 96 }}>
        {wk.map((w) => (
          <div
            key={w.label}
            className="flex h-full min-w-0 flex-1 flex-col items-center justify-end"
            title={
              w.avg === null
                ? `${w.label}: no data`
                : `${w.label}: ${w.total} leads over ${w.days} day${w.days === 1 ? "" : "s"}`
            }
          >
            <span className="mb-0.5 text-[11px] font-medium tabular-nums text-ink">
              {w.avg === null ? "—" : fmtNum(w.avg)}
            </span>
            {w.avg !== null && (
              <span
                className={`w-full max-w-[24px] rounded-t-[4px] ${w.avg === best ? "bg-accent" : "bg-accent/45"}`}
                style={{ height: Math.max(2, (w.avg / max) * 56) }}
                aria-hidden
              />
            )}
            <span
              className={`mt-1 text-[11px] ${w.avg === best && w.avg !== null ? "font-semibold text-ink" : "text-muted"}`}
            >
              {w.label}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

function DayInsights({ a }: { a: AccountKpis }) {
  if (a.daily.length < 2) return null;
  const best = a.daily.reduce((m, d) => (d.leads > m.leads ? d : m));
  const slow = a.daily.reduce((m, d) => (d.leads < m.leads ? d : m));
  const wk = weekdayAverages(a.daily).filter((w) => w.avg !== null);
  const busiest = wk.reduce((m, w) => (w.avg! > m.avg! ? w : m));
  const quietest = wk.reduce((m, w) => (w.avg! < m.avg! ? w : m));
  const unanswered = a.daily.filter((d) => (d.neverAnswered ?? 0) > 0).length;
  return (
    <div className="grid gap-4 md:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]">
      <div className="grid grid-cols-2 content-start gap-3">
        <Insight label="Best day" value={`${best.leads} leads`} sub={fmtDayLong(best.day)} />
        <Insight label="Slowest day" value={`${slow.leads} leads`} sub={fmtDayLong(slow.day)} />
        <Insight
          label="Busiest weekday"
          value={busiest.label}
          sub={`${fmtNum(busiest.avg)} leads on average`}
        />
        <Insight
          label="Quietest weekday"
          value={quietest.label}
          sub={`${fmtNum(quietest.avg)} leads on average`}
        />
        <Insight
          label="Days with unanswered leads"
          value={`${unanswered} of ${a.daily.length}`}
          sub={unanswered === 0 ? "Every day fully answered" : "See the day-by-day table"}
        />
        <Insight
          label="Leads per day"
          value={fmtNum(leadsPerDay(a))}
          sub={`over ${a.daysWithData} day${a.daysWithData === 1 ? "" : "s"} with data`}
        />
      </div>
      <WeekdayStrip a={a} />
    </div>
  );
}

/** Every day's numbers, newest first — the table view of the chart. */
function DayTable({ a }: { a: AccountKpis }) {
  if (a.daily.length === 0) return null;
  const rows = [...a.daily].reverse();
  const cell = "px-2 py-1 text-right tabular-nums";
  return (
    <div className="mt-5 max-h-80 overflow-auto">
        <table className="w-full min-w-[560px] text-sm">
          <thead className="sticky top-0 bg-white text-[11px] uppercase tracking-wide text-muted">
            <tr>
              <th className="px-2 py-1 text-left font-medium">Day</th>
              <th className={`${cell} font-medium`}>Leads</th>
              <th className={`${cell} font-medium`}>First reply</th>
              <th className={`${cell} font-medium`}>Replies</th>
              <th className={`${cell} font-medium`}>Rejected</th>
              <th className={`${cell} font-medium`}>Handed over</th>
              <th className={`${cell} font-medium`}>Follow-ups</th>
              <th className={`${cell} font-medium`}>Never answered</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((d) => (
              <tr key={d.day} className="border-t border-stone/30">
                <td className="whitespace-nowrap px-2 py-1 text-ink">
                  <span className={weekdayIndex(d.day) >= 5 ? "font-semibold" : ""}>{fmtDayLong(d.day)}</span>
                </td>
                <td className={`${cell} font-semibold text-ink`}>{d.leads}</td>
                <td className={`${cell} text-ink`}>{fmtNum(d.firstReplyHours, " h")}</td>
                <td className={`${cell} text-ink`}>{fmtNum(d.replies)}</td>
                <td className={`${cell} text-ink`}>{fmtNum(d.rejected)}</td>
                <td className={`${cell} text-ink`}>
                  {fmtNum(d.handoffs)}
                  {d.handoffs !== null && d.leads - (d.rejected ?? 0) > 0 && (
                    <span className="text-muted">
                      {" "}
                      · {Math.round((d.handoffs / (d.leads - (d.rejected ?? 0))) * 100)}%
                    </span>
                  )}
                </td>
                <td className={`${cell} text-ink`}>
                  {fmtNum(d.followedUp)}
                  {d.followedUp !== null && d.leads - (d.rejected ?? 0) > 0 && (
                    <span className="text-muted">
                      {" "}
                      · {Math.round((d.followedUp / (d.leads - (d.rejected ?? 0))) * 100)}%
                    </span>
                  )}
                </td>
                <td className={cell}>
                  {(d.neverAnswered ?? 0) > 0 ? (
                    <span className="rounded-full bg-red-100 px-2 py-0.5 font-medium text-red-800">
                      {d.neverAnswered}
                    </span>
                  ) : (
                    <span className="text-ink">{fmtNum(d.neverAnswered)}</span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
    </div>
  );
}

// ---------------------------------------------------------------- reported vs computed

/** One account's days as counted by its agent and as derived by the portal. */
type Compare = { reported: DailyPoint[]; computed: DailyPoint[] };

/**
 * Day by day, the agent's own count beside the portal's count from raw
 * activity. A cell that differs is marked; a day only one side has shows a
 * dash for the other.
 */
function CompareTable({ c }: { c: Compare }) {
  const rep = new Map(c.reported.map((d) => [d.day, d]));
  const com = new Map(c.computed.map((d) => [d.day, d]));
  const days = [...new Set([...rep.keys(), ...com.keys()])].sort().reverse();
  if (days.length === 0) return <p className="text-sm text-muted">No days in this range.</p>;
  const differing = days.filter((day) =>
    COMPARED_COUNTS.some((k) => (rep.get(day)?.[k.key] ?? null) !== (com.get(day)?.[k.key] ?? null)),
  ).length;
  const cell = "px-2 py-1 text-right tabular-nums";
  return (
    <>
      <p className="text-sm text-muted">
        Each cell shows the agent&apos;s own count, then the portal&apos;s count from raw activity.{" "}
        {differing === 0 ? (
          <span className="font-medium text-green-800">Every day matches.</span>
        ) : (
          <span className="font-medium text-red-800">
            {differing} of {days.length} day{days.length === 1 ? "" : "s"} differ.
          </span>
        )}
      </p>
      <div className="mt-3 max-h-80 overflow-auto">
        <table className="w-full min-w-[560px] text-sm">
          <thead className="sticky top-0 bg-white text-[11px] uppercase tracking-wide text-muted">
            <tr>
              <th className="px-2 py-1 text-left font-medium">Day</th>
              {COMPARED_COUNTS.map((k) => (
                <th key={k.key} className={`${cell} font-medium`}>
                  {k.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {days.map((day) => (
              <tr key={day} className="border-t border-stone/30">
                <td className="whitespace-nowrap px-2 py-1 text-ink">{fmtDayLong(day)}</td>
                {COMPARED_COUNTS.map((k) => {
                  const r = rep.get(day)?.[k.key] ?? null;
                  const p = com.get(day)?.[k.key] ?? null;
                  const same = r === p;
                  return (
                    <td key={k.key} className={cell}>
                      <span className={same ? "text-ink" : "rounded-full bg-red-100 px-2 py-0.5 font-medium text-red-800"}>
                        {fmtNum(r)} <span className={same ? "text-muted" : ""}>/</span> {fmtNum(p)}
                        <span className="sr-only">{same ? " (match)" : " (differs)"}</span>
                      </span>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

// ---------------------------------------------------------------- demand per unit

type Trend = PriceTrend & { account: string };
/** Our building on an ad's street, when exactly one is. */
type BuildingOf = (address: string) => string | null;

const fmtMoney = (n: number | null) => (n === null ? "—" : `$${n.toLocaleString()}`);

/**
 * Unit-wise KPIs: one row per street address shown on the ads — leads, leads
 * per day, qualified leads, and (once the agent sends its listings) price,
 * listed date, days on market and what the latest price change did to demand.
 */
function UnitTable({ a, trends, buildingOf }: { a: AccountKpis; trends: Trend[]; buildingOf: BuildingOf }) {
  const overall = !!a.byAccount;
  // Agents that send only { address, leads } still get a row per address.
  const rows: UnitDemand[] =
    a.units.length > 0
      ? a.units
      : a.leadsByAddress.map((x) => ({
          address: x.address,
          unit: null,
          style: null,
          account: a.accountName,
          leads: x.leads,
          qualified: null,
          rejected: null,
          leadsPerDay: a.daysWithData > 0 ? Math.round((x.leads / a.daysWithData) * 100) / 100 : null,
          listedOn: null,
          deactivatedOn: null,
          daysOnMarket: null,
          price: null,
        }));
  const max = Math.max(1, ...rows.map((u) => u.leads));
  // Trends arrive newest first, so the first one per address is its latest change.
  const latest = new Map<string, Trend>();
  for (const t of trends) {
    const k = `${t.account}|${t.address.toLowerCase()}`;
    if (!latest.has(k)) latest.set(k, t);
  }
  const th = "px-3 py-2 text-right font-medium";
  const td = "px-3 py-3 text-right tabular-nums text-ink";
  const dash = <span className="text-muted">—</span>;

  return (
    <div>
      {rows.length === 0 ? (
        <p className="text-sm text-muted">
          No per-address leads sent by this agent yet. They appear once it sends <code>leads_by_address</code>.
        </p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[940px] text-sm">
            <thead className="text-[11px] uppercase tracking-wide text-muted">
              <tr>
                <th className="px-3 py-2 text-left font-medium">Street address on the ad</th>
                <th className={th}>Leads</th>
                <th className={th}>Leads / day</th>
                <th className={th}>Rejected</th>
                <th className={th}>Handed over</th>
                <th className={th}>Price</th>
                <th className={th}>Listed</th>
                <th className={th}>Days on market</th>
                <th className={th}>After price change</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((u) => {
                const building = buildingOf(u.address);
                const t = latest.get(`${u.account}|${u.address.toLowerCase()}`);
                return (
                  <tr key={`${u.account}|${u.address}`} className="border-t border-stone/30">
                    <td className="px-3 py-3">
                      <div className="whitespace-nowrap">
                        <span className="font-semibold text-ink">{u.address}</span>
                        {building && <span className="text-muted"> · {building}</span>}
                        {overall && <span className="text-accent-text"> · {u.account}</span>}
                      </div>
                      <div
                        className="mt-1.5 h-1 rounded-full bg-accent"
                        style={{ width: `${Math.max(4, (u.leads / max) * 140)}px` }}
                        aria-hidden
                      />
                    </td>
                    <td className={`${td} font-semibold`}>{u.leads}</td>
                    <td className={td}>{u.leadsPerDay === null ? dash : u.leadsPerDay.toFixed(2)}</td>
                    <td className={td}>{u.rejected === null ? dash : u.rejected}</td>
                    <td className={td}>
                      {u.qualified === null ? (
                        dash
                      ) : (
                        <>
                          {u.qualified}
                          {u.leads - (u.rejected ?? 0) > 0 && (
                            <span className="text-muted">
                              {" "}
                              ({Math.round((u.qualified / (u.leads - (u.rejected ?? 0))) * 100)}%)
                            </span>
                          )}
                        </>
                      )}
                    </td>
                    <td className={td}>{u.price === null ? dash : fmtMoney(u.price)}</td>
                    <td className={td}>{u.listedOn ? fmtDay(u.listedOn) : dash}</td>
                    <td className={td}>
                      {u.daysOnMarket === null ? (
                        dash
                      ) : (
                        <>
                          {u.daysOnMarket}
                          <span
                            className={`ml-1.5 rounded-full px-1.5 py-0.5 text-[11px] font-medium ${
                              u.deactivatedOn ? "bg-warm text-muted" : "bg-green-100 text-green-800"
                            }`}
                          >
                            {u.deactivatedOn ? `off ${fmtDay(u.deactivatedOn)}` : "live"}
                          </span>
                        </>
                      )}
                    </td>
                    <td className={td}>
                      {!t ? (
                        dash
                      ) : (
                        <>
                          <div className="text-xs text-muted">
                            {t.from !== null && `${fmtMoney(t.from)} → `}
                            {fmtMoney(t.to)} · {fmtDay(t.date)}
                          </div>
                          <div>
                            {fmtNum(t.beforePerWeek)} → <span className="font-semibold">{fmtNum(t.afterPerWeek)}</span>
                            <span className="text-xs text-muted"> leads / wk</span>
                          </div>
                        </>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {a.units.every((u) => u.listedOn === null) && (
            <p className="mt-2 text-xs text-muted">
              Price, listed date, days on market and the price-change effect fill in once the agent sends its
              listings.
            </p>
          )}
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- account view

const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join("");

/**
 * One account (or the summary of all) as one card: the name, every KPI as a
 * big figure (four to a row), then one view at a time behind tabs: the
 * per-day graph, the reply queue (waiting on us), units, and day by day.
 */
function AccountCard({
  a,
  prev,
  bounds,
  trends,
  buildingOf,
  compare,
}: {
  a: AccountKpis;
  prev: AccountKpis | undefined;
  bounds: Bounds;
  trends: Trend[];
  buildingOf: BuildingOf;
  /** Both sources' days, once the account has sent raw activity. */
  compare?: Compare;
}) {
  const overall = !!a.byAccount;
  // On the summary, say whose thread each row is.
  const who = (account: string) =>
    overall ? <span className="font-normal text-accent-text"> · {account}</span> : null;
  // Only compare against a previous period that actually has data.
  const p = prev && prev.daysWithData > 0 ? prev : undefined;
  const oldestWait = a.waitingOnUs[0]?.days_waiting ?? null;
  const source = [
    overall
      ? `${a.byAccount!.length} account${a.byAccount!.length === 1 ? "" : "s"} combined`
      : a.platforms.join(", "),
    a.agents.length > 0 ? `via ${a.agents.join(", ")}` : "",
  ]
    .filter(Boolean)
    .join(" · ");
  const unitCount = a.units.length > 0 ? a.units.length : a.leadsByAddress.length;
  const mismatches = compare ? kpiMismatches(compare.reported, compare.computed) : [];

  return (
    <section className={`${CARD} p-6 sm:p-7 ${overall ? "ring-2 ring-accent/50" : ""}`}>
      <header className="flex flex-wrap items-start justify-between gap-x-6 gap-y-1">
        <div className="min-w-0">
          <h3 className="text-xl font-semibold tracking-tight text-ink">{a.accountName}</h3>
          {source && <p className="mt-1.5 text-sm text-muted">{source}</p>}
        </div>
        <p className="pt-1 text-xs text-muted">
          {a.firstDay && a.lastDay
            ? `${fmtDayYear(a.firstDay)} – ${fmtDayYear(a.lastDay)} · ${a.daysWithData} day${a.daysWithData === 1 ? "" : "s"}`
            : "No days in this range"}
          {a.lastReceivedAt && <> · updated {fmtUpdated(a.lastReceivedAt)}</>}
        </p>
      </header>
      {mismatches.length > 0 && (
        <p className="mt-4 rounded-xl bg-red-50 px-4 py-3 text-sm text-red-800 ring-1 ring-red-200">
          {a.agents.join(", ") || "The agent"}&apos;s own numbers don&apos;t match its chats:{" "}
          {mismatches
            .map((m) => `${m.label.toLowerCase()} ${m.reported} by its count, ${m.computed} in the chats`)
            .join("; ")}
          . Go by &ldquo;Computed by portal&rdquo;.
        </p>
      )}

      {/* Every KPI, four to a row. Each figure carries a left rule; the first column's is clipped away. */}
      <div className="mt-6 overflow-hidden">
        <div className="-ml-[21px] grid grid-cols-2 gap-y-7 lg:grid-cols-4">
          <Stat
            label="Leads received"
            value={fmtNum(a.totalLeads)}
            hint={leadsPerDay(a) !== null ? `${fmtNum(leadsPerDay(a))} per day` : undefined}
            change={delta(a.totalLeads, p?.totalLeads, "pct", true)}
          />
          <Stat
            label="Handoff rate"
            value={fmtNum(a.handoffRate === null ? null : Math.round(a.handoffRate), "%")}
            hint={a.handoffs !== null ? `${a.handoffs} sent to Vinny` : "sent Vinny's number"}
            change={delta(a.handoffRate, p?.handoffRate, "pts", true)}
          />
          <Stat
            label="Never answered"
            value={fmtNum(a.neverAnswered)}
            hint={
              a.neverAnswered !== null && a.workableLeads > 0
                ? `${Math.round((a.neverAnswered / a.workableLeads) * 100)}% of leads to work`
                : undefined
            }
            change={delta(a.neverAnswered, p?.neverAnswered, "abs", false)}
          />
          <Stat
            label="Waiting on us"
            value={fmtNum(a.waitingOnUs.length)}
            hint={oldestWait !== null ? `oldest ${fmtNum(oldestWait)} days` : "all caught up"}
          />
          {/* Rule between the two rows of four (between the two pairs of rows on small screens). */}
          <div aria-hidden className="col-span-full ml-[21px] border-t border-stone/40" />
          <Stat
            label="First reply"
            value={fmtNum(a.firstReplyHours, " h")}
            hint={a.firstReplyHours === null ? "not reported" : "average wait"}
            change={delta(a.firstReplyHours, p?.firstReplyHours, "abs", false, " h")}
          />
          <Stat
            label="Replies / day"
            value={fmtNum(a.repliesPerDay)}
            hint={a.repliesPerDay === null ? "not reported" : "messages sent"}
            change={delta(a.repliesPerDay, p?.repliesPerDay, "pct", true)}
          />
          <Stat
            label="Rejected"
            value={fmtNum(a.rejected)}
            hint={a.rejected !== null ? `${fmtNum(a.workableLeads)} left to work` : "after vetting"}
            change={delta(a.rejected, p?.rejected, "abs", false)}
          />
          <Stat
            label="Follow-up rate"
            value={fmtNum(a.followUpRate === null ? null : Math.round(a.followUpRate), "%")}
            hint={a.followedUp !== null ? `${a.followedUp} of ${fmtNum(a.workableLeads)} to work` : undefined}
            change={delta(a.followUpRate, p?.followUpRate, "pts", true)}
          />
        </div>
      </div>

      <div className="mt-7 border-t border-stone/40 pt-5">
        <KpiTabs
          tabs={[
            {
              key: "volume",
              label: "Lead volume",
              content:
                a.daily.length === 0 ? (
                  <p className="text-sm text-muted">No days in this range.</p>
                ) : (
                  <SalesKpiChart daily={a.daily} from={bounds.from} to={bounds.to} />
                ),
            },
            {
              key: "queue",
              label: "Reply queue",
              count: a.waitingOnUs.length,
              content:
                a.waitingOnUs.length === 0 ? (
                  <p className="text-sm text-muted">Nobody waiting.</p>
                ) : (
                  <>
                    <p className="text-sm text-muted">
                      Renters who last wrote in these dates and have no reply, longest wait first.
                    </p>
                    <ul className="mt-2 max-h-96 divide-y divide-stone/30 overflow-y-auto pr-1">
                      {a.waitingOnUs.map((w, i) => (
                        <li key={i} className="flex items-center gap-3 py-3">
                          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-cream text-xs font-semibold text-ink">
                            {initials(w.lead)}
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-sm font-semibold text-ink">
                              {w.thread_id ? (
                                <Link
                                  href={`/kpis/thread/${w.thread_id}`}
                                  className="underline decoration-stone underline-offset-2 hover:text-accent-text"
                                >
                                  {w.lead}
                                </Link>
                              ) : (
                                w.lead
                              )}
                              {who(w.account)}
                            </span>
                            <span className="block truncate text-sm text-muted">
                              {w.address ?? "No ad on the thread"}
                            </span>
                          </span>
                          <span
                            className={`shrink-0 text-sm font-medium tabular-nums ${
                              w.days_waiting >= 2 ? "text-red-800" : "text-accent-text"
                            }`}
                          >
                            {fmtNum(w.days_waiting)}d waiting
                          </span>
                        </li>
                      ))}
                    </ul>
                  </>
                ),
            },
            {
              key: "units",
              label: "Units",
              count: unitCount,
              content: <UnitTable a={a} trends={trends} buildingOf={buildingOf} />,
            },
            {
              key: "days",
              label: "Day by day",
              content:
                a.daily.length === 0 ? (
                  <p className="text-sm text-muted">No days in this range.</p>
                ) : (
                  <>
                    <DayInsights a={a} />
                    <DayTable a={a} />
                  </>
                ),
            },
            ...(compare
              ? [{ key: "compare", label: "Reported vs computed", content: <CompareTable c={compare} /> }]
              : []),
          ]}
        />
      </div>
    </section>
  );
}

// ---------------------------------------------------------------- shell

/** The page body: each block below is its own card on the page background. */
function Shell({ children }: { children: React.ReactNode }) {
  return <div className="mt-6">{children}</div>;
}

function Notice({ children, error = false }: { children: React.ReactNode; error?: boolean }) {
  return (
    <p
      className={`rounded-xl p-4 text-sm shadow-sm ring-1 ${
        error ? "bg-red-50 text-red-800 ring-red-200" : "bg-white text-muted ring-stone/40"
      }`}
    >
      {children}
    </p>
  );
}

/**
 * Sales KPIs panel, the body of /kpis (the page checks the 'sales_kpis'
 * permission; RLS enforces it too). Filters come from the k_*
 * URL params, else the user's saved default, else the built-in default.
 * Built for judging the team and the days: every tile shows its change vs
 * the previous equally long period, each account gets a per-day chart with
 * weekday averages and a day-by-day table, and with several accounts a
 * comparison table ranks them side by side. A load failure is shown in the
 * panel rather than thrown.
 */
export async function SalesKpis({ params }: { params: Params }) {
  const supabase = await createClient();
  const user = await getSessionUser();

  const { data: pref, error: prefError } = user
    ? await supabase.from("sales_kpi_prefs").select("filters").eq("user_id", user.id).maybeSingle()
    : { data: null, error: null };
  const savedDefault = pref ? normalizeFilters(pref.filters) : { ...BUILTIN_FILTERS };
  const filters = hasKpiParams(params) ? filtersFromParams(params) : savedDefault;
  const bounds = rangeBounds(filters, todayISO());
  const prevBounds = previousBounds(bounds);

  // Every account on file feeds the filter options; the cards use the filtered subset.
  const { data: allStreams, error: streamError } = await supabase
    .from("sales_kpi_streams")
    .select("account_key, account_name, platform, agent, waiting_on_us, never_answered_leads, listings, open_as_of, last_received_at, activity_received_at")
    .order("account_key");

  const error = prefError?.message ?? streamError?.message;
  if (error || !allStreams)
    return <Shell><Notice error>Couldn&apos;t load sales KPIs: {error ?? "no data"}</Notice></Shell>;

  // Ads show a street address but not the building or unit, so the street
  // address is the record; our buildings are matched to it by street name.
  const { data: propRows, error: propError } = await supabase
    .from("properties")
    .select("building_name, street_address");
  if (propError || !propRows)
    return (
      <Shell>
        <Notice error>Couldn&apos;t load buildings to match addresses: {propError?.message ?? "no data"}</Notice>
      </Shell>
    );
  const resolve = inventoryResolver();
  const buildingOf = streetBuildings(propRows);

  // "all" and OVERALL both span every account; anything else is one account.
  const oneAccount = filters.account !== "all" && filters.account !== OVERALL;
  const matches = (s: { account_key: string; platform: string; agent: string }) =>
    (!oneAccount || s.account_key === filters.account) &&
    (filters.platform === "all" || s.platform === filters.platform) &&
    (filters.agent === "all" || s.agent === filters.agent);
  const reportedStreams = allStreams.filter(matches).map((s) => resolveStreamRow(s, resolve));

  // Raw activity → the same day rows and open lists, by the portal's own rules.
  let activity: Awaited<ReturnType<typeof loadActivity>>;
  try {
    activity = await loadActivity(supabase);
  } catch (e) {
    return (
      <Shell>
        <Notice error>Couldn&apos;t load sales activity: {e instanceof Error ? e.message : "no data"}</Notice>
      </Shell>
    );
  }
  const hasActivity = activity.threads.length > 0;
  const computedSource = filters.source === "computed";
  // No fallback number: a handoff counted against the wrong phone would look real.
  const phones = handoffPhones(process.env.SALES_HANDOFF_PHONES);
  const derived = deriveKpis(activity.threads, activity.messages, { now: new Date(), phones });
  const derivedDays = derived.days.filter(matches).map((d) => resolveDayRow(d, resolve));
  const sameStream = (a: { account_key: string; platform: string; agent: string }, b: typeof a) =>
    a.account_key === b.account_key && a.platform === b.platform && a.agent === b.agent;
  // Listings stay as the agent sent them; the open lists come from the activity.
  const computedStreams: StreamRow[] = allStreams.filter(matches).map((s) => {
    const d = derived.streams.find((x) => sameStream(x, s));
    return resolveStreamRow(
      {
        ...s,
        waiting_on_us: d?.waiting_on_us ?? [],
        never_answered_leads: d?.never_answered_leads ?? [],
        open_as_of: s.activity_received_at,
        last_received_at: s.activity_received_at ?? s.last_received_at,
      },
      resolve,
    );
  });
  const streams = computedSource ? computedStreams : reportedStreams;

  // One read covers the range and the period before it (for the deltas).
  const loaded: DayRow[] = [];
  const loadFrom = prevBounds?.from ?? bounds.from;
  for (let from = 0; ; from += PAGE) {
    let q = supabase
      .from("sales_kpi_days")
      .select("account_key, account_name, platform, agent, day, leads, first_reply_hours, replies_sent, handoffs, followed_up, never_answered, rejected, leads_by_address")
      .order("day")
      .order("id")
      .range(from, from + PAGE - 1);
    if (oneAccount) q = q.eq("account_key", filters.account);
    if (filters.platform !== "all") q = q.eq("platform", filters.platform);
    if (filters.agent !== "all") q = q.eq("agent", filters.agent);
    if (loadFrom) q = q.gte("day", loadFrom);
    if (bounds.to) q = q.lte("day", bounds.to);
    const { data, error: dayError } = await q;
    if (dayError)
      return <Shell><Notice error>Couldn&apos;t load sales KPIs: {dayError.message}</Notice></Shell>;
    loaded.push(...data.map((d) => resolveDayRow(d, resolve)));
    if (data.length < PAGE) break;
  }
  // The same window cut for either source.
  const inWindow = (rows: DayRow[]) =>
    rows.filter((d) => (!bounds.from || d.day >= bounds.from) && (!bounds.to || d.day <= bounds.to));
  const active = computedSource ? derivedDays : loaded;
  const days = inWindow(active);
  const prevDays = prevBounds
    ? active.filter((d) => (!prevBounds.from || d.day >= prevBounds.from) && d.day <= prevBounds.to)
    : [];
  // Both sources side by side for the comparison tab.
  const dailyBy = (rows: DayRow[]) =>
    new Map(aggregateByAccount(inWindow(rows), [], bounds).map((a) => [a.accountKey, a.daily]));
  const reportedDaily = hasActivity ? dailyBy(loaded) : null;
  const computedDaily = hasActivity ? dailyBy(derivedDays) : null;

  const summary = filters.account === OVERALL;
  // Per-account cards always exist (the comparison table needs them); the
  // Summary view shows the composite instead of the cards.
  const today = todayISO();
  const cards = aggregateByAccount(days, streams, bounds, { today });
  const overall = summary ? aggregateByAccount(days, streams, bounds, { combine: true, today })[0] ?? null : null;

  // Demand after a price change looks 4 weeks either side of each change,
  // whatever date range is on screen, so it gets its own read.
  const withChanges = streams
    .map((s) => ({ s, listings: parseList(ListingSchema, s.listings).filter((l) => l.price_changes?.length) }))
    .filter((x) => x.listings.length > 0);
  const trendsByAccount = new Map<string, Trend[]>();
  if (withChanges.length > 0) {
    const dates = withChanges.flatMap((x) => x.listings.flatMap((l) => l.price_changes!.map((c) => c.date))).sort();
    const trendDays: (Pick<DayRow, "account_key" | "platform" | "agent" | "day" | "leads_by_address">)[] = [];
    if (computedSource) trendDays.push(...derivedDays);
    for (let from = 0; !computedSource; from += PAGE) {
      const { data, error: trendError } = await supabase
        .from("sales_kpi_days")
        .select("account_key, platform, agent, day, leads_by_address")
        .in("account_key", [...new Set(withChanges.map((x) => x.s.account_key))])
        .gte("day", addDaysISO(dates[0], -TREND_WINDOW_DAYS))
        .lte("day", addDaysISO(dates.at(-1)!, TREND_WINDOW_DAYS))
        .order("day")
        .order("id")
        .range(from, from + PAGE - 1);
      if (trendError)
        return <Shell><Notice error>Couldn&apos;t load sales KPIs: {trendError.message}</Notice></Shell>;
      trendDays.push(...data.map((d) => resolveDayRow(d, resolve)));
      if (data.length < PAGE) break;
    }
    for (const { s, listings } of withChanges) {
      const own = trendDays.filter(
        (d) => d.account_key === s.account_key && d.platform === s.platform && d.agent === s.agent,
      );
      const list = trendsByAccount.get(s.account_key) ?? [];
      list.push(...priceChangeTrends(listings, own, today).map((t) => ({ ...t, account: s.account_name })));
      trendsByAccount.set(s.account_key, list);
    }
  }
  const allTrends = [...trendsByAccount.values()].flat().sort((a, b) => b.date.localeCompare(a.date));
  // Previous period: no streams, so its "right now" lists stay out of it.
  const prevCards = new Map(
    (prevBounds ? aggregateByAccount(prevDays, [], prevBounds) : []).map((a) => [a.accountKey, a]),
  );
  const prevOverall =
    prevBounds && summary ? (aggregateOverall(prevDays, [], prevBounds) ?? undefined) : undefined;

  const rangeLabel = RANGES.find((r) => r.key === filters.range)?.label ?? "";
  const accountOptions = [
    ...new Map(allStreams.map((s) => [s.account_key, { key: s.account_key, name: s.account_name }])).values(),
  ].sort((a, b) => a.name.localeCompare(b.name));
  // Keep a saved/URL account that has since vanished selectable, so the select doesn't lie.
  if (oneAccount && !accountOptions.some((a) => a.key === filters.account))
    accountOptions.push({ key: filters.account, name: filters.account });

  return (
    <Shell>
      {allStreams.length === 0 ? (
        <Notice>
          No KPIs yet — the sales agents post them to <code>/api/sales-kpis</code>.
        </Notice>
      ) : (
        <>
          <div className={`${CARD} px-5 pb-4 pt-2`}>
          <SalesKpiFilters
            filters={filters}
            savedDefault={savedDefault}
            accounts={accountOptions}
            platforms={[...new Set(allStreams.map((s) => s.platform))].sort()}
            agents={[...new Set(allStreams.map((s) => s.agent))].sort()}
            showSource={hasActivity || computedSource}
          />
          <p className="mt-2 text-xs text-muted">
            Showing <span className="font-medium text-ink">{rangeLabel}</span>
            {bounds.from && bounds.to && (
              <>
                {" "}
                ({bounds.from === bounds.to ? fmtDayYear(bounds.from) : `${fmtDay(bounds.from)} – ${fmtDayYear(bounds.to)}`})
              </>
            )}
            {" · "}
            {computedSource
              ? "computed by the portal from the conversations the agents send"
              : "as counted and reported by the sales agents"}
          </p>
          {computedSource && phones.length === 0 && (
            <p className="mt-2 text-xs text-red-800">
              Handoffs can&apos;t be counted: the handoff phone number (<code>SALES_HANDOFF_PHONES</code>) isn&apos;t
              set, so every handoff figure below reads 0.
            </p>
          )}
          {computedSource && !hasActivity && (
            <p className="mt-2 text-xs text-red-800">
              No raw activity has arrived yet — the agents post it to <code>/api/sales-kpis/activity</code>.
            </p>
          )}
          </div>
          {cards.length === 0 ? (
            <div className="mt-4">
              <Notice>Nothing matches these filters.</Notice>
            </div>
          ) : (
            <div className="mt-6 space-y-6">
              {overall && (
                <AccountCard a={overall} prev={prevOverall} bounds={bounds} trends={allTrends} buildingOf={buildingOf} />
              )}
              {!summary &&
                cards.map((a) => (
                  <AccountCard
                    key={a.accountKey}
                    a={a}
                    prev={prevCards.get(a.accountKey)}
                    bounds={bounds}
                    trends={trendsByAccount.get(a.accountKey) ?? []}
                    buildingOf={buildingOf}
                    compare={
                      reportedDaily && computedDaily
                        ? {
                            reported: reportedDaily.get(a.accountKey) ?? [],
                            computed: computedDaily.get(a.accountKey) ?? [],
                          }
                        : undefined
                    }
                  />
                ))}
            </div>
          )}
        </>
      )}
    </Shell>
  );
}
