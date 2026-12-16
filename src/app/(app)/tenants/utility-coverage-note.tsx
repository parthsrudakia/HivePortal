import type { UtilityCoverage } from "@/lib/utility-coverage";

/**
 * Whether the unit's electric/gas bills are in for the tenant's whole stay,
 * so the balance can be settled. Rules in src/lib/utility-coverage.ts.
 */
export function UtilityCoverageNote({ coverage }: { coverage: UtilityCoverage }) {
  const covered = coverage.status === "covered";
  return (
    <span className="mt-1 flex flex-col items-end gap-0.5 text-right text-xs">
      <span
        className={`rounded-full px-2 py-0.5 font-medium ${
          covered
            ? "bg-green-50 text-green-800"
            : "border border-amber-200 bg-amber-50 text-amber-800"
        }`}
      >
        {covered
          ? "Full Utility Period Covered"
          : "Full Utility Period Coverage Pending"}
      </span>
      {coverage.detail && (
        <span className="text-muted">{coverage.detail}</span>
      )}
    </span>
  );
}
