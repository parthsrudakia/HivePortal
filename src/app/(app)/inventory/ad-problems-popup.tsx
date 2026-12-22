"use client";

import { useState, useSyncExternalStore } from "react";
import Link from "next/link";

const noSubscribe = () => () => {};

export type AdProblem = {
  id: string;
  roomId: string;
  room: string;
  url: string;
  problem: string;
};

/**
 * Tells the signed-in user which of their own ads failed the link check
 * (src/lib/ad-check.ts). It opens on Inventory every visit until the ads are
 * fixed; "I'll fix it" closes it for this browser session only, and a newly
 * flagged ad opens it again.
 */
export function AdProblemsPopup({ problems }: { problems: AdProblem[] }) {
  const key = `ad-problems:${problems
    .map((p) => p.id)
    .sort()
    .join(",")}`;
  // Dismissed-for-this-session is read from sessionStorage; on the server
  // (and in private mode) it counts as not dismissed only once mounted.
  const seen = useSyncExternalStore(
    noSubscribe,
    () => {
      try {
        return window.sessionStorage.getItem(key) === "1";
      } catch {
        return false;
      }
    },
    () => true,
  );
  const [closedKey, setClosedKey] = useState<string | null>(null);

  if (seen || closedKey === key || problems.length === 0) return null;
  const close = () => {
    try {
      window.sessionStorage.setItem(key, "1");
    } catch {
      // Private mode: it simply shows again on the next visit.
    }
    setClosedKey(key);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-ink/50 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="ad-problems-title"
    >
      <div className="max-h-[85vh] w-full max-w-lg overflow-y-auto rounded-xl bg-white p-6 shadow-xl">
        <div className="flex items-start gap-3">
          <span
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-red-600 text-base font-bold text-white"
            aria-hidden
          >
            !
          </span>
          <div>
            <h2
              id="ad-problems-title"
              className="text-lg font-semibold text-ink"
            >
              {problems.length === 1
                ? "One of your ad links needs fixing"
                : `${problems.length} of your ad links need fixing`}
            </h2>
            <p className="mt-1 text-sm text-muted">
              Each ad link is opened an hour after it is saved and has to land
              on a live SpareRoom ad. Remove the link below and add the correct
              one.
            </p>
          </div>
        </div>

        <ul className="mt-4 space-y-3">
          {problems.map((p) => (
            <li key={p.id} className="rounded-lg bg-red-50 p-3 text-sm">
              <Link
                href={`/inventory/${p.roomId}`}
                className="font-medium text-ink underline decoration-stone hover:decoration-ink"
              >
                {p.room}
              </Link>
              <p className="mt-0.5 text-red-800">{p.problem}</p>
              <a
                href={p.url}
                target="_blank"
                rel="noopener noreferrer"
                className="mt-1 block truncate text-xs text-purple-700 underline"
              >
                {p.url}
              </a>
            </li>
          ))}
        </ul>

        <div className="mt-5 flex justify-end">
          <button
            type="button"
            onClick={close}
            className="rounded-full bg-accent px-5 py-2 text-sm font-medium text-ink hover:bg-accent-dark"
          >
            I&apos;ll fix it
          </button>
        </div>
      </div>
    </div>
  );
}
