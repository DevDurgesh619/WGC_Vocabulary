import type { SupabaseClient } from "@supabase/supabase-js";

export type LessonWord = {
  word: string;
  pos: string | null;
  origin: string | null;
  meaning: string;
  display_order: number;
};

export type LessonCluster = {
  id: number;
  code: string;
  label: string;
  is_contrast: boolean;
  display_order: number;
  memory_hook: string | null;
  sample_sentence: string | null;
  words: LessonWord[];
};

export type LessonDay = {
  id: number;
  day_number: number;
  theme: string;
  kind: "lesson" | "review" | "phase_comprehensive" | "final_mastery";
  intro_text: string | null;
  instructions: string | null;
  word_count: number;
  clusters: LessonCluster[];
};

/**
 * Loads a single day with its clusters + words, ordered for display.
 * Works with either an authenticated SSR client or the admin client; RLS
 * lets any authenticated user read curriculum tables, and the public Day 1
 * preview uses the admin client because anon reads are closed by policy.
 */
export async function fetchLessonByDayNumber(
  supabase: SupabaseClient,
  dayNumber: number,
): Promise<LessonDay | null> {
  const { data: day } = await supabase
    .from("days")
    .select("id, day_number, theme, kind, intro_text, instructions, word_count")
    .eq("day_number", dayNumber)
    .maybeSingle();
  if (!day) return null;

  const { data: clusters } = await supabase
    .from("clusters")
    .select(
      "id, code, label, is_contrast, display_order, memory_hook, sample_sentence, words(word, pos, origin, meaning, display_order)",
    )
    .eq("day_id", day.id)
    .order("display_order", { ascending: true });

  const shaped = (clusters ?? []).map((c) => {
    const words = ((c.words as unknown) as LessonWord[] | null) ?? [];
    return {
      id: c.id as number,
      code: c.code as string,
      label: c.label as string,
      is_contrast: c.is_contrast as boolean,
      display_order: c.display_order as number,
      memory_hook: (c.memory_hook ?? null) as string | null,
      sample_sentence: (c.sample_sentence ?? null) as string | null,
      words: [...words].sort((a, b) => a.display_order - b.display_order),
    };
  }) as LessonCluster[];

  return {
    id: day.id as number,
    day_number: day.day_number as number,
    theme: day.theme as string,
    kind: day.kind as LessonDay["kind"],
    intro_text: (day.intro_text ?? null) as string | null,
    instructions: (day.instructions ?? null) as string | null,
    word_count: (day.word_count ?? 0) as number,
    clusters: shaped,
  };
}
