// Zod schemas for the parsed curriculum and assessment JSON.
// Used by both the parsers (validate output before writing) and the loader
// (validate input before INSERT).

import { z } from "zod";

// ---- curriculum.json --------------------------------------------------------

export const WordSchema = z.object({
  word: z.string().min(1),
  pos: z.string().nullable(),
  origin: z.string().nullable(),
  meaning: z.string().min(1),
});

export const ClusterSchema = z.object({
  code: z.string().min(1), // "1A", "Contrast", etc.
  label: z.string().min(1),
  is_contrast: z.boolean(),
  memory_hook: z.string().nullable(),
  sample_sentence: z.string().nullable(),
  words: z.array(WordSchema),
});

export const DaySchema = z.object({
  day_number: z.number().int().min(1).max(150),
  phase_number: z.number().int().min(1).max(5),
  theme: z.string().min(1),
  kind: z.enum(["lesson", "review", "phase_comprehensive", "final_mastery"]),
  intro_text: z.string().nullable(),
  instructions: z.string().nullable(),
  word_count: z.number().int().min(0),
  clusters: z.array(ClusterSchema),
});

export const CurriculumSchema = z.object({
  generated_at: z.string(),
  source_files: z.array(z.string()),
  days: z.array(DaySchema),
});

export type Word = z.infer<typeof WordSchema>;
export type Cluster = z.infer<typeof ClusterSchema>;
export type Day = z.infer<typeof DaySchema>;
export type Curriculum = z.infer<typeof CurriculumSchema>;

// ---- assessments.json -------------------------------------------------------

const McqOption = z.object({ key: z.string(), text: z.string() });

export const QuizQuestionSchema = z.object({
  section: z.string().nullable(), // 'A','B',...; null for daily
  question_kind: z.enum([
    "mcq",
    "fill_blank",
    "match",
    "sentence_production",
    "reading_comp_mcq",
    "word_pair",
  ]),
  prompt: z.string().min(1),
  marks: z.number().int().min(1),
  payload: z.record(z.unknown()), // options for mcq, candidates for match, etc.
  answer_key: z.unknown().nullable(),
  passage_text: z.string().nullable(),
});

export const QuizSchema = z.object({
  for_day_number: z.number().int().min(1).max(150),
  kind: z.enum(["daily", "weekly", "phase", "final"]),
  title: z.string().min(1),
  total_marks: z.number().int().min(1),
  time_limit_minutes: z.number().int().min(1).nullable(),
  pass_mark: z.number().int().min(0).nullable(),
  tests_day_number: z.number().int().min(1).max(150).nullable(), // daily only
  questions: z.array(QuizQuestionSchema),
});

export const AssessmentsSchema = z.object({
  generated_at: z.string(),
  source_files: z.array(z.string()),
  quizzes: z.array(QuizSchema),
});

export type QuizQuestion = z.infer<typeof QuizQuestionSchema>;
export type Quiz = z.infer<typeof QuizSchema>;
export type Assessments = z.infer<typeof AssessmentsSchema>;

export { McqOption };
