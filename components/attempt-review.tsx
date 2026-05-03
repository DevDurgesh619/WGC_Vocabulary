/**
 * Per-question review of a submitted attempt. Used by both the student route
 * (`/dashboard/attempts/[id]`) and the counsellor route
 * (`/admin/students/[id]/attempts/[attemptId]`).
 *
 * The attempt is already submitted, so showing the answer key here is intentional:
 * it's how the student / counsellor see what was right vs. wrong.
 */

export type ReviewQuestion = {
  id: number;
  section: string;
  display_order: number;
  question_kind:
    | "mcq"
    | "fill_blank"
    | "match"
    | "sentence_production"
    | "reading_comp_mcq"
    | "word_pair";
  prompt: string;
  marks: number;
  payload: Record<string, unknown>;
  answer_key: unknown;
  passage_text: string | null;
};

export type ReviewAnswer = {
  question_id: number;
  response: Record<string, unknown> | null;
  auto_score: number | null;
  final_score: number | null;
  auto_feedback: string | null;
  graded_by: "auto" | "llm" | "counsellor" | "pending";
};

export type ReviewAttempt = {
  id: number;
  attempt_number: number;
  submitted_at: string | null;
  total_score: number | null;
  max_score: number;
  status: "in_progress" | "submitted" | "partially_graded" | "graded";
  tab_switches: number;
  quiz: {
    title: string;
    kind: "daily" | "weekly" | "phase" | "final";
    total_marks: number;
  };
};

export function AttemptReview({
  attempt,
  questions,
  answers,
}: {
  attempt: ReviewAttempt;
  questions: ReviewQuestion[];
  answers: ReviewAnswer[];
}) {
  const answerByQ = new Map(answers.map((a) => [a.question_id, a]));

  // Group by section, keep section order = first appearance.
  const sections: { name: string; qs: ReviewQuestion[] }[] = [];
  for (const q of questions) {
    let s = sections.find((x) => x.name === q.section);
    if (!s) {
      s = { name: q.section || "—", qs: [] };
      sections.push(s);
    }
    s.qs.push(q);
  }
  for (const s of sections) {
    s.qs.sort((a, b) => a.display_order - b.display_order);
  }

  return (
    <div className="space-y-8">
      <header className="rounded-lg border border-slate-200 bg-white p-5 shadow-sm">
        <p className="text-xs uppercase tracking-widest text-brand">
          {attempt.quiz.kind} · attempt #{attempt.attempt_number}
        </p>
        <h2 className="mt-1 font-display text-xl italic text-slate-900">
          {attempt.quiz.title}
        </h2>
        <div className="mt-3 flex flex-wrap items-center gap-x-6 gap-y-2 text-sm text-slate-600">
          <span>
            Score:{" "}
            <span className="font-semibold text-slate-900">
              {attempt.total_score ?? "—"} / {attempt.max_score}
            </span>
          </span>
          <span>Status: {attempt.status.replace("_", " ")}</span>
          {attempt.submitted_at && (
            <span>Submitted: {new Date(attempt.submitted_at).toLocaleString()}</span>
          )}
        </div>
      </header>

      {sections.map((s) => {
        const passage = s.qs.find((q) => q.passage_text)?.passage_text ?? null;
        return (
          <section key={s.name}>
            <h3 className="text-sm font-semibold uppercase tracking-wider text-brand">
              Section {s.name} · {s.qs.length} question
              {s.qs.length === 1 ? "" : "s"}
            </h3>

            {passage && (
              <div className="mt-3 rounded-md border border-slate-200 bg-slate-50 p-4 text-sm leading-relaxed text-slate-700">
                <p className="whitespace-pre-wrap">{passage}</p>
              </div>
            )}

            <ol className="mt-4 space-y-4">
              {s.qs.map((q, i) => (
                <QuestionCard
                  key={q.id}
                  index={i + 1}
                  q={q}
                  a={answerByQ.get(q.id)}
                />
              ))}
            </ol>
          </section>
        );
      })}
    </div>
  );
}

