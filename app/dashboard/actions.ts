"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { markLessonComplete } from "@/lib/progress";

type ActionResult = { ok: true } | { ok: false; error: string };

/**
 * Marks today's lesson complete for non-quiz days (Day 1, review days).
 * Verifies the caller is a student and that the day_id targets the lesson
 * the resolver currently considers "today" — no skipping ahead.
 */
export async function markCompleteAction(formData: FormData): Promise<ActionResult> {
  const dayId = Number(formData.get("day_id"));
  if (!Number.isFinite(dayId) || dayId <= 0) {
    return { ok: false, error: "Invalid day." };
  }

  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "Not signed in." };

  const { data: profile } = await supabase
    .from("profiles")
    .select("role")
    .eq("id", user.id)
    .single();
  if (profile?.role !== "student") {
    return { ok: false, error: "Only students can mark lessons complete." };
  }

  const { data: studentRow } = await supabase
    .from("students")
    .select("status")
    .eq("user_id", user.id)
    .single();
  if (studentRow?.status === "paused") {
    return { ok: false, error: "Your account is paused. Contact your counsellor." };
  }
  if (studentRow?.status === "completed") {
    return { ok: false, error: "You've completed the program." };
  }

  const admin = createAdminClient();
  try {
    await markLessonComplete(admin, user.id, dayId);
  } catch (err) {
    return { ok: false, error: (err as Error).message };
  }

  revalidatePath("/dashboard");
  return { ok: true };
}
