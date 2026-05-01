import type { SupabaseClient } from "@supabase/supabase-js";

export type ResolvedDay = {
  day_number: number;
  source: "override" | "fixed" | "roll_forward";
};

/**
 * Resolves today's day_number for a student per CLAUDE.md §3.4.
 *   1. day_override on the students row wins if set.
 *   2. fixed-calendar mode: days_since(start_date) + 1.
 *   3. roll-forward (default): max(day_number) of completed lesson_views + 1.
 * Capped at [1, 150].
 */
export async function resolveTodayDayNumber(
  supabase: SupabaseClient,
  studentUserId: string,
): Promise<ResolvedDay> {
  const { data: student, error } = await supabase
    .from("students")
    .select("start_date, schedule_mode, day_override")
    .eq("user_id", studentUserId)
    .single();
  if (error || !student) {
    throw new Error(`Could not load student row: ${error?.message ?? "not found"}`);
  }

  if (student.day_override != null) {
    return { day_number: clamp(student.day_override), source: "override" };
  }

  if (student.schedule_mode === "fixed") {
    const diff = daysSince(student.start_date);
    return { day_number: clamp(diff + 1), source: "fixed" };
  }

  // roll_forward
  const { data: lastCompleted } = await supabase
    .from("lesson_views")
    .select("day_id, days!inner(day_number)")
    .eq("student_id", studentUserId)
    .eq("completed", true)
    .order("days(day_number)", { ascending: false })
    .limit(1)
    .maybeSingle();

  const last =
    (lastCompleted?.days as unknown as { day_number: number } | undefined)?.day_number ?? 0;
  return { day_number: clamp(last + 1), source: "roll_forward" };
}

function clamp(n: number): number {
  if (n < 1) return 1;
  if (n > 150) return 150;
  return Math.floor(n);
}

function daysSince(isoDate: string): number {
  const start = new Date(isoDate + "T00:00:00Z").getTime();
  const now = Date.now();
  return Math.floor((now - start) / 86_400_000);
}
