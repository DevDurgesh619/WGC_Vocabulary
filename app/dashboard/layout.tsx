import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { recordStudentSession } from "@/lib/sessions";

export default async function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return <>{children}</>;

  // Gate: a student must have completed onboarding before reaching the
  // dashboard. The middleware has already confirmed they're a student
  // (counsellors get redirected away from /dashboard/*).
  const { data: student } = await supabase
    .from("students")
    .select("grade, mobile")
    .eq("user_id", user.id)
    .maybeSingle();
  if (!student || !student.grade || !student.mobile) {
    redirect("/onboarding");
  }

  // Best-effort session log; admin client because writes to sessions_log
  // aren't granted to authenticated users.
  const admin = createAdminClient();
  await recordStudentSession(admin, user.id);

  return <>{children}</>;
}
