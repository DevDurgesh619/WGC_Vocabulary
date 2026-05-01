import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

export async function GET(
  _request: Request,
  { params }: { params: { id: string } },
) {
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return new NextResponse("Not signed in", { status: 401 });

  const { data: caller } = await supabase
    .from("profiles")
    .select("role")
    .eq("id", user.id)
    .single();
  if (caller?.role !== "counsellor") {
    return new NextResponse("Counsellor only", { status: 403 });
  }

  const studentId = params.id;
  const admin = createAdminClient();

  const { data: profile } = await admin
    .from("profiles")
    .select("email, full_name")
    .eq("id", studentId)
    .single();
  if (!profile) return new NextResponse("Student not found", { status: 404 });

  const { data: studentRow } = await admin
    .from("students")
    .select("grade, mobile")
    .eq("user_id", studentId)
    .maybeSingle();

  type Attempt = {
    id: number;
    total_score: number | null;
    max_score: number;
    status: string;
    submitted_at: string;
    attempt_number: number;
    quizzes: { kind: string; title: string };
  };
  const attemptsRes = await admin
    .from("quiz_attempts")
    .select(
      "id, total_score, max_score, status, submitted_at, attempt_number, " +
        "quizzes!inner(kind, title)",
    )
    .eq("student_id", studentId)
    .order("submitted_at", { ascending: true });
  const attempts = (attemptsRes.data ?? []) as unknown as Attempt[];

  type AnswerRow = {
    attempt_id: number;
    auto_score: number | null;
    final_score: number | null;
    graded_by: string;
    quiz_questions: { section: string | null; marks: number };
  };
  let answers: AnswerRow[] = [];
  const attemptIds = attempts.map((a) => a.id);
  if (attemptIds.length > 0) {
    const res = await admin
      .from("quiz_answers")
      .select(
        "attempt_id, auto_score, final_score, graded_by, " +
          "quiz_questions!inner(section, marks)",
      )
      .in("attempt_id", attemptIds);
    answers = (res.data ?? []) as unknown as AnswerRow[];
  }

  type Sec = { score: number; max: number };
  const sectionByAttempt = new Map<number, Map<string, Sec>>();
  for (const a of answers) {
    const aid = a.attempt_id;
    const sec = a.quiz_questions.section ?? "—";
    if (!sectionByAttempt.has(aid))
      sectionByAttempt.set(aid, new Map<string, Sec>());
    const m = sectionByAttempt.get(aid)!;
    if (!m.has(sec)) m.set(sec, { score: 0, max: 0 });
    const cur = m.get(sec)!;
    cur.max += a.quiz_questions.marks;
    if (a.graded_by !== "pending") {
      cur.score += Number(a.final_score ?? a.auto_score) || 0;
    }
  }

  const grade = (studentRow?.grade as string | null) ?? "";
  const mobile = (studentRow?.mobile as string | null) ?? "";

  const rows: string[][] = [
    [
      "student_name",
      "student_email",
      "grade",
      "mobile",
      "submitted_at",
      "quiz_title",
      "kind",
      "attempt_number",
      "total_score",
      "max_score",
      "percent",
      "status",
      "section_breakdown",
    ],
  ];
  const studentName = (profile.full_name as string | null) || (profile.email as string);
  const studentEmail = profile.email as string;
  for (const a of attempts) {
    const total = a.total_score ?? 0;
    const max = a.max_score;
    const pct = max > 0 ? Math.round((total / max) * 100) : 0;
    const secs = sectionByAttempt.get(a.id);
    const breakdown = secs
      ? [...secs.entries()]
          .sort(([x], [y]) => (x < y ? -1 : 1))
          .map(([s, v]) => `${s}:${v.score.toFixed(1)}/${v.max}`)
          .join(" ")
      : "";
    rows.push([
      studentName,
      studentEmail,
      grade,
      mobile,
      a.submitted_at ?? "",
      a.quizzes.title,
      a.quizzes.kind,
      String(a.attempt_number ?? 1),
      String(total),
      String(max),
      `${pct}%`,
      a.status ?? "",
      breakdown,
    ]);
  }

  const csv = rows
    .map((r) => r.map((cell) => csvCell(cell)).join(","))
    .join("\r\n");

  const safeName = (profile.full_name || profile.email || "student")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
  const filename = `${safeName}_progress.csv`;

  return new NextResponse(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${filename}"`,
    },
  });
}

function csvCell(s: string): string {
  if (/[",\n\r]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}