function QuestionCard({
  index,
  q,
  a,
}: {
  index: number;
  q: ReviewQuestion;
  a: ReviewAnswer | undefined;
}) {
  const awarded =
    a?.final_score != null ? a.final_score : a?.auto_score ?? null;
  const pending = !a || a.graded_by === "pending";

  return (
    <li className="rounded-md border border-slate-200 bg-white p-4 shadow-sm">
      <div className="flex items-baseline justify-between gap-3">
        <p className="text-sm font-medium text-slate-900">
          {index}. {q.prompt}
        </p>
        <span
          className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-medium ${
            pending
              ? "bg-amber-100 text-amber-800"
              : awarded != null && awarded >= q.marks
                ? "bg-green-100 text-green-800"
                : awarded != null && awarded > 0
                  ? "bg-amber-100 text-amber-800"
                  : "bg-red-100 text-red-800"
          }`}
        >
          {pending ? "Pending" : `${awarded ?? 0} / ${q.marks}`}
        </span>
      </div>

      <div className="mt-3 text-sm">
        {q.question_kind === "mcq" || q.question_kind === "reading_comp_mcq" ? (
          <McqReview q={q} a={a} />
        ) : q.question_kind === "fill_blank" ? (
          <FillBlankReview q={q} a={a} />
        ) : q.question_kind === "match" ? (
          <MatchReview q={q} a={a} />
        ) : q.question_kind === "sentence_production" ||
          q.question_kind === "word_pair" ? (
          <EssayReview a={a} />
        ) : null}
      </div>
    </li>
  );
}

function normalizeKey(answerKey: unknown): string {
  if (typeof answerKey === "string") return answerKey.toLowerCase().trim();
  if (answerKey && typeof answerKey === "object" && "key" in answerKey) {
    return String((answerKey as { key: unknown }).key).toLowerCase().trim();
  }
  return "";
}

function McqReview({
  q,
  a,
}: {
  q: ReviewQuestion;
  a: ReviewAnswer | undefined;
}) {
  const options =
    (q.payload?.options as { key: string; text: string }[] | undefined) ?? [];
  const correctKey = normalizeKey(q.answer_key);
  const studentKey = String(
    (a?.response as { selected?: string } | null)?.selected ?? "",
  ).toLowerCase();

  const hasValidKey = !!correctKey && /^[a-z]$/.test(correctKey);

  return (
    <div className="space-y-1.5">
      {options.map((o) => {
        const isCorrect = hasValidKey && o.key.toLowerCase() === correctKey;
        const isPicked = o.key.toLowerCase() === studentKey;
        return (
          <div
            key={o.key}
            className={`flex items-start gap-2 rounded border px-3 py-2 ${
              isPicked && isCorrect
                ? "border-green-400 bg-green-50"
                : isPicked
                  ? "border-red-400 bg-red-50"
                  : isCorrect
                    ? "border-green-300 bg-green-50/50"
                    : "border-slate-200 bg-white"
            }`}
          >
            <span className="mt-0.5 font-mono text-xs text-slate-500">
              {o.key.toUpperCase()}.
            </span>
            <span className="flex-1 text-slate-800">{o.text}</span>
            {isPicked && (
              <span className="shrink-0 text-xs font-medium text-slate-600">
                your pick
              </span>
            )}
            {isCorrect && (
              <span className="shrink-0 text-xs font-medium text-green-700">
                ✓ correct
              </span>
            )}
          </div>
        );
      })}
      {!hasValidKey && (
        <p className="mt-2 text-xs text-amber-700">
          The correct answer for this question was graded by your counsellor.
        </p>
      )}
      {!studentKey && (
        <p className="mt-1 text-xs text-slate-500">No answer submitted.</p>
      )}
    </div>
  );
}

function FillBlankReview({
  q,
  a,
}: {
  q: ReviewQuestion;
  a: ReviewAnswer | undefined;
}) {
  const correct = String(q.answer_key ?? "");
  const got = String((a?.response as { text?: string } | null)?.text ?? "");
  const ok = got.trim().toLowerCase() === correct.trim().toLowerCase();
  return (
    <div className="grid gap-2 sm:grid-cols-2">
      <div
        className={`rounded border px-3 py-2 ${
          ok ? "border-green-300 bg-green-50" : "border-red-300 bg-red-50"
        }`}
      >
        <p className="text-xs uppercase tracking-wider text-slate-500">
          Your answer
        </p>
        <p className="mt-1 font-mono text-slate-900">{got || "—"}</p>
      </div>
      <div className="rounded border border-slate-200 bg-slate-50 px-3 py-2">
        <p className="text-xs uppercase tracking-wider text-slate-500">
          Correct
        </p>
        <p className="mt-1 font-mono text-slate-900">{correct || "—"}</p>
      </div>
    </div>
  );
}

function MatchReview({
  q,
  a,
}: {
  q: ReviewQuestion;
  a: ReviewAnswer | undefined;
}) {
  const pairs =
    (q.payload?.pairs as { left: string; right: string }[] | undefined) ?? [];
  const correct = Array.isArray(q.answer_key) ? (q.answer_key as string[]) : [];
  const submitted =
    ((a?.response as { selected?: string[] } | null)?.selected as string[]) ??
    [];
  return (
    <table className="mt-1 w-full text-sm">
      <thead>
        <tr className="text-left text-xs uppercase tracking-wider text-slate-500">
          <th className="py-1.5">Item</th>
          <th className="py-1.5">Your match</th>
          <th className="py-1.5">Correct</th>
        </tr>
      </thead>
      <tbody>
        {pairs.map((p, i) => {
          const yours = submitted[i] ?? "";
          const right = correct[i] ?? "";
          const ok =
            yours.trim().toLowerCase() === right.trim().toLowerCase() &&
            !!yours;
          return (
            <tr key={i} className="border-t border-slate-100">
              <td className="py-1.5 font-medium text-slate-800">{p.left}</td>
              <td
                className={`py-1.5 ${
                  ok ? "text-green-700" : "text-red-700"
                }`}
              >
                {yours || "—"}
              </td>
              <td className="py-1.5 text-slate-700">{right}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

function EssayReview({ a }: { a: ReviewAnswer | undefined }) {
  const text = String((a?.response as { text?: string } | null)?.text ?? "");
  const pending = !a || a.graded_by === "pending";
  return (
    <div className="space-y-2">
      <blockquote className="rounded-md border-l-4 border-slate-300 bg-slate-50 px-3 py-2 text-slate-800">
        {text || <span className="italic text-slate-500">No answer submitted.</span>}
      </blockquote>
      {pending ? (
        <p className="text-xs text-amber-700">
          Pending grading — your counsellor will review this.
        </p>
      ) : a?.auto_feedback ? (
        <div className="rounded-md border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
          <p className="font-medium uppercase tracking-wider">
            {a.graded_by === "counsellor" ? "Counsellor feedback" : "LLM feedback"}
          </p>
          <p className="mt-1 whitespace-pre-wrap">{a.auto_feedback}</p>
        </div>
      ) : null}
    </div>
  );
}
