import { isMaster } from "@/lib/access";

type Who = {
  id: string;
  email: string | null;
  user_metadata?: Record<string, unknown>;
} | null;

/** The name an ad is saved under: display name, else full name, else email. */
export function posterName(user: Who): string | null {
  const meta = user?.user_metadata ?? {};
  const pick = (v: unknown) =>
    typeof v === "string" && v.trim() ? v.trim() : null;
  return pick(meta.display_name) ?? pick(meta.full_name) ?? user?.email ?? null;
}

/** Did this user post the ad? (No master override: this is about whose ad it is.) */
export function isOwnAd(
  ad: { posted_by: string | null; posted_by_user_id: string | null },
  user: Who,
): boolean {
  if (!user) return false;
  if (ad.posted_by_user_id) return ad.posted_by_user_id === user.id;
  const mine = posterName(user)?.toLowerCase();
  return !!mine && ad.posted_by?.trim().toLowerCase() === mine;
}

/**
 * An ad can be removed only by the person who posted it; the master account
 * can remove any. Ads saved before the poster's id was recorded fall back to
 * the name snapshot.
 */
export function canDeleteAd(
  ad: { posted_by: string | null; posted_by_user_id: string | null },
  user: Who,
): boolean {
  if (!user) return false;
  return isMaster(user.email) || isOwnAd(ad, user);
}
