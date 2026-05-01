import Link from "next/link";
import { createAdminClient } from "@/lib/supabase/admin";
import { SiteHeader } from "@/components/site-header";
import { GradingItem, type QueueRow } from "./grading-item";

export const dynamic = "force-dynamic";

export default async function GradingPage() {
  const admin = createAdminClient();

  // LLM-graded answers awaiting counsellor confirmation.
  type Row = {
    id: number;
    response: { text?: unknown } | null;
    auto_score: number | null;
    auto_feedback: string | null;
    quiz_questions: { prompt: string; question_kind: string; marks: number };
    quiz_attempts: {
      student_id: string;
      quizzes: { title: string };
    };
  };
  const queryResult = await admin
    .from("quiz_answers")
    .select(
      "id, response, auto_score, auto_feedback, graded_at, " +
        "quiz_questions!inner(prompt, question_kind, marks), " +
        "quiz_attempts!inner(student_id, quizzes!inner(title))",
    )
    .eq("graded_by", "llm")
    .order("graded_at", { ascending: true })
    .limit(50);
  const rows = (queryResult.data ?? []) as unknown as Row[];

  const studentIds = [...new Set(rows.map((r) => r.quiz_attempts.student_id))];
  const profilesById = new Map<string, { full_name: string | null; email: string }>();
  if (studentIds.length > 0) {
    const { data: profiles } = await admin
      .from("profiles")
      .select("id, email, full_name")
      .in("id", studentIds);
    for (const p of profiles ?? []) {
      profilesById.set(p.id as string, {
        full_name: (p.full_name as string | null) ?? null,
        email: p.email as string,
      });
    }
  }

  const queue: QueueRow[] = rows.map((r) => {
    const prof = profilesById.get(r.quiz_attempts.student_id);
    return {
      id: r.id,
      kind: r.quiz_questions.question_kind,
      prompt: r.quiz_questions.prompt,
      marks: r.quiz_questions.marks,
      response_text: String(r.response?.text ?? ""),
      auto_score: r.auto_score ?? 0,
      auto_feedback: r.auto_feedback ?? "",
      student_name: prof?.full_name || prof?.email || "Unknown student",
      quiz_title: r.quiz_attempts.quizzes.title,
    };
  });

  const { count: pendingCount } = await admin
    .from("quiz_answers")
    .select("*", { count: "exact", head: true })
    .eq("graded_by", "pending");

  return (
    <main className="min-h-screen bg-surface-soft">
      <SiteHeader homeHref="/admin" />
      <div className="container max-w-3xl py-8">
        <Link href="/admin" className="text-sm font-medium text-brand">
          ← Back to admin
        </Link>
        <h1 className="mt-4 font-display text-2xl italic text-slate-900">
          Grading queue
        </h1>
        <p className="mt-1 text-sm text-slate-500">
          {queue.length} answer{queue.length === 1 ? "" : "s"} awaiting your
          confirmation. {pendingCount ?? 0} more still pending the LLM grader.
        </p>

        {queue.length === 0 ? (
          <p className="mt-8 rounded-lg border border-dashed border-slate-300 bg-white p-6 text-sm text-slate-500">
            Nothing to grade.{" "}
            {pendingCount && pendingCount > 0
              ? "Run the LLM grader from the admin page first."
              : "When students submit weekly tests or phase comprehensives with sentence-production answers, they'll appear here."}
          </p>
        ) : (
          <ul className="mt-6 space-y-4">
            {queue.map((row) => (
              <GradingItem key={row.id} row={row} />
            ))}
          </ul>
        )}
      </div>
    </main>
  );
}
