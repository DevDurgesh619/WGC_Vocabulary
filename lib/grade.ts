// Auto-graders for non-LLM question kinds. Each returns a per-question score
// (0..marks), a "selected" response payload to store, and whether the question
// should be queued for LLM grading.

export type GradeOutcome = {
  auto_score: number; // 0..marks; null-equivalent if pending
  pending: boolean;
  response: Record<string, unknown>;
};

export function gradeMcq(
  selected: string,
  answerKey: unknown,
  marks: number,
): GradeOutcome {
  const correctKey = normalizeKey(answerKey);
  const ok = !!selected && selected.toLowerCase() === correctKey;
  return {
    auto_score: ok ? marks : 0,
    pending: false,
    response: { selected: selected.toLowerCase() },
  };
}

export function gradeReadingCompMcq(
  selected: string,
  answerKey: unknown,
  marks: number,
): GradeOutcome {
  const raw = String(answerKey ?? "").trim();
  if (/^[a-d]$/i.test(raw)) {
    return gradeMcq(selected, raw, marks);
  }
  // Bad / non-letter answer key (parsing artifact) → queue for LLM.
  return {
    auto_score: 0,
    pending: true,
    response: { selected: selected.toLowerCase() },
  };
}

export function gradeFillBlank(
  text: string,
  answerKey: unknown,
  marks: number,
): GradeOutcome {
  const expected = String(answerKey ?? "").trim().toLowerCase();
  const got = text.trim().toLowerCase();
  return {
    auto_score: got && got === expected ? marks : 0,
    pending: false,
    response: { text },
  };
}

/**
 * Match grader: per-pair partial credit.
 * `submitted` is a positional array of "right" choices.
 * `answerKey` is the same length array of correct rights.
 */
export function gradeMatch(
  submitted: string[],
  answerKey: unknown,
  marks: number,
): GradeOutcome {
  const correct = Array.isArray(answerKey) ? (answerKey as string[]) : [];
  if (correct.length === 0) {
    return { auto_score: 0, pending: false, response: { selected: submitted } };
  }
  const perPair = marks / correct.length;
  let earned = 0;
  for (let i = 0; i < correct.length; i++) {
    const a = (submitted[i] ?? "").trim().toLowerCase();
    const b = String(correct[i] ?? "").trim().toLowerCase();
    if (a && a === b) earned += perPair;
  }
  return {
    auto_score: round2(earned),
    pending: false,
    response: { selected: submitted },
  };
}

export function queueForLlm(text: string): GradeOutcome {
  return { auto_score: 0, pending: true, response: { text } };
}

function normalizeKey(answerKey: unknown): string {
  if (typeof answerKey === "string") return answerKey.toLowerCase().trim();
  if (answerKey && typeof answerKey === "object" && "key" in answerKey) {
    return String((answerKey as { key: unknown }).key).toLowerCase().trim();
  }
  return "";
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}
