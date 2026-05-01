// =============================================================================
// scripts/ingest-assessments.ts
// =============================================================================
// Parses the 5 assessment .docx files into content/assessments.json.
// Run with:  npm run ingest:assessments
//
// The 5 files use TWO slightly different layouts:
//
//   "old" layout (Files 2, 4, 6 — Phases 1, 2, 3):
//     PART 1 • DAILY RECOGNITION QUIZZES …
//     DAY N QUIZ • Tests Day M: theme        (single header line)
//     PART 2 • WEEKLY TESTS …
//     WEEKLY TEST k • DAY N • Covers Days A–B
//       SECTION A — Write the word that means…   (definition→word recall)
//       SECTION B — Synonym Matching             (match table)
//       SECTION C — Fill in the Blanks           (word-bank fill)
//     PART 3 • PHASE n COMPREHENSIVE ASSESSMENT (DAY 30 / 60 / 90)
//       A=MCQ  B=fill  C=syn/ant match  D=sentence-prod  E=reading-comp
//     PART 4 • COMPLETE ANSWER KEYS
//
//   "new" layout (Files 8, 10 — Phases 4, 5):
//     SECTION 1 • DAILY QUIZZES …
//     DAILY QUIZ — DAY N
//     Tests Day M: theme                     (separate paragraph)
//     SECTION 2 • WEEKLY TESTS
//     WEEKLY TEST k • Theme                  (no day in header)
//       SECTION A — Multiple Choice
//       SECTION B — Fill in the Blanks
//       SECTION C — Sentence Production
//     SECTION 3 • PHASE 4 COMPREHENSIVE ASSESSMENT • DAY 120
//       A=MCQ  B=fill  C=word_pair  D=sentence-prod  E=reading-comp
//     ANSWER KEYS
//
//   File 10 also contains the final 200-mark mastery exam (DAY 150 • 200 MARKS),
//   replacing what would otherwise be a Phase 5 comprehensive.
// =============================================================================

import { writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { readDocxBlocks, type Block } from "@/lib/docx/parse";
import {
  AssessmentsSchema,
  type Quiz,
  type QuizQuestion,
} from "@/lib/content/schema";

const SOURCE_FILES = [
  "File2_Assessment_Tests_Days_1-30.docx",
  "File4_Assessment_Tests_Days_31-60.docx",
  "File6_Assessment_Tests_Days_61-90.docx",
  "File8_Assessment_Tests_Days_91-120.docx",
  "File10_Assessment_Tests_Days_121-150.docx",
];

// File index → which layout style it uses
function styleFor(fileIdx: number): "old" | "new" {
  return fileIdx >= 3 ? "new" : "old";
}

// Phase number per file (1..5)
function phaseFor(fileIdx: number): number {
  return fileIdx + 1;
}

// Weekly-test day numbers per phase (used when the new-format header lacks a day)
const WEEKLY_DAYS: Record<number, number[]> = {
  1: [6, 13, 20, 27],
  2: [36, 43, 50, 57],
  3: [66, 73, 80, 87],
  4: [96, 103, 110, 117],
  5: [126, 133, 140, 147],
};

// Phase comprehensive day per phase
const PHASE_COMP_DAY: Record<number, number> = {
  1: 30,
  2: 60,
  3: 90,
  4: 120,
};
const FINAL_MASTERY_DAY = 150;

// ---- regex -----------------------------------------------------------------

// Old layout: "DAY 5 QUIZ • Tests Day 4: Wisdom & Foolishness"
const RE_DAILY_QUIZ_OLD = /^DAY\s+(\d+)\s+QUIZ\s*[•·]\s*Tests\s+Day\s+(\d+)/i;
// New layout: "DAILY QUIZ — DAY 92"
const RE_DAILY_QUIZ_NEW = /^DAILY\s+QUIZ\s*[—–-]+\s*DAY\s+(\d+)/i;
// And the line right after, "Tests Day 91: ..."
const RE_TESTS_DAY = /^Tests\s+Day\s+(\d+)\s*:/i;

// Old layout: "WEEKLY TEST 1 • DAY 6 • Covers Days 1–5"
const RE_WEEKLY_TEST_OLD =
  /^WEEKLY\s+TEST\s+(\d+)\s*[•·]\s*DAY\s+(\d+)/i;
// New layout: "WEEKLY TEST 13 • Movement & First Actions"
const RE_WEEKLY_TEST_NEW = /^WEEKLY\s+TEST\s+(\d+)\s*[•·]\s*(?!DAY\s+\d+)/i;

// Phase comprehensive (both layouts emit it eventually)
const RE_PHASE_COMP_HEADER = /PHASE\s+(\d+)\s+COMPREHENSIVE/i;
const RE_DAY_AND_MARKS_HEADER = /^DAY\s+(\d+)\s*[•·]\s*\d+\s+MARKS/i;

// Final exam
const RE_FINAL_HEADER = /FINAL\s+(?:5000-WORD\s+)?MASTERY\s+(?:EXAM|ASSESSMENT)/i;

// Section header (tolerant of both " — " and " • ")
const RE_SECTION =
  /^SECTION\s+([A-F])\s*[—–•·\-]\s*(.+?)(?:\((\d+)\s*(?:×|x)?\s*\d*\s*(?:marks?|=).*?\))?\s*$/i;

const RE_QUESTION_NUM = /^(\d+)\.\s*(.+)$/;
const RE_OPTION = /^\(([a-d])\)\s*(.+)$/i;
const RE_WORD_BANK = /^Word\s+bank:\s*(.+)$/i;

// Answer-key headers — tolerant of both layouts
const RE_AK_DAILY = /ANSWER\s+KEY[S]?\s*(?:[—–-]\s*)?DAILY\s+QUIZZES/i;
const RE_AK_WEEKLY = /ANSWER\s+KEY[S]?\s*(?:[—–-]\s*)?WEEKLY\s+TESTS/i;
const RE_AK_PHASE =
  /ANSWER\s+KEY[S]?\s*(?:[—–-]\s*)?(?:MONTHLY\s+ASSESSMENT|PHASE\s+\d+\s+COMPREHENSIVE|COMPREHENSIVE)/i;
const RE_AK_FINAL =
  /(?:FINAL\s+MASTERY\s+EXAM\s*[—–-]\s*ANSWER\s+KEY[S]?|ANSWER\s+KEY[S]?\s*[—–-]\s*FINAL)/i;
const RE_AK_GENERIC = /^ANSWER\s+KEY[S]?\s*$/i;

const RE_Q5_LINE = /^Day\s+(\d+)\s*(?:→|->)\s*Q5\s*:\s*([A-Da-d])/i;
// New-format daily-quiz key (entire line per day):
//   "Day 92:  Q1: B    Q2: A    Q3: B    Q4: A    Q5: B"
const RE_DAILY_KEY_NEW =
  /^Day\s+(\d+)\s*:\s*Q1:\s*([A-Da-d]).*?Q2:\s*([A-Da-d]).*?Q3:\s*([A-Da-d]).*?Q4:\s*([A-Da-d]).*?Q5:\s*([A-Da-d])/i;
const RE_WEEKLY_KEY_HEADER =
  /^WEEKLY\s+TEST\s+(\d+)\s*\(?(?:DAY\s+)?(\d+)?\)?\s*:?\s*$/i;
// Tolerant: matches "Section A:", "Section A — Word Recognition", or
// "Section A (Multiple Choice — 30 marks):". Captures rest-of-line after
// optional colon for inline answer rows; if no colon, rest is empty (header
// only — answers will follow on subsequent paragraphs).
const RE_KEY_SECTION_LINE = /^Section\s+([A-F])\b(.*)$/i;
const RE_KEY_NUMBERED = /^\s*(\d+)[.\)]\s*(.+)$/;
// "1-B    2-B    3-A" or "1. word    2. word" style space-separated answer rows
const RE_INLINE_ANSWER_TOKEN = /(?:^|\s)(\d+)\s*[-.\)]\s*([^\s,]+(?:\s+[a-zA-Z'-]+)*?)(?=\s{2,}|\s*$|\s*,)/g;

// ---- question_kind tables --------------------------------------------------

function questionKind(
  style: "old" | "new",
  quizKind: Quiz["kind"],
  section: string | null,
): QuizQuestion["question_kind"] {
  if (!section) return "mcq";

  if (quizKind === "weekly") {
    if (style === "old") {
      if (section === "A") return "fill_blank";
      if (section === "B") return "match";
      if (section === "C") return "fill_blank";
    } else {
      // new: A=MCQ, B=fill, C=sentence_production
      if (section === "A") return "mcq";
      if (section === "B") return "fill_blank";
      if (section === "C") return "sentence_production";
    }
  }
  if (quizKind === "phase") {
    if (style === "old") {
      if (section === "A") return "mcq";
      if (section === "B") return "fill_blank";
      if (section === "C") return "match";
      if (section === "D") return "sentence_production";
      if (section === "E") return "reading_comp_mcq";
    } else {
      // new (Phase 4): A=MCQ, B=fill, C=word_pair, D=sentence_production, E=reading_comp
      if (section === "A") return "mcq";
      if (section === "B") return "fill_blank";
      if (section === "C") return "word_pair";
      if (section === "D") return "sentence_production";
      if (section === "E") return "reading_comp_mcq";
    }
  }
  if (quizKind === "final") {
    if (section === "A") return "mcq";
    if (section === "B") return "fill_blank";
    if (section === "C") return "sentence_production";
    if (section === "D") return "reading_comp_mcq";
    if (section === "E") return "fill_blank"; // etymology / foreign translation
    if (section === "F") return "word_pair";
  }
  return "mcq";
}

// ---- per-file parser -------------------------------------------------------

interface AnswerKey {
  dailyQuizAnswers: Map<number, string[]>; // by quiz day number (= for_day_number)
  weeklyTestAnswers: Map<number, Record<string, string[]>>; // by quiz day_number
  weeklyTestAnswersByOrdinal: Map<number, Record<string, string[]>>; // by test #
  phaseCompAnswers: Map<number, Record<string, string[]>>; // by phase number
  finalMasteryAnswers: Record<string, string[]>;
}

function newAnswerKey(): AnswerKey {
  return {
    dailyQuizAnswers: new Map(),
    weeklyTestAnswers: new Map(),
    weeklyTestAnswersByOrdinal: new Map(),
    phaseCompAnswers: new Map(),
    finalMasteryAnswers: {},
  };
}

interface PendingMcq {
  prompt: string;
  options: { key: string; text: string }[];
}

function parseFile(blocks: Block[], fileIdx: number) {
  const style = styleFor(fileIdx);
  const phaseNumber = phaseFor(fileIdx);
  const isFinalFile = fileIdx === 4;
  const quizzes: Quiz[] = [];
  const keys = newAnswerKey();

  type Mode =
    | "preamble"
    | "answer_key_daily"
    | "answer_key_weekly"
    | "answer_key_phase"
    | "answer_key_final"
    | "answer_key_generic";

  // Parser state lives on a single object so TypeScript's flow-analysis
  // doesn't narrow individual locals to `never` across the closure mutations
  // that happen inside startQuiz()/closePendingMcq().
  const S = {
    mode: "preamble" as Mode,
    currentQuiz: null as Quiz | null,
    currentSection: null as string | null,
    currentMarks: 1,
    pendingMcq: null as PendingMcq | null,
    pendingPassage: null as string | null,
    pendingWordBank: null as string[] | null,
    lastOpenedDailyQuizPendingTestsDay: null as Quiz | null,
    pendingPhaseCompForDay: null as number | null,
    weeklyTestOrdinalCounter: 0,
    lastWeeklyKeyOrdinal: null as number | null,
    keySectionScratch: null as string | null,
    akGenericKind: null as "phase" | "final" | "weekly" | null,
  };

  function closePendingMcq() {
    if (S.pendingMcq && S.currentQuiz) {
      const kind = questionKind(style, S.currentQuiz.kind, S.currentSection);
      const qkind: QuizQuestion["question_kind"] =
        kind === "reading_comp_mcq" ? "reading_comp_mcq" : "mcq";
      S.currentQuiz.questions.push({
        section: S.currentSection,
        question_kind: qkind,
        prompt: S.pendingMcq.prompt,
        marks: S.currentMarks,
        payload: {
          options: S.pendingMcq.options.map((o) => ({
            key: o.key.toLowerCase(),
            text: o.text,
          })),
        },
        answer_key: null,
        passage_text: qkind === "reading_comp_mcq" ? S.pendingPassage : null,
      });
    }
    S.pendingMcq = null;
  }

  function parseAnswerRow(text: string): string[] {
    const t = text.trim();
    if (!t) return [];
    // Inline new-format row like "1-B    2-B    3-A" or "1. word    2. word".
    if (/\b\d+\s*[-.\)]\s*\S/.test(t) && /\s{2,}/.test(t)) {
      const tokens = t.split(/\t+|\s{2,}/).map((s) => s.trim()).filter(Boolean);
      const out: string[] = [];
      for (const tok of tokens) {
        const mm = tok.match(/^(\d+)\s*[-.\)]\s*(.+)$/);
        if (mm) out[parseInt(mm[1], 10) - 1] = mm[2].trim();
      }
      // Compact undefined slots to keep the array dense by index
      for (let i = 0; i < out.length; i++) if (out[i] === undefined) out[i] = "";
      return out;
    }
    // Old-format comma/semicolon list: "1-trudged, 2-plummeted, ..."
    if (/[,;]/.test(t)) {
      const parts = t.split(/[,;]/).map((s) => s.trim()).filter(Boolean);
      // strip leading "N-" or "N." prefixes
      return parts.map((p) => p.replace(/^\d+\s*[-.\)]\s*/, ""));
    }
    return [t];
  }

  function startQuiz(q: Quiz) {
    closePendingMcq();
    S.currentQuiz = q;
    quizzes.push(q);
    S.currentSection = null;
    S.pendingMcq = null;
    S.pendingPassage = null;
    S.pendingWordBank = null;
  }

  function applyMarksForSection(quiz: Quiz, section: string): number {
    if (quiz.kind === "phase") {
      if (style === "old") {
        if (section === "D") return 2;
      }
      // new layout phase4: A=1, B=1, C=1, D=1, E=1 (per docx)
    }
    if (quiz.kind === "final") {
      if (section === "C" || section === "D") return 2;
    }
    return 1;
  }

  for (const block of blocks) {
    if (block.kind === "paragraph") {
      const text = block.text.trim();
      if (!text) continue;

      // ---- Mode switches on answer-key headers -----
      if (RE_AK_DAILY.test(text)) {
        closePendingMcq();
        S.mode = "answer_key_daily";
        S.currentQuiz = null;
        continue;
      }
      if (RE_AK_WEEKLY.test(text)) {
        closePendingMcq();
        S.mode = "answer_key_weekly";
        S.currentQuiz = null;
        S.lastWeeklyKeyOrdinal = null;
        continue;
      }
      if (RE_AK_PHASE.test(text)) {
        closePendingMcq();
        S.mode = "answer_key_phase";
        S.currentQuiz = null;
        S.keySectionScratch = null;
        continue;
      }
      if (RE_AK_FINAL.test(text)) {
        closePendingMcq();
        S.mode = "answer_key_final";
        S.currentQuiz = null;
        S.keySectionScratch = null;
        continue;
      }
      if (RE_AK_GENERIC.test(text) && style === "new") {
        // Files 8/10 use a single "ANSWER KEYS" header; we'll then see
        // sub-headers like "DAILY QUIZZES", "WEEKLY TESTS", "PHASE … COMPREHENSIVE",
        // or "FINAL MASTERY EXAM".
        closePendingMcq();
        S.mode = "answer_key_generic";
        S.akGenericKind = null;
        S.currentQuiz = null;
        S.keySectionScratch = null;
        continue;
      }

      // Within "answer_key_generic" we look for sub-headers (and also handle
      // sub-header-like transitions when already in a sub-S.mode, e.g. moving
      // from daily-answers to weekly-answers).
      if (
        S.mode === "answer_key_generic" ||
        S.mode === "answer_key_daily" ||
        S.mode === "answer_key_weekly" ||
        S.mode === "answer_key_phase" ||
        S.mode === "answer_key_final"
      ) {
        if (
          /DAILY\s+QUIZ(?:ZES)?(?:\s+ANSWER\s+KEY[S]?)?/i.test(text) &&
          !RE_DAILY_KEY_NEW.test(text) // don't mis-detect actual answer rows
        ) {
          S.akGenericKind = null;
          S.mode = "answer_key_daily";
          continue;
        }
        if (/WEEKLY\s+TEST[S]?\s+ANSWER\s+KEY[S]?|WEEKLY\s+TESTS/i.test(text)) {
          S.akGenericKind = null;
          S.mode = "answer_key_weekly";
          S.lastWeeklyKeyOrdinal = null;
          S.keySectionScratch = null;
          continue;
        }
        if (
          /PHASE\s+\d+\s+(?:COMPREHENSIVE|ASSESSMENT)\s+ANSWER\s+KEY|PHASE\s+\d+\s+COMPREHENSIVE/i.test(
            text,
          )
        ) {
          S.akGenericKind = null;
          S.mode = "answer_key_phase";
          S.keySectionScratch = null;
          continue;
        }
        if (
          /FINAL\s+MASTERY\s+EXAM\s*[—–-]?\s*ANSWER\s+KEY|FINAL\s+MASTERY\s+(?:EXAM|ASSESSMENT)/i.test(
            text,
          )
        ) {
          S.akGenericKind = null;
          S.mode = "answer_key_final";
          S.keySectionScratch = null;
          continue;
        }
      }

      // ---- Quiz starters -----
      let m = text.match(RE_DAILY_QUIZ_OLD);
      if (m) {
        const dayNumber = parseInt(m[1], 10);
        const testsDay = parseInt(m[2], 10);
        startQuiz({
          for_day_number: dayNumber,
          kind: "daily",
          title: `Daily Quiz — Day ${dayNumber} (tests Day ${testsDay})`,
          total_marks: 5,
          time_limit_minutes: 5,
          pass_mark: 4,
          tests_day_number: testsDay,
          questions: [],
        });
        continue;
      }
      m = text.match(RE_DAILY_QUIZ_NEW);
      if (m) {
        const dayNumber = parseInt(m[1], 10);
        const q: Quiz = {
          for_day_number: dayNumber,
          kind: "daily",
          title: `Daily Quiz — Day ${dayNumber}`,
          total_marks: 5,
          time_limit_minutes: 5,
          pass_mark: 4,
          tests_day_number: null, // filled by next-line "Tests Day M:"
          questions: [],
        };
        startQuiz(q);
        S.lastOpenedDailyQuizPendingTestsDay = q;
        continue;
      }
      m = text.match(RE_TESTS_DAY);
      if (m && S.lastOpenedDailyQuizPendingTestsDay) {
        const testsDay = parseInt(m[1], 10);
        S.lastOpenedDailyQuizPendingTestsDay.tests_day_number = testsDay;
        S.lastOpenedDailyQuizPendingTestsDay.title = `Daily Quiz — Day ${S.lastOpenedDailyQuizPendingTestsDay.for_day_number} (tests Day ${testsDay})`;
        S.lastOpenedDailyQuizPendingTestsDay = null;
        continue;
      }

      m = text.match(RE_WEEKLY_TEST_OLD);
      if (m) {
        const ord = parseInt(m[1], 10);
        const dayNumber = parseInt(m[2], 10);
        S.weeklyTestOrdinalCounter = ord;
        startQuiz({
          for_day_number: dayNumber,
          kind: "weekly",
          title: `Weekly Test ${ord} — Day ${dayNumber}`,
          total_marks: 25,
          time_limit_minutes: 15,
          pass_mark: 18,
          tests_day_number: null,
          questions: [],
        });
        continue;
      }
      m = text.match(RE_WEEKLY_TEST_NEW);
      if (m) {
        const ord = parseInt(m[1], 10);
        S.weeklyTestOrdinalCounter = ord;
        const phaseDays = WEEKLY_DAYS[phaseNumber];
        // Within a phase, weekly tests are numbered 1..4 globally per file.
        // Map ordinal → day by phase index: phase4 starts at ord 13.
        const phaseStartOrd = (phaseNumber - 1) * 4 + 1; // 1, 5, 9, 13, 17
        const indexInPhase = ord - phaseStartOrd;
        const dayNumber =
          indexInPhase >= 0 && indexInPhase < (phaseDays?.length ?? 0)
            ? phaseDays[indexInPhase]
            : null;
        if (!dayNumber) continue;
        startQuiz({
          for_day_number: dayNumber,
          kind: "weekly",
          title: `Weekly Test ${ord} — Day ${dayNumber}`,
          total_marks: 25,
          time_limit_minutes: 15,
          pass_mark: 18,
          tests_day_number: null,
          questions: [],
        });
        continue;
      }

      // Phase comprehensive header — the actual quiz starts at the DAY/MARKS line
      if (RE_PHASE_COMP_HEADER.test(text) && PHASE_COMP_DAY[phaseNumber]) {
        closePendingMcq();
        S.currentQuiz = null;
        S.pendingPhaseCompForDay = PHASE_COMP_DAY[phaseNumber];
        // Some new-format files include the day in the same header line:
        const inline = text.match(/DAY\s+(\d+)/i);
        if (inline) S.pendingPhaseCompForDay = parseInt(inline[1], 10);
        // If the phase comp header itself includes the marks, we could open here,
        // but it's safer to wait for an explicit DAY/MARKS line.
        // Open the quiz now so subsequent SECTION lines apply:
        startQuiz({
          for_day_number: S.pendingPhaseCompForDay,
          kind: "phase",
          title: `Phase ${phaseNumber} Comprehensive — Day ${S.pendingPhaseCompForDay}`,
          total_marks: 100,
          time_limit_minutes: 60,
          pass_mark: 50,
          tests_day_number: null,
          questions: [],
        });
        continue;
      }
      m = text.match(RE_DAY_AND_MARKS_HEADER);
      if (m) {
        // If we haven't started a phase comp yet but this is a phase comp file
        // and the day matches, open it.
        const dayNumber = parseInt(m[1], 10);
        if (
          !S.currentQuiz &&
          PHASE_COMP_DAY[phaseNumber] === dayNumber
        ) {
          startQuiz({
            for_day_number: dayNumber,
            kind: "phase",
            title: `Phase ${phaseNumber} Comprehensive — Day ${dayNumber}`,
            total_marks: 100,
            time_limit_minutes: 60,
            pass_mark: 50,
            tests_day_number: null,
            questions: [],
          });
          continue;
        }
        if (
          isFinalFile &&
          dayNumber === FINAL_MASTERY_DAY &&
          (!S.currentQuiz || S.currentQuiz.kind !== "final")
        ) {
          startQuiz({
            for_day_number: FINAL_MASTERY_DAY,
            kind: "final",
            title: "Final 5000-Word Mastery Exam — Day 150",
            total_marks: 200,
            time_limit_minutes: 120,
            pass_mark: 160,
            tests_day_number: null,
            questions: [],
          });
          continue;
        }
      }
      if (RE_FINAL_HEADER.test(text) && isFinalFile && S.mode !== "answer_key_final") {
        // Open final placeholder; the DAY 150 / MARKS line will refine.
        // (We just record that we're entering the final-mastery context.)
        // No-op — covered by RE_DAY_AND_MARKS_HEADER above.
      }

      // ---- Section header inside a quiz -----
      m = text.match(RE_SECTION);
      if (m && S.currentQuiz) {
        closePendingMcq();
        S.currentSection = m[1].toUpperCase();
        S.currentMarks = applyMarksForSection(S.currentQuiz, S.currentSection);
        S.pendingPassage = null;
        S.pendingWordBank = null;
        continue;
      }

      // ---- Word bank -----
      m = text.match(RE_WORD_BANK);
      if (m && S.currentQuiz) {
        S.pendingWordBank = m[1].split(/[,;]/).map((s) => s.trim()).filter(Boolean);
        continue;
      }

      // ---- Reading-comp passages (long paragraphs in section E/D) ----
      if (
        S.currentQuiz &&
        ((S.currentQuiz.kind === "phase" && S.currentSection === "E") ||
          (S.currentQuiz.kind === "final" && S.currentSection === "D"))
      ) {
        if (text.length > 120 && !RE_QUESTION_NUM.test(text)) {
          S.pendingPassage = text;
          continue;
        }
      }

      // ---- Inside a quiz, parse questions (only when not in an answer-key S.mode)
      if (S.currentQuiz && S.mode === "preamble") {
        m = text.match(RE_QUESTION_NUM);
        if (m) {
          closePendingMcq();
          const promptBody = m[2].trim();
          const kind = questionKind(style, S.currentQuiz.kind, S.currentSection);

          if (kind === "mcq" || kind === "reading_comp_mcq") {
            S.pendingMcq = { prompt: promptBody, options: [] };
          } else {
            const q: QuizQuestion = {
              section: S.currentSection,
              question_kind: kind,
              prompt: promptBody,
              marks: S.currentMarks,
              payload:
                kind === "fill_blank" && S.pendingWordBank
                  ? { word_bank: S.pendingWordBank }
                  : {},
              answer_key: null,
              passage_text: null, // reading_comp_mcq is handled in the if-branch
            };
            S.currentQuiz.questions.push(q);
          }
          continue;
        }

        m = text.match(RE_OPTION);
        if (m && S.pendingMcq) {
          S.pendingMcq.options.push({ key: m[1].toLowerCase(), text: m[2].trim() });
          continue;
        }
      }

      // ---- Answer-key body parsing -----
      if (S.mode === "answer_key_daily") {
        // New-format full-day line: "Day 92: Q1: B  Q2: A  Q3: B  Q4: A  Q5: B"
        m = text.match(RE_DAILY_KEY_NEW);
        if (m) {
          const day = parseInt(m[1], 10);
          keys.dailyQuizAnswers.set(day, [
            m[2].toUpperCase(),
            m[3].toUpperCase(),
            m[4].toUpperCase(),
            m[5].toUpperCase(),
            m[6].toUpperCase(),
          ]);
          continue;
        }
        // Old-format trailing Q5 line
        m = text.match(RE_Q5_LINE);
        if (m) {
          const day = parseInt(m[1], 10);
          const ans = m[2].toUpperCase();
          const arr = keys.dailyQuizAnswers.get(day) ?? ["", "", "", "", ""];
          while (arr.length < 5) arr.push("");
          arr[4] = ans;
          keys.dailyQuizAnswers.set(day, arr);
          continue;
        }
      }
      if (S.mode === "answer_key_weekly") {
        m = text.match(RE_WEEKLY_KEY_HEADER);
        if (m) {
          const ord = parseInt(m[1], 10);
          S.lastWeeklyKeyOrdinal = ord;
          if (!keys.weeklyTestAnswersByOrdinal.has(ord)) {
            keys.weeklyTestAnswersByOrdinal.set(ord, {});
          }
          if (m[2]) {
            const day = parseInt(m[2], 10);
            if (!keys.weeklyTestAnswers.has(day)) {
              keys.weeklyTestAnswers.set(day, {});
            }
          }
          S.keySectionScratch = null;
          continue;
        }
        m = text.match(RE_KEY_SECTION_LINE);
        if (m && S.lastWeeklyKeyOrdinal !== null) {
          const sec = m[1].toUpperCase();
          const colonIdx = m[2].indexOf(":");
          const rest = colonIdx >= 0 ? m[2].slice(colonIdx + 1).trim() : "";
          S.keySectionScratch = sec;
          const target = keys.weeklyTestAnswersByOrdinal.get(
            S.lastWeeklyKeyOrdinal,
          )!;
          target[sec] = parseAnswerRow(rest);
          continue;
        }
        if (S.keySectionScratch !== null && S.lastWeeklyKeyOrdinal !== null) {
          const target = keys.weeklyTestAnswersByOrdinal.get(
            S.lastWeeklyKeyOrdinal,
          )!;
          if (!target[S.keySectionScratch]) target[S.keySectionScratch] = [];
          // Single numbered line, or another inline row
          const m2 = text.match(RE_KEY_NUMBERED);
          if (m2 && !/\d+\s*[-.\)]\s*\S+\s{2,}\d+/.test(text)) {
            target[S.keySectionScratch][parseInt(m2[1], 10) - 1] = m2[2].trim();
          } else {
            const tokens = parseAnswerRow(text);
            for (let i = 0; i < tokens.length; i++) {
              if (tokens[i]) target[S.keySectionScratch][i] = tokens[i];
            }
          }
          continue;
        }
      }
      if (S.mode === "answer_key_phase") {
        m = text.match(RE_KEY_SECTION_LINE);
        if (m) {
          const sec = m[1].toUpperCase();
          const colonIdx = m[2].indexOf(":");
          const rest = colonIdx >= 0 ? m[2].slice(colonIdx + 1).trim() : "";
          S.keySectionScratch = sec;
          if (!keys.phaseCompAnswers.has(phaseNumber)) {
            keys.phaseCompAnswers.set(phaseNumber, {});
          }
          const target = keys.phaseCompAnswers.get(phaseNumber)!;
          target[sec] = parseAnswerRow(rest);
          continue;
        }
        if (S.keySectionScratch) {
          if (!keys.phaseCompAnswers.has(phaseNumber)) {
            keys.phaseCompAnswers.set(phaseNumber, {});
          }
          const target = keys.phaseCompAnswers.get(phaseNumber)!;
          if (!target[S.keySectionScratch]) target[S.keySectionScratch] = [];
          const m2 = text.match(RE_KEY_NUMBERED);
          if (m2 && !/\d+\s*[-.\)]\s*\S+\s{2,}\d+/.test(text)) {
            target[S.keySectionScratch][parseInt(m2[1], 10) - 1] = m2[2].trim();
          } else {
            const tokens = parseAnswerRow(text);
            for (let i = 0; i < tokens.length; i++) {
              if (tokens[i]) target[S.keySectionScratch][i] = tokens[i];
            }
          }
          continue;
        }
      }
      if (S.mode === "answer_key_final") {
        m = text.match(RE_KEY_SECTION_LINE);
        if (m) {
          const sec = m[1].toUpperCase();
          const colonIdx = m[2].indexOf(":");
          const rest = colonIdx >= 0 ? m[2].slice(colonIdx + 1).trim() : "";
          S.keySectionScratch = sec;
          keys.finalMasteryAnswers[sec] = parseAnswerRow(rest);
          continue;
        }
        if (S.keySectionScratch) {
          if (!keys.finalMasteryAnswers[S.keySectionScratch]) {
            keys.finalMasteryAnswers[S.keySectionScratch] = [];
          }
          const m2 = text.match(RE_KEY_NUMBERED);
          if (m2 && !/\d+\s*[-.\)]\s*\S+\s{2,}\d+/.test(text)) {
            keys.finalMasteryAnswers[S.keySectionScratch][
              parseInt(m2[1], 10) - 1
            ] = m2[2].trim();
          } else {
            const tokens = parseAnswerRow(text);
            for (let i = 0; i < tokens.length; i++) {
              if (tokens[i]) keys.finalMasteryAnswers[S.keySectionScratch][i] = tokens[i];
            }
          }
          continue;
        }
      }
    } else {
      // TABLE block
      const table = block.rows;
      // Daily-quiz answer-key table (old layout)
      if (S.mode === "answer_key_daily" && table.length > 1) {
        const header = table[0].map((c) => c.toUpperCase());
        if (header[0].includes("DAY")) {
          for (let i = 1; i < table.length; i++) {
            const r = table[i];
            const day = parseInt(r[0], 10);
            if (!day) continue;
            const ans = [r[2], r[3], r[4], r[5]].map(
              (s) => (s || "").toUpperCase().trim(),
            );
            keys.dailyQuizAnswers.set(day, ans);
          }
          continue;
        }
      }
      // Phase comp Section A answer-key table (old layout). Format:
      //   Q# | Word → Answer | Q# | Word → Answer
      //   1  | Genesis → B   | 2  | Eulogize → B
      // We parse by walking each row's two halves.
      if (
        S.mode === "answer_key_phase" &&
        S.keySectionScratch === "A" &&
        table.length > 1
      ) {
        if (!keys.phaseCompAnswers.has(phaseNumber)) {
          keys.phaseCompAnswers.set(phaseNumber, {});
        }
        const target = keys.phaseCompAnswers.get(phaseNumber)!;
        if (!target["A"]) target["A"] = [];
        for (let i = 1; i < table.length; i++) {
          const r = table[i];
          // Two q-pairs per row
          for (const [qIdx, ansIdx] of [[0, 1], [2, 3]] as const) {
            const qNum = parseInt(r[qIdx] ?? "", 10);
            const cell = (r[ansIdx] ?? "").trim();
            if (!qNum || !cell) continue;
            const am = cell.match(/(?:→|->)\s*([A-Da-d])\b/);
            if (am) target["A"][qNum - 1] = am[1].toUpperCase();
          }
        }
        continue;
      }
      // Weekly Section B match-table (old layout)
      if (
        S.currentQuiz &&
        S.currentQuiz.kind === "weekly" &&
        S.currentSection === "B" &&
        style === "old"
      ) {
        const pairs: { left: string; right: string; key: string }[] = [];
        for (let i = 1; i < table.length; i++) {
          const left = (table[i][0] || "").replace(/^\d+\.\s*/, "").trim();
          const rightCell = (table[i][1] || "").trim();
          const m = rightCell.match(/^([a-z])\)\s*(.+)$/i);
          const right = m ? m[2].trim() : rightCell;
          const key = m ? m[1].toLowerCase() : "";
          if (left) pairs.push({ left, right, key });
        }
        if (pairs.length > 0) {
          S.currentQuiz.questions.push({
            section: "B",
            question_kind: "match",
            prompt: "Match each word in Column A with its synonym in Column B.",
            marks: pairs.length,
            payload: { pairs },
            answer_key: pairs.map((p) => p.right),
            passage_text: null,
          });
        }
        continue;
      }
      // Phase Section C match-table (old layout — both syn and ant tables)
      if (
        S.currentQuiz &&
        S.currentQuiz.kind === "phase" &&
        S.currentSection === "C" &&
        style === "old"
      ) {
        const pairs: { left: string; right: string }[] = [];
        for (let i = 1; i < table.length; i++) {
          const left = (table[i][0] || "").replace(/^\d+\.\s*/, "").trim();
          const rightCell = (table[i][1] || "").trim();
          const m = rightCell.match(/^([a-z])\)\s*(.+)$/i);
          const right = m ? m[2].trim() : rightCell;
          if (left) pairs.push({ left, right });
        }
        if (pairs.length > 0) {
          const isAnt =
            S.currentQuiz.questions.filter((q) => q.section === "C").length > 0;
          S.currentQuiz.questions.push({
            section: "C",
            question_kind: "match",
            prompt: isAnt
              ? "Match each word with its antonym."
              : "Match each word with its synonym.",
            marks: pairs.length,
            payload: { pairs },
            answer_key: pairs.map((p) => p.right),
            passage_text: null,
          });
        }
        continue;
      }
    }
  }

  // Flush trailing MCQ
  closePendingMcq();
  return { quizzes, keys };
}

