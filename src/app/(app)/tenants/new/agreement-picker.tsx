"use client";

import { useRouter } from "next/navigation";

export type RoomAgreementOption = {
  id: string;
  tenantName: string;
  /** Lease start, "YYYY-MM-DD". */
  startDate: string;
  signed: boolean;
};

function fmtDate(s: string) {
  const [y, m, d] = s.split("-");
  return y && m && d ? `${m}/${d}/${y.slice(2)}` : s;
}

/** The agreements sent for one listing-to-fill. Picking a person opens the
 *  form below prefilled from their agreement, with this room selected. */
export function AgreementPicker({
  roomId,
  agreements,
}: {
  roomId: string;
  agreements: RoomAgreementOption[];
}) {
  const router = useRouter();
  if (agreements.length === 0) return null;

  return (
    <select
      value=""
      aria-label="Add a tenant from an agreement sent for this room"
      onChange={(e) => {
        const id = e.target.value;
        if (!id) return;
        router.push(
          `/tenants/new?room_id=${roomId}&agreement=${id}#add-tenant`,
        );
      }}
      className="max-w-[13rem] rounded-full border border-stone bg-white px-3 py-1 text-xs text-ink focus:border-accent focus:outline-none"
    >
      <option value="">Agreements sent ({agreements.length})</option>
      {agreements.map((a) => (
        <option key={a.id} value={a.id}>
          {a.tenantName} · from {fmtDate(a.startDate)} ·{" "}
          {a.signed ? "signed" : "not signed"}
        </option>
      ))}
    </select>
  );
}
