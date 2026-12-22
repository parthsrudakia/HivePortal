import Link from "next/link";
import { createClient as createServiceClient } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/server";
import { one } from "@/lib/relations";
import { unitLabel } from "@/lib/unit-label";
import { todayISO } from "@/lib/date";
import { getSessionUser } from "@/lib/session";
import { canDeleteAd, isOwnAd } from "./ad-owner";
import { AdProblemsPopup, type AdProblem } from "./ad-problems-popup";
import { CopyListing } from "./copy-listing";
import { ListingActionSelector } from "./listing-action";
import {
  InlineAdEdit,
  InlineBaseRentEdit,
  InlineServicesEdit,
  InlineDateEdit,
  InlineFacebookAdsToggle,
  InlinePhotosEdit,
} from "./inline-edit";
import { InlineAmenitiesEdit } from "./amenities-edit";
import { AmenitiesTags } from "./amenities-tags";
import { AddInventory, type AddableRoom } from "./add-inventory";
import { DeleteListingButton } from "./delete-listing";
import {
  ACTION_BORDER,
  ACTION_TINT,
  ACTION_SWATCH,
  ACTION_LABELS,
  ACTION_ORDER,
  type Action,
  type AdRow,
} from "./constants";
import {
  DEFAULT_SORT,
  DEFAULT_DIR,
  isSortKey,
  filterAndSortRooms,
  type SortKey,
} from "@/lib/inventory-filter";

export const dynamic = "force-dynamic";

// Service role only to read auth users' profile names (see the ad tally).
function adminClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL!;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY!;
  return createServiceClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

/**
 * One ad link, in a form two copies of the same ad share: no tracking
 * parameters (utm_*, fbclid…), no #fragment, no trailing slash, host in lower
 * case. Anything that doesn't parse is compared as typed.
 */
function adUrlKey(url: string): string {
  const raw = url.trim();
  try {
    const u = new URL(raw);
    for (const k of [...u.searchParams.keys()]) {
      if (/^(utm_|fbclid$|gclid$|ref$|referral_|tracking)/i.test(k))
        u.searchParams.delete(k);
    }
    u.hash = "";
    u.searchParams.sort();
    const path = u.pathname.replace(/\/+$/, "");
    const qs = u.searchParams.toString();
    return `${u.host.toLowerCase()}${path}${qs ? `?${qs}` : ""}`;
  } catch {
    return raw.toLowerCase();
  }
}

/** Why an ad failed the link check (src/lib/ad-check.ts), or null. */
function adProblem(a: {
  check_status: string | null;
  check_problem: string | null;
}): string | null {
  if (a.check_status !== "bad") return null;
  return (
    a.check_problem?.trim() || "This link doesn't open a live SpareRoom ad."
  );
}

/** A portal user's profile name, as `currentPosterName` (inventory/actions.ts)
 *  snapshots it onto room_ads.posted_by. */
function profileName(meta: Record<string, unknown> | undefined): string | null {
  const pick = (v: unknown) =>
    typeof v === "string" && v.trim() ? v.trim() : null;
  return pick(meta?.display_name) ?? pick(meta?.full_name);
}

type PropertyRel = {
  id: string;
  building_name: string | null;
  street_address: string;
  unit_number: string;
  neighborhood: string | null;
  unit_amenities: string[];
  building_amenities: string[];
};

type TenantRel = { id: string; full_name: string };
type TenancyRel = {
  id: string;
  status: "active" | "ended" | "upcoming";
  start_date: string;
  move_out_date: string | null;
  tenants: TenantRel | TenantRel[] | null;
};

type Row = {
  id: string;
  room_number: string | null;
  base_rent: number | null;
  bundle_fee: number | null;
  total_rent: number | null;
  available_from: string | null;
  status: "occupied" | "available" | "reserved" | "maintenance";
  marketing_description: string | null;
  photos_url: string | null;
  has_private_bathroom: boolean;
  has_ac: boolean;
  facebook_ads: boolean;
  listing_action: Action;
  // Every ad posted for this room (see room_ads); attached after the query.
  ads: AdRow[];
  properties: PropertyRel | PropertyRel[] | null;
  tenancies: TenancyRel[] | null;
};

function fmtMoney(n: number | null) {
  if (n === null) return "—";
  return `$${n.toLocaleString()}`;
}

const todayStr = () => todayISO();

