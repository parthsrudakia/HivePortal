import type { SupabaseClient } from "@supabase/supabase-js";
import { bankCoversTill } from "@/lib/bank-coverage";
import { bankIsCurrent, reminderRunOn, uploadFirstText } from "@/lib/rent-reminder-schedule";
import { notifyOperators } from "@/lib/telegram";

/**
 * On a rent-reminder morning, asks the operators for a new bank statement while
 * there is still time before the 11 AM run, which waits without one.
 */
export async function warnIfBankBehind(
  supabase: SupabaseClient,
  today: string,
): Promise<{ warned: boolean; coversTill?: string | null; error?: string }> {
  const run = reminderRunOn(today);
  if (!run || run.retry) return { warned: false };
  const { till, error } = await bankCoversTill(supabase);
  if (error) return { warned: false, error };
  if (bankIsCurrent(till, today)) return { warned: false };
  return { warned: await notifyOperators(uploadFirstText(today, till)), coversTill: till };
}
