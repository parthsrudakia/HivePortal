import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * The latest deposit date on any uploaded bank statement. Payments only reach
 * the ledger from a statement, so a tenant who paid after this date still shows
 * a balance. null when no bank statement has been uploaded.
 */
export async function bankCoversTill(
  supabase: SupabaseClient,
): Promise<{ till: string | null; error?: string }> {
  const { data, error } = await supabase
    .from("reconciliation_statements")
    .select("max_deposit_date")
    .eq("source", "bank")
    .not("max_deposit_date", "is", null)
    .order("max_deposit_date", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) return { till: null, error: error.message };
  return { till: (data?.max_deposit_date as string | undefined) ?? null };
}
