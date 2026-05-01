import type { SupabaseClient } from "@supabase/supabase-js";

const SESSION_GAP_MS = 30 * 60 * 1000; // 30 min

/**
 * Records a session entry if the student's last activity was more than
 * SESSION_GAP_MS ago, otherwise extends the current row's last_seen_at.
 * Called from the /dashboard layout on every authenticated request.
 *
 * Best-effort — we swallow errors so a session-log glitch never blocks
 * the student's dashboard.
 */
export async function recordStudentSession(
  admin: SupabaseClient,
  studentId: string,
): Promise<void> {
  try {
    const now = new Date();
    const { data: last } = await admin
      .from("sessions_log")
      .select("id, last_seen_at")
      .eq("student_id", studentId)
      .order("last_seen_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (last && now.getTime() - new Date(last.last_seen_at).getTime() < SESSION_GAP_MS) {
      await admin
        .from("sessions_log")
        .update({ last_seen_at: now.toISOString() })
        .eq("id", last.id);
      return;
    }

    await admin.from("sessions_log").insert({
      student_id: studentId,
      signed_in_at: now.toISOString(),
      last_seen_at: now.toISOString(),
    });
  } catch {
    // ignore
  }
}
