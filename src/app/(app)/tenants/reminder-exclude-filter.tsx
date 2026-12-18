"use client";

import { useEffect, useMemo, useRef, useState } from "react";

export type OwingTenant = {
  id: string;
  name: string;
  balance: number;
  /** All they owe is utility overage charged this calendar month. */
  utilityOnly?: boolean;
};

const fmt = (n: number) =>
  `$${n.toLocaleString(undefined, { maximumFractionDigits: 2 })}`;

/**
 * One exclude list shared by the bulk email and text balance reminders: tick
 * the tenants who should NOT be reminded this time.
 */
export function ReminderExcludeFilter({
  tenants: unsorted,
  excluded,
  onChange,
  disabled = false,
}: {
  tenants: OwingTenant[];
  excluded: Set<string>;
  onChange: (next: Set<string>) => void;
  disabled?: boolean;
}) {
  // Biggest balance first (then by name), in the picker and the copied list.
  const tenants = useMemo(
    () =>
      [...unsorted].sort(
        (a, b) => b.balance - a.balance || a.name.localeCompare(b.name),
      ),
    [unsorted],
  );
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [copied, setCopied] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const q = query.trim().toLowerCase();
  const shown = q ? tenants.filter((t) => t.name.toLowerCase().includes(q)) : tenants;
  // One-click group: everyone whose whole balance is this month's utility
  // charge. Ticked when all of them are excluded.
  const utilityIds = tenants.filter((t) => t.utilityOnly).map((t) => t.id);
  const allUtilityExcluded =
    utilityIds.length > 0 && utilityIds.every((id) => excluded.has(id));
  const toggleUtility = () => {
    const next = new Set(excluded);
    for (const id of utilityIds) {
      if (allUtilityExcluded) next.delete(id);
      else next.add(id);
    }
    onChange(next);
  };
  // Who will actually be reminded: everyone owing, minus the exclusions.
  const remaining = tenants.filter((t) => !excluded.has(t.id));
  const copyRemaining = async () => {
    // Padded with spaces into two straight columns: names left-aligned,
    // amounts right-aligned to the cent.
    const amounts = remaining.map(
      (t) =>
        `$${t.balance.toLocaleString("en-US", {
          minimumFractionDigits: 2,
          maximumFractionDigits: 2,
        })}`,
    );
    const nameWidth = Math.max(0, ...remaining.map((t) => t.name.length));
    const amountWidth = Math.max(0, ...amounts.map((a) => a.length));
    const text = remaining
      .map(
        (t, i) =>
          `${t.name.padEnd(nameWidth)}  ${amounts[i].padStart(amountWidth)}`,
      )
      .join("\n");
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };
  const toggle = (id: string) => {
    const next = new Set(excluded);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    onChange(next);
  };

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        disabled={disabled || tenants.length === 0}
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className={`rounded-full border px-3 py-1 text-xs font-medium uppercase tracking-wide transition disabled:opacity-50 ${
          excluded.size > 0
            ? "border-accent bg-accent/10 text-accent-text"
            : "border-stone bg-white text-ink hover:bg-warm"
        }`}
      >
        {excluded.size > 0 ? `Excluding ${excluded.size}` : "Exclude tenants"}
      </button>

      {open && (
        <div className="absolute left-0 z-30 mt-2 w-72 max-w-[calc(100vw-2rem)] rounded-xl bg-white p-3 shadow-lg ring-1 ring-stone/40">
          <label
            className={`flex items-start gap-2 rounded-lg bg-cream px-2 py-1.5 text-sm text-ink ${
              utilityIds.length === 0 ? "opacity-50" : "cursor-pointer"
            }`}
          >
            <input
              type="checkbox"
              checked={allUtilityExcluded}
              disabled={utilityIds.length === 0}
              onChange={toggleUtility}
              className="mt-0.5 accent-accent"
            />
            <span>
              Exclude tenants who only owe a utility charge posted this month
              <span className="text-muted"> ({utilityIds.length})</span>
            </span>
          </label>
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search tenants"
            className="mt-2 w-full rounded-lg border border-stone bg-white px-3 py-1.5 text-sm text-ink focus:border-accent focus:outline-none"
          />
          <ul className="mt-2 max-h-64 overflow-y-auto">
            {shown.map((t) => (
              <li key={t.id}>
                <label className="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-sm text-ink hover:bg-cream">
                  <input
                    type="checkbox"
                    checked={excluded.has(t.id)}
                    onChange={() => toggle(t.id)}
                    className="accent-accent"
                  />
                  <span className="min-w-0 flex-1 truncate">
                    {t.name}
                    {t.utilityOnly && (
                      <span className="ml-1 text-xs text-muted">· utility only</span>
                    )}
                  </span>
                  <span className="tabular-nums text-xs text-muted">{fmt(t.balance)}</span>
                </label>
              </li>
            ))}
            {shown.length === 0 && (
              <li className="px-2 py-1.5 text-sm text-muted">No matches.</li>
            )}
          </ul>
          <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-stone/30 pt-2">
            <button
              type="button"
              onClick={copyRemaining}
              disabled={remaining.length === 0}
              title="Copies the name and balance of every tenant who will be reminded, after exclusions"
              className="rounded-full border border-stone bg-white px-3 py-1 text-xs font-medium text-ink transition hover:bg-warm disabled:opacity-50"
            >
              {copied ? "Copied" : `Copy list (${remaining.length})`}
            </button>
            {excluded.size > 0 && (
              <button
                type="button"
                onClick={() => onChange(new Set())}
                className="text-xs font-medium text-accent-text underline underline-offset-2 hover:text-accent-dark"
              >
                Clear exclusions
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
