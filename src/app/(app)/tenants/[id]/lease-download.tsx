"use client";

import { useState } from "react";
import { getLeaseDownloadUrl } from "../actions";

export function LeaseDownload({
  tenancyId,
  unsigned = false,
}: {
  tenancyId: string;
  /** The PDF on file is the agreement as sent, not yet signed. */
  unsigned?: boolean;
}) {
  const [pending, setPending] = useState(false);

  return (
    <button
      type="button"
      disabled={pending} aria-busy={pending}
      onClick={async () => {
        setPending(true);
        const result = await getLeaseDownloadUrl(tenancyId);
        setPending(false);
        if (result.error) {
          alert(result.error);
          return;
        }
        if (result.url) {
          window.open(result.url, "_blank", "noopener,noreferrer");
        }
      }}
      className="rounded-full border border-stone bg-white px-3.5 py-1.5 text-sm font-medium text-ink shadow-sm transition hover:bg-warm disabled:opacity-50"
    >
      {pending ? "Opening…" : unsigned ? "View (unsigned) ↗" : "View ↗"}
    </button>
  );
}
