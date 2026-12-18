import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { one } from "@/lib/relations";
import { AddTenantForm } from "./add-tenant-form";
import { RestoreListingButton } from "./restore-listing";
import { AgreementPicker, type RoomAgreementOption } from "./agreement-picker";
import { fetchAssignableRooms } from "../room-options";
import { addDaysISO, todayISO } from "@/lib/date";
import { bankPayerNameDisplay } from "@/lib/reconciliation/parsers";
import { namesLookSimilar } from "@/lib/reconciliation/similar-name";

export const dynamic = "force-dynamic";

type PropertyRel = {
  building_name: string | null;
  street_address: string;
  unit_number: string;
};
type RoomRow = {
  id: string;
  room_number: string | null;
  total_rent: number | null;
  status: "available" | "occupied" | "reserved" | "maintenance";
  available_from: string | null;
  properties: PropertyRel | PropertyRel[] | null;
  tenancies: { status: string; move_out_date: string | null }[];
};

type PageProps = {
  searchParams: Promise<{ room_id?: string; agreement?: string }>;
};

// Shape of agreement_requests.input (the AgreementInput snapshot the signed
// PDF was rendered from) — only the fields the prefill needs.
type AgreementInputSnapshot = {
  rent?: string;
  securityDeposit?: string;
  leaseStartDate?: string;
  leaseEndDate?: string;
  proRateRent?: string;
};

/** An agreement sent this recently is offered on its room's listing-to-fill
 *  even when its lease starts before the room's last vacant date. */
const RECENT_AGREEMENT_DAYS = 30;

/** How far back an unassigned bank transaction is checked for a name similar
 *  to the person an agreement went out to. */
const SIMILAR_TRANSACTION_DAYS = 45;

function recentAgreementCutoff(): number {
  return Date.now() - RECENT_AGREEMENT_DAYS * 86_400_000;
}

