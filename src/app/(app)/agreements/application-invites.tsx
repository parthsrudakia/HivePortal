"use client";

import { useState } from "react";
import { toast } from "sonner";
import { cancelApplicationInvite } from "./actions";

export type InviteRow = {
  id: string;
  url: string;
  status: "sent" | "used" | "expired" | "cancelled";
  /** Being completed by the website right now. */
  completing: boolean;
  applicantEmail: string;
  applicantName: string | null;
  place: string;
  rent: string;
  deposit: string;
  sentOn: string;
  expiresOn: string;
  usedOn: string | null;
  tenantName: string | null;
  tenantEmail: string | null;
  emailDiffers: boolean;
  depositEmailSent: boolean;
  /** Picked by the applicant on hiveny.com, not a link the team sent. */
  roomPick: boolean;
};

function WebsiteTag() {
  return (
    <span className="ml-2 rounded-full bg-sky-50 px-2 py-0.5 text-[11px] font-medium uppercase tracking-wide text-sky-800">
      Website
    </span>
  );
}

async function copy(url: string) {
  try {
    await navigator.clipboard.writeText(url);
    toast.success("Link copied.");
  } catch {
    toast.error("Couldn't copy. Select the link and copy it by hand.");
  }
}

/** Application links sent from the agreement form, and the ones made when an
 *  applicant picks an NJ room on hiveny.com/apply-now. */
export function ApplicationInvites({ invites }: { invites: InviteRow[] }) {
  const [cancelling, setCancelling] = useState<string | null>(null);

  const open = invites.filter((i) => i.status === "sent");
  const closed = invites.filter((i) => i.status !== "sent");

  const cancel = async (id: string, roomPick: boolean) => {
    const question = roomPick
      ? "Cancel this website room pick? The room is freed and no agreement goes out."
      : "Cancel this application link? The applicant won't be able to use it.";
    if (!window.confirm(question)) return;
    setCancelling(id);
    try {
      const res = await cancelApplicationInvite(id);
      if (res.ok) toast.success("Link cancelled.");
      else toast.error(res.error ?? "Couldn't cancel the link.");
    } finally {
      setCancelling(null);
    }
  };

  return (
    <section className="rounded-2xl bg-white p-6 shadow-sm">
      <h2 className="text-sm font-medium uppercase tracking-wide text-muted">
        Application links
      </h2>
      <p className="mt-1 text-xs text-muted">
        Sent with Send application link above, plus NJ rooms applicants picked
        on hiveny.com. Once they pay the fee, the agreement goes out with the
        rent and deposit shown.
      </p>

      <h3 className="mt-4 text-xs font-medium uppercase tracking-wide text-muted">
        Open links ({open.length})
      </h3>
      {open.length === 0 ? (
        <p className="mt-2 text-sm text-muted">No open application links.</p>
      ) : (
        <ul className="mt-2 divide-y divide-warm">
          {open.map((i) => (
            <li key={i.id} className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm">
              <div className="min-w-0">
                <p className="text-ink">
                  {i.applicantName ? `${i.applicantName} · ` : ""}
                  {i.applicantEmail}
                  {i.roomPick && <WebsiteTag />}
                </p>
                <p className="text-xs text-muted">
                  {i.place} · {i.rent}/mo · deposit {i.deposit} ·{" "}
                  {i.roomPick ? `picked ${i.sentOn}, holds the room until the agreement goes out` : `sent ${i.sentOn} · expires ${i.expiresOn}`}
                  {i.completing ? " · applying now" : ""}
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-4">
                {!i.roomPick && (
                  <button
                    type="button"
                    onClick={() => copy(i.url)}
                    className="text-xs font-semibold uppercase tracking-wider text-accent-text hover:text-accent-dark"
                  >
                    Copy link
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => cancel(i.id, i.roomPick)}
                  disabled={cancelling === i.id || i.completing}
                  className="text-xs text-muted hover:text-ink disabled:opacity-40"
                >
                  {cancelling === i.id ? "Cancelling…" : "Cancel"}
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}

      {closed.length > 0 && (
        <>
          <h3 className="mt-6 text-xs font-medium uppercase tracking-wide text-muted">
            Recent (last 30 days)
          </h3>
          <ul className="mt-2 divide-y divide-warm">
            {closed.map((i) => (
              <li key={i.id} className="py-3 text-sm">
                <p className="text-ink">
                  {i.tenantName ?? i.applicantName ?? i.applicantEmail}
                  <span className="ml-2 rounded-full bg-warm px-2 py-0.5 text-[11px] font-medium uppercase tracking-wide text-muted">
                    {i.status === "used" ? "applied" : i.status}
                  </span>
                  {i.roomPick && <WebsiteTag />}
                  {i.emailDiffers && (
                    <span className="ml-2 rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-medium uppercase tracking-wide text-amber-800">
                      Email differs from invite
                    </span>
                  )}
                </p>
                <p className="text-xs text-muted">
                  {i.place} · {i.rent}/mo · deposit {i.deposit}
                  {i.status === "used"
                    ? ` · applied ${i.usedOn ?? ""} · agreement sent to ${i.applicantEmail}` +
                      (i.emailDiffers && i.tenantEmail ? ` (they typed ${i.tenantEmail})` : "") +
                      (i.depositEmailSent ? " · deposit email sent" : "")
                    : i.roomPick
                      ? ` · picked by ${i.applicantEmail} on ${i.sentOn}, no agreement sent`
                      : ` · invited ${i.applicantEmail} on ${i.sentOn}`}
                </p>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
