"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";

type Result = { ok: true } | { ok: false; error: string };

const VALID_GRADES = ["8", "9", "10", "11", "12"] as const;

export async function completeOnboardingAction(
  formData: FormData,
): Promise<Result> {
  const fullName = String(formData.get("full_name") ?? "").trim();
  const grade = String(formData.get("grade") ?? "").trim();
  const mobileRaw = String(formData.get("mobile") ?? "").trim();

  if (!fullName) return { ok: false, error: "Please enter your full name." };
  if (!VALID_GRADES.includes(grade as (typeof VALID_GRADES)[number])) {
    return { ok: false, error: "Please pick a grade between 8 and 12." };
  }
  // Strip everything but digits; require at least 10.
  const mobile = mobileRaw.replace(/[^0-9]/g, "");
  if (mobile.length < 10) {
    return { ok: false, error: "Please enter at least 10 digits for mobile." };
  }
  if (mobile.length > 15) {
    return { ok: false, error: "Mobile number is too long." };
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
    return {
      ok: false,
      error: "Only student accounts complete this form.",
    };
  }

  const admin = createAdminClient();

  // Update full_name on profiles (trigger inserted it from Google metadata,
  // but the student may have edited it).
  const { error: profileErr } = await admin
    .from("profiles")
    .update({ full_name: fullName })
    .eq("id", user.id);
  if (profileErr) {
    return { ok: false, error: `Profile save failed: ${profileErr.message}` };
  }

  // Upsert students. If the counsellor pre-created a row, this fills in the
  // missing grade/mobile and preserves their start_date / schedule_mode.
  const { data: existing } = await admin
    .from("students")
    .select("user_id, start_date, schedule_mode, status")
    .eq("user_id", user.id)
    .maybeSingle();

  if (existing) {
    const { error } = await admin
      .from("students")
      .update({ grade, mobile })
      .eq("user_id", user.id);
    if (error) {
      return { ok: false, error: `Student save failed: ${error.message}` };
    }
  } else {
    const { error } = await admin.from("students").insert({
      user_id: user.id,
      grade,
      mobile,
      start_date: new Date().toISOString().slice(0, 10),
      schedule_mode: "roll_forward",
      status: "active",
    });
    if (error) {
      return { ok: false, error: `Student row failed: ${error.message}` };
    }
  }

  revalidatePath("/dashboard");
  revalidatePath("/admin");
  redirect("/dashboard");
}
