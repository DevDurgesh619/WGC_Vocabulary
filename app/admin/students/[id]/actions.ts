"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";

type Result = { ok: true } | { ok: false; error: string };

type AuthResult =
  | { user: { id: string } }
  | { error: string };

async function requireCounsellor(): Promise<AuthResult> {
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: "Not signed in." };
  const { data: profile } = await supabase
    .from("profiles")
    .select("role")
    .eq("id", user.id)
    .single();
  if (profile?.role !== "counsellor") return { error: "Counsellor only." };
  return { user };
}

export async function updateScheduleAction(formData: FormData): Promise<Result> {
  const auth = await requireCounsellor();
  if ("error" in auth) return { ok: false, error: auth.error };

  const studentId = String(formData.get("student_id") ?? "");
  const mode = String(formData.get("schedule_mode") ?? "");
  if (!studentId) return { ok: false, error: "Missing student id." };
  if (mode !== "roll_forward" && mode !== "fixed") {
    return { ok: false, error: "Invalid schedule mode." };
  }

  const admin = createAdminClient();
  const { error } = await admin
    .from("students")
    .update({ schedule_mode: mode })
    .eq("user_id", studentId);
  if (error) return { ok: false, error: error.message };
  revalidatePath(`/admin/students/${studentId}`);
  revalidatePath("/admin");
  return { ok: true };
}

export async function setDayOverrideAction(formData: FormData): Promise<Result> {
  const auth = await requireCounsellor();
  if ("error" in auth) return { ok: false, error: auth.error };

  const studentId = String(formData.get("student_id") ?? "");
  const raw = String(formData.get("day_override") ?? "");
  if (!studentId) return { ok: false, error: "Missing student id." };

  let value: number | null = null;
  if (raw.trim() !== "") {
    value = Number(raw);
    if (!Number.isFinite(value) || value < 1 || value > 150) {
      return { ok: false, error: "Day must be between 1 and 150." };
    }
  }

  const admin = createAdminClient();
  const { error } = await admin
    .from("students")
    .update({ day_override: value })
    .eq("user_id", studentId);
  if (error) return { ok: false, error: error.message };
  revalidatePath(`/admin/students/${studentId}`);
  revalidatePath("/admin");
  return { ok: true };
}

export async function updateStudentStatusAction(
  formData: FormData,
): Promise<Result> {
  const auth = await requireCounsellor();
  if ("error" in auth) return { ok: false, error: auth.error };

  const studentId = String(formData.get("student_id") ?? "");
  const status = String(formData.get("status") ?? "");
  if (!studentId) return { ok: false, error: "Missing student id." };
  if (!["active", "paused", "completed"].includes(status)) {
    return { ok: false, error: "Invalid status." };
  }

  const admin = createAdminClient();
  const { error } = await admin
    .from("students")
    .update({ status })
    .eq("user_id", studentId);
  if (error) return { ok: false, error: error.message };
  revalidatePath(`/admin/students/${studentId}`);
  revalidatePath("/admin");
  return { ok: true };
}

type ResetResult =
  | { ok: true; password: string }
  | { ok: false; error: string };

export async function resetPasswordAction(
  formData: FormData,
): Promise<ResetResult> {
  const auth = await requireCounsellor();
  if ("error" in auth) return { ok: false, error: auth.error };

  const studentId = String(formData.get("student_id") ?? "");
  const password = String(formData.get("password") ?? "");
  if (!studentId) return { ok: false, error: "Missing student id." };
  if (password.length < 8) {
    return { ok: false, error: "Password must be at least 8 characters." };
  }

  const admin = createAdminClient();
  const { error } = await admin.auth.admin.updateUserById(studentId, {
    password,
  });
  if (error) return { ok: false, error: error.message };
  return { ok: true, password };
}

export async function resolveRiskFlagAction(formData: FormData): Promise<Result> {
  const auth = await requireCounsellor();
  if ("error" in auth) return { ok: false, error: auth.error };

  const flagId = Number(formData.get("flag_id"));
  if (!Number.isFinite(flagId)) return { ok: false, error: "Bad flag id." };

  const admin = createAdminClient();
  const { error } = await admin
    .from("risk_flags")
    .update({ resolved_at: new Date().toISOString() })
    .eq("id", flagId);
  if (error) return { ok: false, error: error.message };
  revalidatePath(`/admin/students`);
  revalidatePath("/admin");
  return { ok: true };
}

/**
 * Counsellor reset: deletes ALL attempts (and their answers, via FK cascade)
 * for a single (student, quiz) pair. The student can retake from scratch.
 * Word-mastery rows are intentionally not reverted — that's accumulated
 * practice signal across the program, not per-quiz.
 */
export async function resetQuizForStudentAction(
  formData: FormData,
): Promise<Result> {
  const auth = await requireCounsellor();
  if ("error" in auth) return { ok: false, error: auth.error };

  const studentId = String(formData.get("student_id") ?? "");
  const quizId = Number(formData.get("quiz_id"));
  if (!studentId || !Number.isFinite(quizId)) {
    return { ok: false, error: "Missing student or quiz id." };
  }

  const admin = createAdminClient();
  const { error } = await admin
    .from("quiz_attempts")
    .delete()
    .eq("student_id", studentId)
    .eq("quiz_id", quizId);
  if (error) return { ok: false, error: error.message };

  revalidatePath(`/admin/students/${studentId}`);
  revalidatePath(`/admin`);
  return { ok: true };
}
