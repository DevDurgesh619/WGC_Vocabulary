"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";

type AddStudentResult =
  | { ok: true; email: string; password: string }
  | { ok: false; error: string };

export async function addStudent(formData: FormData): Promise<AddStudentResult> {
  const fullName = String(formData.get("full_name") ?? "").trim();
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  const password = String(formData.get("password") ?? "");
  const startDate = String(formData.get("start_date") ?? "").trim();
  const scheduleMode = String(formData.get("schedule_mode") ?? "roll_forward");
  const gradeRaw = String(formData.get("grade") ?? "").trim();
  const mobileRaw = String(formData.get("mobile") ?? "").trim();

  if (!fullName || !email || !password || !startDate) {
    return { ok: false, error: "Name, email, password, and start date are required." };
  }
  if (password.length < 8) {
    return { ok: false, error: "Password must be at least 8 characters." };
  }
  if (scheduleMode !== "roll_forward" && scheduleMode !== "fixed") {
    return { ok: false, error: "Invalid schedule mode." };
  }
  const grade =
    gradeRaw && ["8", "9", "10", "11", "12"].includes(gradeRaw) ? gradeRaw : null;
  const mobile = mobileRaw ? mobileRaw.replace(/[^0-9]/g, "") : null;
  if (mobile && (mobile.length < 10 || mobile.length > 15)) {
    return { ok: false, error: "Mobile number must be 10–15 digits if provided." };
  }

  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "Not signed in." };

  const { data: caller } = await supabase
    .from("profiles")
    .select("role")
    .eq("id", user.id)
    .single();
  if (caller?.role !== "counsellor") {
    return { ok: false, error: "Only counsellors can add students." };
  }

  const admin = createAdminClient();

  // Create the auth user with a password and confirmed email — no invite mail sent.
  const { data: created, error: createErr } = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: { role: "student", full_name: fullName },
  });
  if (createErr) {
    return { ok: false, error: `Create user failed: ${createErr.message}` };
  }
  const newUserId = created.user?.id;
  if (!newUserId) return { ok: false, error: "createUser returned no user id." };

  // Trigger has inserted profiles row; ensure role + name are correct (defensive).
  const { error: profileErr } = await admin.from("profiles").upsert(
    { id: newUserId, email, full_name: fullName, role: "student" },
    { onConflict: "id" },
  );
  if (profileErr) {
    return { ok: false, error: `Profile setup failed: ${profileErr.message}` };
  }

  const { error: studentErr } = await admin.from("students").insert({
    user_id: newUserId,
    start_date: startDate,
    schedule_mode: scheduleMode,
    enrolled_by: user.id,
    status: "active",
    grade,
    mobile,
  });
  if (studentErr) {
    return { ok: false, error: `Student row failed: ${studentErr.message}` };
  }

  revalidatePath("/admin");
  return { ok: true, email, password };
}
