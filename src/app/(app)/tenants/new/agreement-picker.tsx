"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";

export type RoomAgreementOption = {
  id: string;
  tenantName: string;
  /** Lease start, "YYYY-MM-DD". */
  startDate: string;
  signed: boolean;
  /** True on the most recently sent agreement when the same person has more
   *  than one for this room. */
  latest: boolean;
  /** Unassigned bank transactions from a payer with a similar name (last 45
   *  days, newest first). A hint only: nothing is assigned from here. */
  similarTransactions: { payer: string; amount: number; date: string | null }[];
};

function fmtMoney(n: number) {
  return `$${n.toLocaleString(undefined, { maximumFractionDigits: 2 })}`;
}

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
  const [open, setOpen] = useState(false);
  const boxRef = useRef<HTMLDivElement>(null);

  // Close on an outside click or Escape.
  useEffect(() => {
    if (!open) return;
    function onDown(e: MouseEvent) {
      if (boxRef.current && !boxRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") setOpen(false);
    }
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  if (agreements.length === 0) return null;

  return (
    <div ref={boxRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="menu"
        aria-expanded={open}
        className={`flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition ${
          open
            ? "border-accent bg-accent/10 text-accent-text"
            : "border-accent/40 text-accent-text hover:border-accent hover:bg-accent/10"
        }`}
      >
        {agreements.length === 1
          ? "1 agreement"
          : `${agreements.length} agreements`}
        <svg
          viewBox="0 0 12 12"
          aria-hidden="true"
          className={`h-2.5 w-2.5 transition-transform ${open ? "rotate-180" : ""}`}
        >
          <path
            d="M2 4.5 6 8.5 10 4.5"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </button>
      {open && (
        <div
          role="menu"
          className="absolute right-0 top-full z-20 mt-2 w-80 overflow-hidden rounded-xl bg-white py-1.5 shadow-lg ring-1 ring-stone/40"
        >
          <p className="px-4 pb-1.5 pt-1 text-[10px] font-medium uppercase tracking-wide text-muted">
            Add tenant from agreement
          </p>
          {agreements.map((a) => (
            <Link
              key={a.id}
              role="menuitem"
              href={`/tenants/new?room_id=${roomId}&agreement=${a.id}#add-tenant`}
              onClick={() => setOpen(false)}
              className="flex items-start justify-between gap-3 px-4 py-2 hover:bg-cream focus:bg-cream focus:outline-none"
            >
              <span className="min-w-0">
                <span className="block truncate text-sm text-ink">
                  {a.tenantName}
                </span>
                <span className="block text-xs text-muted">
                  Lease from {fmtDate(a.startDate)}
                </span>
                {a.similarTransactions.length > 0 && (
                  <span className="mt-1 block text-xs text-accent-text">
                    Similar name transaction received:{" "}
                    {fmtMoney(a.similarTransactions[0].amount)}
                    {a.similarTransactions[0].date
                      ? ` on ${fmtDate(a.similarTransactions[0].date)}`
                      : ""}{" "}
                    from {a.similarTransactions[0].payer}
                    {a.similarTransactions.length > 1
                      ? ` (+${a.similarTransactions.length - 1} more)`
                      : ""}
                  </span>
                )}
              </span>
              <span className="flex shrink-0 items-center gap-1.5">
                {a.latest && (
                  <span className="rounded-full bg-accent px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-white">
                    Latest
                  </span>
                )}
                <span
                  className={`rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${
                    a.signed
                      ? "bg-accent/15 text-accent-text"
                      : "bg-warm text-muted"
                  }`}
                >
                  {a.signed ? "Signed" : "Not signed"}
                </span>
              </span>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