// ---- attach answer keys to questions ---------------------------------------

function applyKeys(quizzes: Quiz[], keys: AnswerKey, phaseNumber: number) {
  for (const q of quizzes) {
    if (q.kind === "daily") {
      const ans = keys.dailyQuizAnswers.get(q.for_day_number);
      if (ans) {
        for (let i = 0; i < q.questions.length && i < ans.length; i++) {
          if (ans[i]) q.questions[i].answer_key = ans[i].toLowerCase();
        }
      }
    } else if (q.kind === "weekly") {
      const ord = parseInt(
        (q.title.match(/Weekly\s+Test\s+(\d+)/i) ?? [])[1] ?? "0",
        10,
      );
      // Prefer ordinal-keyed entries (where we actually populate values);
      // fall back to day-keyed if non-empty.
      const byOrd = keys.weeklyTestAnswersByOrdinal.get(ord);
      const byDay = keys.weeklyTestAnswers.get(q.for_day_number);
      const dayKeys =
        byOrd && Object.keys(byOrd).length > 0
          ? byOrd
          : byDay && Object.keys(byDay).length > 0
            ? byDay
            : null;
      if (dayKeys) attachBySection(q, dayKeys);
    } else if (q.kind === "phase") {
      const phaseKeys = keys.phaseCompAnswers.get(phaseNumber);
      if (phaseKeys) attachBySection(q, phaseKeys);
    } else if (q.kind === "final") {
      attachBySection(q, keys.finalMasteryAnswers);
    }
  }
}

