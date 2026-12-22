/**
 * Opens ad links whose hour is up and flags the ones that don't land on a
 * live SpareRoom ad (see src/lib/ad-check.ts). Pinged every 10 minutes by
 * Supabase pg_cron, only when a check is due.
 */

import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { revalidatePath } from "next/cache";
import type { Database } from "@/lib/supabase/types";
import { runAdChecks } from "@/lib/ad-check";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET(req: NextRequest) {
  const expected = process.env.CRON_SECRET;
  if (!expected) {
    return NextResponse.json(
      { error: "CRON_SECRET is not configured" },
      { status: 503 },
    );
  }
  const auth = req.headers.get("authorization") ?? "";
  if (auth !== `Bearer ${expected}`) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  const sb = createClient<Database>(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
  );
  // Small batches: each link is a page load, and the job comes back in 10
  // minutes for the rest.
  const run = await runAdChecks(sb, 12);
  if (run.checked > 0) revalidatePath("/inventory");
  return NextResponse.json({
    checked: run.checked,
    ok: run.ok,
    bad: run.bad,
    retry: run.retry,
  });
}
