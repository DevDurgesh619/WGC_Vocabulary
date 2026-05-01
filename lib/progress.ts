import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * Marks a lesson_views row as completed (insert if missing) and updates the
 * student's streak. Called on quiz submit and on the explicit "Mark complete"
 * button for non-quiz days.
 *
 * Streak rule: a "completed day" counts toward the current streak if the
 * student has any completed lesson_views row dated today. Yesterday's date
 * extends; a gap day breaks. Multiple completions in a single day don't
 * compound.
 */
export async function markLessonComplete(
  admin: SupabaseClient,
  studentId: string,
  dayId: number,
  timeSpentSeconds = 0,
): Promise<void> {
  // Insert a fresh row even if one exists; CLAUDE.md says lesson_views is an
  // append log of viewings (id is the PK). The "completed" flag is what the
  // schedule resolver looks for.
  const { error: lvErr } = await admin.from("lesson_views").insert({
    student_id: studentId,
    day_id: dayId,
    completed: true,
    time_spent_seconds: timeSpentSeconds,
  });
  if (lvErr) throw new Error(`lesson_views insert failed: ${lvErr.message}`);

  await updateStreak(admin, studentId);
}

async function updateStreak(admin: SupabaseClient, studentId: string): Promise<void> {
  const today = isoDate(new Date());
  const yesterday = isoDate(new Date(Date.now() - 86_400_000));

  const { data: existing } = await admin
    .from("streaks")
    .select("current_streak, longest_streak, last_activity_date")
    .eq("student_id", studentId)
    .maybeSingle();

  let current = 1;
  let longest = 1;
  if (existing) {
    if (existing.last_activity_date === today) {
      // Already counted for today.
      current = existing.current_streak;
      longest = existing.longest_streak;
    } else if (existing.last_activity_date === yesterday) {
      current = existing.current_streak + 1;
      longest = Math.max(existing.longest_streak, current);
    } else {
      current = 1;
      longest = Math.max(existing.longest_streak, 1);
    }
  }

  const { error } = await admin.from("streaks").upsert(
    {
      student_id: studentId,
      current_streak: current,
      longest_streak: longest,
      last_activity_date: today,
    },
    { onConflict: "student_id" },
  );
  if (error) throw new Error(`streaks upsert failed: ${error.message}`);
}

function isoDate(d: Date): string {
  return d.toISOString().slice(0, 10);
}