function attachBySection(q: Quiz, sectionAnswers: Record<string, string[]>) {
  const bySection: Record<string, QuizQuestion[]> = {};
  for (const qq of q.questions) {
    const s = qq.section ?? "_";
    (bySection[s] ??= []).push(qq);
  }
  for (const [sec, arr] of Object.entries(bySection)) {
    const ans = sectionAnswers[sec];
    if (!ans) continue;
    for (let i = 0; i < arr.length && i < ans.length; i++) {
      if (
        arr[i].question_kind === "match" ||
        arr[i].question_kind === "sentence_production"
      ) {
        // matches already self-keyed; sentence-production has no key (LLM-graded).
        continue;
      }
      if (
        arr[i].question_kind === "mcq" ||
        arr[i].question_kind === "reading_comp_mcq"
      ) {
        arr[i].answer_key = ans[i].toLowerCase();
      } else {
        arr[i].answer_key = ans[i];
      }
    }
  }
}

// ---- main ------------------------------------------------------------------

async function main() {
  const root = process.cwd();
  const allQuizzes: Quiz[] = [];

  for (let i = 0; i < SOURCE_FILES.length; i++) {
    const fname = SOURCE_FILES[i];
    process.stdout.write(`Parsing ${fname} ... `);
    const blocks = await readDocxBlocks(resolve(root, fname));
    const { quizzes, keys } = parseFile(blocks, i);
    applyKeys(quizzes, keys, i + 1);
    allQuizzes.push(...quizzes);
    const c = countByKind(quizzes);
    process.stdout.write(
      `daily=${c.daily} weekly=${c.weekly} phase=${c.phase} final=${c.final}\n`,
    );
  }

  const payload = AssessmentsSchema.parse({
    generated_at: new Date().toISOString(),
    source_files: SOURCE_FILES,
    quizzes: allQuizzes,
  });

  await writeFile(
    resolve(root, "content/assessments.json"),
    JSON.stringify(payload, null, 2),
    "utf8",
  );

  const totals = countByKind(allQuizzes);
  const totalQ = allQuizzes.reduce((a, q) => a + q.questions.length, 0);
  const keyed = allQuizzes.reduce(
    (a, q) =>
      a +
      q.questions.filter(
        (qq) =>
          qq.answer_key !== null ||
          qq.question_kind === "match" ||
          qq.question_kind === "sentence_production",
      ).length,
    0,
  );
  console.log("");
  console.log("Assessments ingestion complete.");
  console.log(`  Quizzes:          ${allQuizzes.length}`);
  console.log(`    daily:          ${totals.daily}`);
  console.log(`    weekly:         ${totals.weekly}`);
  console.log(`    phase:          ${totals.phase}`);
  console.log(`    final mastery:  ${totals.final}`);
  console.log(`  Total questions:  ${totalQ}`);
  console.log(`  Questions w/ key or no-key-needed: ${keyed}`);
  console.log("  Output:           content/assessments.json");
}

function countByKind(quizzes: Quiz[]) {
  return {
    daily: quizzes.filter((q) => q.kind === "daily").length,
    weekly: quizzes.filter((q) => q.kind === "weekly").length,
    phase: quizzes.filter((q) => q.kind === "phase").length,
    final: quizzes.filter((q) => q.kind === "final").length,
  };
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