type PageProps = {
  searchParams: Promise<{
    sort?: string;
    dir?: string;
    poster?: string;
  }>;
};

// Build an /inventory URL preserving the current sort while toggling the
// ad-poster filter. Keeps the URL clean when everything is at its default.
function inventoryHref(
  sortKey: SortKey,
  sortDir: "asc" | "desc",
  poster: string | null,
): string {
  const qs = new URLSearchParams();
  if (!(sortKey === DEFAULT_SORT && sortDir === DEFAULT_DIR)) {
    qs.set("sort", sortKey);
    qs.set("dir", sortDir);
  }
  if (poster) qs.set("poster", poster);
  return qs.toString() ? `/inventory?${qs.toString()}` : "/inventory";
}

export default async function InventoryPage({ searchParams }: PageProps) {
  const params = await searchParams;
  const sortKey = isSortKey(params.sort) ? params.sort : DEFAULT_SORT;
  const sortDir = params.dir === "desc" ? "desc" : "asc";
  const posterFilter = params.poster?.trim() || null;

  const supabase = await createClient();
  const today = todayStr();

  // Rooms that aren't currently listed — candidates for "+ Add Inventory".
  // Anything not matching the inventory filter above: reserved/maintenance, or
  // occupied with no scheduled move-out (a "filled" room).
  type AddableRow = {
    id: string;
    room_number: string | null;
    status: "occupied" | "available" | "reserved" | "maintenance";
    available_from: string | null;
    pending_tenant: boolean;
    properties:
      | {
          building_name: string | null;
          street_address: string;
          unit_number: string;
        }
      | {
          building_name: string | null;
          street_address: string;
          unit_number: string;
        }[]
      | null;
    tenancies:
      | {
          id: string;
          status: "active" | "ended" | "upcoming";
          start_date: string;
          tenant_id: string | null;
          tenants: { full_name: string } | { full_name: string }[] | null;
        }[]
      | null;
  };

  // All four reads are independent — one parallel round-trip.
  const [
    { data, error },
    { data: adRowsData },
    { data: allRoomsData },
    { data: recipientData },
    { data: usersData },
  ] = await Promise.all([
    supabase
      .from("rooms")
      .select(
        `id, room_number, base_rent, bundle_fee, total_rent, available_from, status,
         marketing_description, photos_url, has_private_bathroom, has_ac,
         facebook_ads, listing_action,
         properties!inner(id, building_name, street_address, unit_number, neighborhood,
                    unit_amenities, building_amenities),
         tenancies(id, status, start_date, move_out_date, tenants(id, full_name))`,
      )
      .or(
        `status.eq.available,and(status.eq.occupied,available_from.gte.${today})`,
      )
      .eq("pending_tenant", false)
      // Rooms of retired properties are not for rent.
      .is("properties.archived_at", null)
      .order("available_from", { ascending: true, nullsFirst: true })
      // Secondary key keeps date-ties in a stable order across refetches.
      .order("room_number", { ascending: true })
      .returns<Omit<Row, "ads">[]>(),
    // All ads across every room — used both to attach each room's ads and to
    // tally ads-per-poster below.
    supabase
      .from("room_ads")
      .select(
        "id, room_id, url, posted_by, posted_by_user_id, check_status, check_problem",
      )
      .order("created_at", { ascending: true }),
    supabase
      .from("rooms")
      .select(
        `id, room_number, status, available_from, pending_tenant,
         properties!inner(building_name, street_address, unit_number),
         tenancies(id, status, start_date, tenant_id, tenants(full_name))`,
      )
      .is("properties.archived_at", null)
      .order("room_number", { ascending: true })
      .returns<AddableRow[]>(),
    supabase
      .from("notification_recipients")
      .select("id, email, label")
      .returns<{ id: string; email: string; label: string | null }[]>(),
    adminClient().auth.admin.listUsers({ page: 1, perPage: 1000 }),
  ]);

  const allAds = (adRowsData ?? []) as {
    id: string;
    room_id: string;
    url: string;
    posted_by: string | null;
    posted_by_user_id: string | null;
    check_status: string | null;
    check_problem: string | null;
  }[];
  // Each ad is removable only by its poster (master: any); see ad-owner.ts.
  const viewer = await getSessionUser();
  const adsByRoom = new Map<string, AdRow[]>();
  for (const a of allAds) {
    const list = adsByRoom.get(a.room_id) ?? [];
    list.push({
      id: a.id,
      url: a.url,
      posted_by: a.posted_by,
      can_delete: canDeleteAd(a, viewer),
      problem: adProblem(a),
    });
    adsByRoom.set(a.room_id, list);
  }

  const rooms: Row[] = (data ?? []).map((r) => ({
    ...r,
    ads: adsByRoom.get(r.id) ?? [],
  }));

  const inInventory = (status: string, af: string | null) =>
    status === "available" ||
    (status === "occupied" && af !== null && af >= today);

  const addableRooms: AddableRoom[] = (allRoomsData ?? [])
    .filter(
      (r) => !r.pending_tenant && !inInventory(r.status, r.available_from),
    )
    .map((r) => {
      const pr = one(r.properties);
      const unit = pr ? unitLabel(pr) : "—";
      const roomNum = r.room_number?.replace(/^room\s+/i, "") ?? "";
      const active = (r.tenancies ?? []).find((t) => t.status === "active");
      const upcoming = (r.tenancies ?? []).find((t) => t.status === "upcoming");
      return {
        id: r.id,
        label: roomNum ? `${unit} · Room ${roomNum}` : unit,
        status: r.status,
        tenancyId: active?.id ?? null,
        tenantId: active?.tenant_id ?? null,
        tenantName: active ? (one(active.tenants)?.full_name ?? null) : null,
        upcomingTenantName: upcoming
          ? (one(upcoming.tenants)?.full_name ?? null)
          : null,
        upcomingStart: upcoming?.start_date ?? null,
      };
    })
    .sort((a, b) =>
      a.label.localeCompare(b.label, undefined, { numeric: true }),
    );

  // Ads-posted tally per person. Each ad's `posted_by` is a snapshot of whoever
  // saved it (display name, else email). A person's count is their distinct ad
  // links: one ad attached to several rooms counts once (adUrlKey ignores
  // tracking parameters, so two copies of a link match). We count only ads on rooms
  // currently in inventory (the same filter the table uses), so ads left behind
  // on a since-filled/unlisted room stop counting once that room drops out of
  // the listing. The list is seeded with everyone on the notification-recipients
  // list (so configured people show even with zero ads) and then unioned with
  // anyone who has posted an ad but isn't on that list — matching a recipient to
  // their posts by their label, their email, or the profile name of the portal
  // user with that email (posted_by snapshots the profile name, which rarely
  // equals the label someone typed on the notifications list).
  // (recipientData is fetched in the parallel block above.)

  // Only rooms currently listed count toward the tally.
  const inventoryRoomIds = new Set(rooms.map((r) => r.id));

  // key (lowercased poster string) -> { display name, distinct ad links,
  // distinct links that failed the link check }
  const adCountByPoster = new Map<
    string,
    { name: string; urls: Set<string>; bad: Set<string> }
  >();
  // The signed-in user's own flagged ads on listed rooms, for their pop-up.
  const myAdProblems: AdProblem[] = [];
  const roomLabelById = new Map(
    rooms.map((r) => {
      const pr = one(r.properties);
      const unit = pr ? unitLabel(pr) : "—";
      return [r.id, r.room_number ? `${unit} · Room ${r.room_number}` : unit];
    }),
  );
  for (const a of allAds) {
    if (!inventoryRoomIds.has(a.room_id)) continue;
    const problem = adProblem(a);
    if (problem && isOwnAd(a, viewer)) {
      myAdProblems.push({
        id: a.id,
        roomId: a.room_id,
        room: roomLabelById.get(a.room_id) ?? "Room",
        url: a.url,
        problem,
      });
    }
    const raw = a.posted_by?.trim();
    if (!raw) continue;
    const key = raw.toLowerCase();
    let cur = adCountByPoster.get(key);
    if (!cur) {
      cur = { name: raw, urls: new Set(), bad: new Set() };
      adCountByPoster.set(key, cur);
    }
    cur.urls.add(adUrlKey(a.url));
    if (problem) cur.bad.add(adUrlKey(a.url));
  }

  const recipientAdCounts: {
    id: string;
    name: string;
    count: number;
    /** Of those links, how many failed the link check. */
    bad: number;
    keys: string[];
  }[] = [];
  const usedKeys = new Set<string>();
  const nameByEmail = new Map<string, string>();
  for (const u of usersData?.users ?? []) {
    const name = profileName(u.user_metadata);
    if (u.email && name) nameByEmail.set(u.email.toLowerCase(), name);
  }
  for (const rec of recipientData ?? []) {
    const label = rec.label?.trim() || null;
    const email = rec.email.trim();
    const keys = [
      ...new Set(
        [
          label?.toLowerCase(),
          email.toLowerCase(),
          nameByEmail.get(email.toLowerCase())?.toLowerCase(),
        ].filter((k): k is string => !!k),
      ),
    ];
    const urls = new Set<string>();
    const bad = new Set<string>();
    for (const k of keys) {
      for (const u of adCountByPoster.get(k)?.urls ?? []) urls.add(u);
      for (const u of adCountByPoster.get(k)?.bad ?? []) bad.add(u);
      usedKeys.add(k);
    }
    recipientAdCounts.push({
      id: rec.id,
      name: label ?? email,
      count: urls.size,
      bad: bad.size,
      keys,
    });
  }
  // Anyone who posted an ad but isn't on the recipients list.
  for (const [key, { name, urls, bad }] of adCountByPoster) {
    if (usedKeys.has(key)) continue;
    recipientAdCounts.push({
      id: `poster:${key}`,
      name,
      count: urls.size,
      bad: bad.size,
      keys: [key],
    });
  }
  recipientAdCounts.sort(
    (a, b) => b.count - a.count || a.name.localeCompare(b.name),
  );

  // When a poster pill is selected, narrow the table to that person's ads.
  const selectedPoster = posterFilter
    ? (recipientAdCounts.find((r) => r.id === posterFilter) ?? null)
    : null;
  const posterKeys = selectedPoster ? new Set(selectedPoster.keys) : null;

  const filtered = filterAndSortRooms(rooms, {
    sort: sortKey,
    dir: sortDir,
    posterKeys,
  });

  // Query string that mirrors the current table view, so the sheet downloads
  // export exactly what's on screen (same filters + sort) at click time.
  const exportQuery = (() => {
    const qs = new URLSearchParams();
    if (!(sortKey === DEFAULT_SORT && sortDir === DEFAULT_DIR)) {
      qs.set("sort", sortKey);
      qs.set("dir", sortDir);
    }
    if (posterFilter) qs.set("poster", posterFilter);
    const s = qs.toString();
    return s ? `?${s}` : "";
  })();

  return (
    <div className="mx-auto w-full max-w-7xl">
      <AdProblemsPopup problems={myAdProblems} />
      <header className="flex flex-wrap items-start justify-between gap-3 border-b border-stone/60 pb-4">
        <div>
          <h1 className="flex items-baseline gap-3 text-3xl tracking-tight text-ink">
            <span className="font-display text-accent-text">Inventory</span>
            <span className="rounded-full bg-warm px-2.5 py-0.5 text-xs font-medium tracking-normal text-muted">
              {filtered.length} {filtered.length === 1 ? "room" : "rooms"}
            </span>
          </h1>
          <p className="mt-1 text-sm text-muted">
            Rooms you can list right now — available today, and scheduled to
            open up.
          </p>
        </div>
        <div className="flex shrink-0 flex-wrap gap-2">
          <a
            href={`/inventory/export-full${exportQuery}`}
            download
            className="rounded-full border border-stone bg-white px-4 py-2 text-sm font-medium text-ink shadow-sm transition hover:border-accent hover:text-accent-text"
          >
            ↓ Download Sheet
          </a>
          <a
            href={`/inventory/export${exportQuery}`}
            download
            className="rounded-full border border-stone bg-white px-4 py-2 text-sm font-medium text-ink shadow-sm transition hover:border-accent hover:text-accent-text"
          >
            ↓ Download Shareable Sheet
          </a>
        </div>
      </header>

      <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl bg-white p-3 shadow-sm ring-1 ring-stone/40">
        <span className="text-xs uppercase tracking-wide text-muted">
          Listing action
        </span>
        {ACTION_ORDER.map((a) => (
          <span
            key={a}
            className="inline-flex items-center gap-1.5 text-xs text-ink"
          >
            <span
              className={`h-3 w-3 shrink-0 rounded-sm ring-1 ring-stone/40 ${ACTION_SWATCH[a]}`}
              aria-hidden
            />
            {ACTION_LABELS[a]}
          </span>
        ))}
      </div>

      {recipientAdCounts.length > 0 && (
        <section className="mt-4 rounded-xl bg-white p-3 shadow-sm ring-1 ring-stone/40">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="text-sm uppercase tracking-wide text-muted">
              Ads posted by user
            </h2>
            {selectedPoster && (
              <Link
                href={inventoryHref(sortKey, sortDir, null)}
                scroll={false}
                className="text-xs uppercase tracking-wide text-accent-text hover:text-accent-dark"
              >
                Clear filter
              </Link>
            )}
          </div>
          <ul className="mt-2 flex flex-wrap gap-2">
            {recipientAdCounts.map((r) => {
              const active = selectedPoster?.id === r.id;
              return (
                <li key={r.id}>
                  <Link
                    href={inventoryHref(sortKey, sortDir, active ? null : r.id)}
                    scroll={false}
                    aria-pressed={active}
                    className={`inline-flex items-center gap-2 rounded-full border px-3 py-1 text-xs transition ${
                      active
                        ? "border-accent bg-accent/15 text-ink"
                        : "border-stone bg-cream/60 text-ink hover:border-accent"
                    }`}
                  >
                    <span className="font-medium">{r.name}</span>
                    {r.bad > 0 && (
                      <span
                        title={`${r.bad} ad ${r.bad === 1 ? "link doesn't" : "links don't"} open a live SpareRoom ad`}
                        aria-label={`${r.bad} ad ${r.bad === 1 ? "link needs" : "links need"} fixing`}
                        className="inline-flex h-5 min-w-[1.25rem] items-center justify-center rounded-full bg-red-600 px-1.5 text-xs font-bold text-white"
                      >
                        !{r.bad > 1 ? ` ${r.bad}` : ""}
                      </span>
                    )}
                    <span className="inline-flex h-5 min-w-[1.25rem] items-center justify-center rounded-full bg-accent px-1.5 text-xs font-semibold text-amber-950">
                      {r.count}
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {error && <p className="mt-6 text-sm text-red-700">{error.message}</p>}

      {rooms.length === 0 && (
        <p className="mt-10 rounded-xl bg-white px-6 py-10 text-center text-sm text-muted shadow-sm">
          No rooms to list right now. A room appears here when its status is
          <em> Available </em>or when an active tenancy is scheduled to end.
        </p>
      )}

      {rooms.length > 0 && filtered.length === 0 && selectedPoster && (
        <p className="mt-10 rounded-xl bg-white px-6 py-10 text-center text-sm text-muted shadow-sm">
          No currently-listed rooms were posted by{" "}
          <span className="font-medium text-ink">{selectedPoster.name}</span>.{" "}
          <Link
            href={inventoryHref(sortKey, sortDir, null)}
            scroll={false}
            className="text-accent-text underline hover:text-accent-dark"
          >
            Clear filter
          </Link>
        </p>
      )}

      {filtered.length > 0 && (
        <div className="mt-4 max-h-[calc(100vh-5.5rem)] overflow-auto rounded-xl bg-white shadow-sm ring-1 ring-stone/40">
          {/* This wrapper is also the vertical scroller (viewport-capped):
              sticky sticks only within its scroll container, so the top-0
              thead needs the vertical scrolling to happen here, not on the
              page. */}
          <table className="w-full min-w-[1450px] text-sm">
            <thead className="sticky top-0 z-10 bg-warm text-center text-xs uppercase tracking-wide text-muted">
              <tr className="divide-x divide-stone/40">
                {/* One sticky cell for the whole frozen pane (row #, delete,
                    action stripe, unit) — a single cell can't develop seams,
                    unlike per-column sticky offsets. */}
                <th className="sticky left-0 border-r border-stone/40 bg-warm px-0 py-2 font-medium">
                  <div className="flex items-center gap-1 pl-3.5 pr-3">
                    <span className="w-6 shrink-0 text-center">#</span>
                    <span className="w-10 shrink-0" aria-hidden />
                    <span className="flex-1 px-2 text-center">
                      <SortLink
                        label="Unit"
                        sortKey="unit"
                        activeSort={sortKey}
                        dir={sortDir}
                        poster={posterFilter}
                      />
                    </span>
                  </div>
                </th>
                <SortHeader
                  label="Neighborhood"
                  sortKey="neighborhood"
                  activeSort={sortKey}
                  dir={sortDir}
                  poster={posterFilter}
                />
                <th className="px-3 py-2 font-medium">Room Type</th>
                <SortHeader
                  label="Available"
                  sortKey="available"
                  activeSort={sortKey}
                  dir={sortDir}
                  poster={posterFilter}
                />
                <SortHeader
                  label="Rent"
                  sortKey="rent"
                  activeSort={sortKey}
                  dir={sortDir}
                  poster={posterFilter}
                />
                <SortHeader
                  label="Services"
                  sortKey="services"
                  activeSort={sortKey}
                  dir={sortDir}
                  poster={posterFilter}
                />
                <SortHeader
                  label="Total"
                  sortKey="total"
                  activeSort={sortKey}
                  dir={sortDir}
                  poster={posterFilter}
                />
                <th className="px-3 py-2 font-medium">Amenities</th>
                <th className="px-3 py-2 font-medium">Photos</th>
                <th className="px-3 py-2 font-medium">Tenant</th>
                <th className="px-3 py-2 font-medium">Listing action</th>
                <th className="px-3 py-2 font-medium">Ad</th>
                <th className="px-3 py-2 font-medium">FB Ads</th>
                <th className="px-3 py-2 font-medium">Roommates</th>
                <th className="px-3 py-2 font-medium" />
              </tr>
            </thead>
            <tbody>
              {filtered.map((r, i) => (
                <InventoryRow
                  key={r.id}
                  room={r}
                  index={i + 1}
                  striped={i % 2 === 1}
                />
              ))}
            </tbody>
          </table>
        </div>
      )}

      <div className="mt-6 flex justify-center">
        <AddInventory rooms={addableRooms} today={today} />
      </div>
    </div>
  );
}

type SortLinkProps = {
  label: string;
  sortKey: SortKey;
  activeSort: SortKey;
  dir: "asc" | "desc";
  poster: string | null;
};

function SortLink({ label, sortKey, activeSort, dir, poster }: SortLinkProps) {
  const isActive = activeSort === sortKey;
  // Clicking the active column flips direction; a fresh column starts ascending.
  const nextDir = isActive && dir === "asc" ? "desc" : "asc";

  const href = inventoryHref(sortKey, nextDir, poster);
  const arrow = isActive ? (dir === "asc" ? "↑" : "↓") : "↕";

  return (
    <Link
      href={href}
      scroll={false}
      className={`group inline-flex items-center gap-1 ${
        isActive ? "text-ink" : "hover:text-ink"
      }`}
    >
      {label}
      <span
        className={`text-xs ${isActive ? "text-accent-text" : "text-stone group-hover:text-muted"}`}
      >
        {arrow}
      </span>
    </Link>
  );
}

function SortHeader(props: SortLinkProps) {
  return (
    <th className="px-3 py-2 font-medium text-center">
      <SortLink {...props} />
    </th>
  );
}

function InventoryRow({
  room,
  index,
  striped,
}: {
  room: Row;
  index: number;
  striped: boolean;
}) {
  const p = one(room.properties);
  const unitTitle = p ? unitLabel(p) : "—";

  const tenancies = (room.tenancies ?? [])
    .slice()
    .sort((a, b) => (a.start_date < b.start_date ? 1 : -1));
  const activeOutgoing = tenancies.find(
    (t) => t.status === "active" && t.move_out_date,
  );
  const previous = tenancies.find((t) => t.status === "ended");
  const featured = activeOutgoing ?? previous;
  const featuredTenant = featured ? one(featured.tenants) : null;

  return (
    <tr
      // Solid (not translucent) backgrounds: the frozen left cells inherit
      // this color and must fully cover columns scrolling under them.
      // Only plain rows get the hover wash: a row tinted for a listing action
      // keeps its color under the cursor.
      className={`h-12 divide-x divide-stone/30 border-t border-stone/30 ${
        room.listing_action === "no_action"
          ? `${striped ? "bg-stripe" : "bg-white"} hover:bg-stripe`
          : ACTION_TINT[room.listing_action]
      }`}
    >
      <td className="sticky left-0 z-[1] border-r border-stone/40 bg-inherit px-0 py-2.5 align-middle">
        <span
          aria-hidden
          className={`absolute inset-y-0 left-0 w-1.5 ${ACTION_BORDER[room.listing_action].replace("border-l-", "bg-")}`}
        />
        <div className="flex items-center gap-1 pl-3.5 pr-3">
          <span className="w-6 shrink-0 text-center tabular-nums text-xs text-muted">
            {index}
          </span>
          <DeleteListingButton
            roomId={room.id}
            label={unitTitle}
            tenancyId={activeOutgoing?.id ?? null}
          />
          <span className="flex-1 px-2 text-center">
            <Link
              href={`/inventory/${room.id}`}
              className="whitespace-nowrap font-medium text-accent-text underline decoration-accent/40 underline-offset-2 hover:text-accent-dark hover:decoration-accent-dark"
            >
              {unitTitle}
            </Link>
          </span>
        </div>
      </td>
      <td className="whitespace-nowrap px-3 py-2.5 text-center align-middle text-xs text-ink">
        {p?.neighborhood || <span className="text-muted">—</span>}
      </td>
      <td className="px-3 py-2.5 text-center align-middle text-ink">
        {room.room_number?.replace(/^room\s+/i, "") || "—"}
      </td>
      <td className="px-2 py-1.5 text-center align-middle">
        <InlineDateEdit roomId={room.id} date={room.available_from} />
      </td>
      <td className="px-2 py-1.5 text-center align-middle">
        <InlineBaseRentEdit roomId={room.id} value={room.base_rent} />
      </td>
      <td className="px-2 py-1.5 text-center align-middle">
        <InlineServicesEdit roomId={room.id} value={room.bundle_fee} />
      </td>
      <td className="px-3 py-1.5 text-center align-middle tabular-nums font-medium text-ink">
        {fmtMoney(room.total_rent)}
      </td>
      <td className="px-3 py-1.5 text-center align-middle">
        <InlineAmenitiesEdit
          roomId={room.id}
          propertyId={p?.id ?? null}
          values={{
            has_private_bathroom: room.has_private_bathroom,
            has_ac: room.has_ac,
            unit_amenities: p?.unit_amenities ?? [],
            building_amenities: p?.building_amenities ?? [],
          }}
        >
          <AmenitiesTags tags={amenityTags(room, p)} />
        </InlineAmenitiesEdit>
      </td>
      <td className="px-3 py-1.5 text-center align-middle">
        <InlinePhotosEdit roomId={room.id} url={room.photos_url} />
      </td>
      <td className="px-3 py-2.5 text-center align-middle text-xs">
        {featuredTenant ? (
          <Link
            href={`/tenants/${featuredTenant.id}`}
            className="whitespace-nowrap font-medium text-accent-text underline decoration-accent/40 underline-offset-2 hover:text-accent-dark hover:decoration-accent-dark"
          >
            {featuredTenant.full_name}
          </Link>
        ) : (
          <span className="text-muted">—</span>
        )}
      </td>
      <td className="px-3 py-2.5 text-center align-middle">
        <ListingActionSelector roomId={room.id} current={room.listing_action} />
      </td>
      <td className="px-3 py-2.5 text-center align-middle">
        <InlineAdEdit roomId={room.id} ads={room.ads} />
      </td>
      <td className="px-3 py-2.5 text-center align-middle">
        <InlineFacebookAdsToggle
          roomId={room.id}
          on={room.facebook_ads}
          locked={room.listing_action === "delete_listing"}
        />
      </td>
      <td className="px-3 py-2.5 text-center align-middle">
        {p ? (
          <Link
            href={`/properties/${p.id}#residents`}
            className="whitespace-nowrap text-xs text-purple-700 underline underline-offset-2 hover:text-purple-900"
          >
            Roommates
          </Link>
        ) : (
          <span className="text-muted">—</span>
        )}
      </td>
      <td className="px-3 py-2.5 text-center align-middle">
        <div className="flex items-center justify-center gap-2">
          {room.marketing_description && (
            <CopyListing text={room.marketing_description} />
          )}
        </div>
      </td>
    </tr>
  );
}

function amenityTags(
  room: Pick<Row, "has_private_bathroom" | "has_ac">,
  property: PropertyRel | null,
): string[] {
  const tags: string[] = [];
  if (room.has_private_bathroom) tags.push("Private bath");
  if (room.has_ac) tags.push("AC");
  tags.push(...(property?.unit_amenities ?? []));
  tags.push(...(property?.building_amenities ?? []));
  return tags;
}