export default async function NewTenantPage({ searchParams }: PageProps) {
  const { room_id, agreement } = await searchParams;
  const defaultRoomId =
    typeof room_id === "string" && room_id.length > 0 ? room_id : "";
  const agreementId =
    typeof agreement === "string" && agreement.length > 0 ? agreement : "";

  const supabase = await createClient();

  // Coming from the signing tally's "Add a tenant" button: prefill the form
  // from the agreement, and attach its PDF on save when it's signed.
  let agreementPrefill = null;
  // The room the agreement was sent for (set on every agreement sent since
  // the room became mandatory) preselects the room picker unless ?room_id=
  // was given explicitly.
  let agreementRoomId = "";
  if (agreementId) {
    const { data: request } = await supabase
      .from("agreement_requests")
      .select(
        "id, status, tenant_name, recipient_email, signed_pdf_path, room_id, input",
      )
      .eq("id", agreementId)
      .maybeSingle();
    // An outstanding (pending) request prefills too and attaches its
    // unsigned PDF; it stays in the tally until it's signed, when the signed
    // copy takes the unsigned one's place on the profile.
    const signed = request?.status === "signed" && !!request.signed_pdf_path;
    if (request && (signed || request.status === "pending")) {
      agreementRoomId = request.room_id ?? "";
      const input = (request.input ?? {}) as AgreementInputSnapshot;
      agreementPrefill = {
        agreementRequestId: request.id,
        signed,
        fullName: request.tenant_name,
        email: request.recipient_email,
        monthlyRent: input.rent ?? "",
        securityDeposit: input.securityDeposit ?? "",
        startDate: input.leaseStartDate ?? "",
        leaseEndDate: input.leaseEndDate ?? "",
        firstMonthRent: input.proRateRent ?? "",
      };
    }
  }

  // Assignable rooms (availability rule + live-tenancy cross-check) live in
  // room-options.ts, shared with the tenant-detail transfer/reactivate
  // dialogs. ?room_id= keeps the requested room even if it doesn't match.
  const [rooms, { data: pendingData }] = await Promise.all([
    fetchAssignableRooms(supabase, {
      includeRoomId: defaultRoomId || agreementRoomId,
    }),
    // Listings the admin pulled off Inventory ("delete listing") that are
    // waiting to be filled with a tenant. A room whose replacement tenant is
    // already in place (an upcoming tenancy, or an active one with no move-out
    // date) is filled even if the flag went stale. An active tenancy that has
    // a move-out date is the outgoing tenant, so the listing still needs
    // filling and stays in the list.
    supabase
      .from("rooms")
      .select(
        "id, room_number, total_rent, properties(building_name, street_address, unit_number), tenancies(status, move_out_date)",
      )
      .eq("pending_tenant", true)
      .order("room_number", { ascending: true })
      .returns<RoomRow[]>(),
  ]);

  const pendingRooms = (pendingData ?? []).filter(
    (r) =>
      !r.tenancies.some(
        (tn) =>
          tn.status === "upcoming" ||
          (tn.status === "active" && !tn.move_out_date),
      ),
  );

  // Agreements sent for each of those rooms, for the per-room dropdown: still
  // outstanding or signed, not yet on a tenancy, and either with a lease
  // starting on or after the room's last vacant date (the day after its
  // latest move-out) or sent in the last 30 days, whatever its start date.
  // Older agreements from before the previous tenant aren't offered.
  // Agreements sent before the room became mandatory carry no room and can't
  // be listed.
  const agreementsByRoom = new Map<string, RoomAgreementOption[]>();
  if (pendingRooms.length > 0) {
    const lastMoveOut = new Map<string, string>();
    for (const r of pendingRooms) {
      const latest = r.tenancies
        .map((tn) => tn.move_out_date)
        .filter((d): d is string => !!d)
        .sort()
        .at(-1);
      if (latest) lastMoveOut.set(r.id, latest);
    }
    const recentCutoff = recentAgreementCutoff();
    const { data: sent } = await supabase
      .from("agreement_requests")
      .select("id, status, tenant_name, room_id, sent_at, input")
      .in(
        "room_id",
        pendingRooms.map((r) => r.id),
      )
      .in("status", ["pending", "signed"])
      .is("assigned_tenancy_id", null)
      .order("sent_at", { ascending: false });

    // Unassigned bank transactions from the last 45 days, to hint beside a
    // person's name that money under a similar name has come in. Read-only:
    // nothing is assigned from here. Dismissed rows and not-rent payers are
    // left out, as on Reconciliation. RLS limits these tables to people with
    // the ledger permission; everyone else simply gets no hint.
    const [{ data: unassigned }, { data: ignored }] = await Promise.all([
      supabase
        .from("reconciliation_deposits")
        .select("payer_key, raw_description, amount, deposit_date")
        .is("payment_id", null)
        .is("dismissed_at", null)
        .gte("deposit_date", addDaysISO(todayISO(), -SIMILAR_TRANSACTION_DAYS))
        .order("deposit_date", { ascending: false }),
      supabase.from("ignored_payers").select("payer_key"),
    ]);
    const ignoredKeys = new Set((ignored ?? []).map((p) => p.payer_key));
    const openTransactions = (unassigned ?? [])
      .filter((d) => !ignoredKeys.has(d.payer_key))
      .map((d) => ({
        payer: bankPayerNameDisplay(d.raw_description) || d.payer_key,
        amount: Number(d.amount),
        date: d.deposit_date,
      }));
    for (const a of sent ?? []) {
      if (!a.room_id) continue;
      const start = ((a.input ?? {}) as AgreementInputSnapshot).leaseStartDate;
      if (!start) continue;
      const movedOut = lastMoveOut.get(a.room_id);
      const startsAfterVacancy = !movedOut || start > movedOut;
      const sentRecently = new Date(a.sent_at).getTime() >= recentCutoff;
      if (!startsAfterVacancy && !sentRecently) continue;
      const list = agreementsByRoom.get(a.room_id) ?? [];
      list.push({
        id: a.id,
        tenantName: a.tenant_name,
        startDate: start,
        signed: a.status === "signed",
        latest: false,
        similarTransactions: openTransactions.filter((t) =>
          namesLookSimilar(a.tenant_name, t.payer),
        ),
      });
      agreementsByRoom.set(a.room_id, list);
    }
    // When one person has several agreements for the same room, mark the one
    // sent last. Each list is newest first, so that is the first one seen.
    for (const list of agreementsByRoom.values()) {
      const byName = new Map<string, RoomAgreementOption[]>();
      for (const option of list) {
        const key = option.tenantName.trim().toLowerCase().replace(/\s+/g, " ");
        byName.set(key, [...(byName.get(key) ?? []), option]);
      }
      for (const same of byName.values()) {
        if (same.length > 1) same[0].latest = true;
      }
    }
  }

  const pending = pendingRooms.map((r) => {
    const p = one(r.properties);
    const unitTitle = p
      ? `${p.building_name?.trim() || p.street_address} Apt ${p.unit_number}`
      : "—";
    return {
      id: r.id,
      label: `${unitTitle} · ${r.room_number ?? "Room"}`,
      total_rent: r.total_rent,
      agreements: agreementsByRoom.get(r.id) ?? [],
    };
  });

  return (
    <div className="mx-auto w-full max-w-3xl">
      <header className="border-b border-stone/60 pb-6">
        <Link
          href="/tenants"
          className="text-xs uppercase tracking-wide text-muted hover:text-ink"
        >
          ← Rent Tracker
        </Link>
        <h1 className="mt-2 text-3xl tracking-tight text-ink">
          Add a <span className="font-display text-accent-text">tenant</span>
        </h1>
      </header>

      {pending.length > 0 && (
        <div className="mt-6 rounded-2xl border border-accent/30 bg-accent/5 p-5">
          <h2 className="text-sm font-medium uppercase tracking-wide text-accent-text">
            Listings to fill ({pending.length})
          </h2>
          <p className="mt-1 text-xs text-muted">
            Rooms pulled from Inventory and waiting for a tenant. Pick one to
            prefill the room below, choose a person from the agreements sent for
            it to prefill their details too, or restore it to Inventory.
          </p>
          <ul className="mt-3 divide-y divide-stone/40">
            {pending.map((p) => (
              <li
                key={p.id}
                className="flex items-center justify-between gap-3 py-2 text-sm"
              >
                <span className="min-w-0 truncate text-ink">
                  {p.label}
                  {p.total_rent ? (
                    <span className="text-muted">
                      {" "}
                      — ${p.total_rent.toLocaleString()}
                    </span>
                  ) : null}
                </span>
                <span className="flex shrink-0 items-center gap-3">
                  <AgreementPicker roomId={p.id} agreements={p.agreements} />
                  <RestoreListingButton roomId={p.id} />
                  <Link
                    href={`/tenants/new?room_id=${p.id}#add-tenant`}
                    className="rounded-full bg-ink px-3 py-1 text-xs font-medium text-white hover:bg-accent-dark"
                  >
                    Fill →
                  </Link>
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div id="add-tenant" className="mt-8 scroll-mt-6">
        <AddTenantForm
          key={`${agreementPrefill?.agreementRequestId ?? "none"}:${defaultRoomId || agreementRoomId || "blank"}`}
          rooms={rooms}
          defaultRoomId={defaultRoomId || agreementRoomId}
          agreementPrefill={agreementPrefill}
        />
      </div>
    </div>
  );
}
