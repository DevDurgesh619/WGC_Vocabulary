// =============================================================================
// scripts/ingest-curriculum.ts
// =============================================================================
// Parses the 5 daily-words .docx files into content/curriculum.json.
// Run with:  npm run ingest:curriculum
//
// Output shape: see lib/content/schema.ts (Curriculum schema).
// =============================================================================

import { writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { readDocxBlocks, type Block } from "@/lib/docx/parse";
import {
  CurriculumSchema,
  type Day,
  type Cluster,
  type Word,
} from "@/lib/content/schema";

const SOURCE_FILES = [
  "File1_Daily_Words_Days_1-30.docx",
  "File3_Daily_Words_Days_31-60.docx",
  "File5_Daily_Words_Days_61-90.docx",
  "File7_Daily_Words_Days_91-120.docx",
  "File9_Daily_Words_Days_121-150.docx",
];

// ---- regex patterns --------------------------------------------------------

const RE_DAY_HEADER = /^DAY\s+(\d+)\s*[•·]\s*(.+)$/;
const RE_INTRO = /^Today:\s*(\d+)\s+words/i;
const RE_CLUSTER_HEADER =
  /^(?:CLUSTER|SECTION)\s+(\d+[A-Z]+)\s*(?:→|->)?\s*(.+)$/;
const RE_CONTRAST_HEADER = /^CONTRAST\s+GROUP\s*(?:→|->)?\s*(.+)$/i;
const RE_CONTRAST_BANNER = /ANTONYM\s+CONTRAST\s+GROUP/i;
const RE_MEMORY_HOOK = /^💡\s*Memory\s+Hook:\s*(.+)$/i;
const RE_SAMPLE_SENTENCE = /^✍\s*Sample\s+Sentence:\s*(.+)$/i;
const RE_NO_NEW_WORDS = /NO\s+NEW\s+WORDS/i;

// ---- helpers ---------------------------------------------------------------

function phaseFor(day: number): number {
  if (day <= 30) return 1;
  if (day <= 60) return 2;
  if (day <= 90) return 3;
  if (day <= 120) return 4;
  return 5;
}

function isComprehensiveDay(day: number): boolean {
  return day === 30 || day === 60 || day === 90 || day === 120;
}

// ---- parser ----------------------------------------------------------------

interface ParseState {
  day: Day | null;
  cluster: Cluster | null;
  // After we've seen the "⟷ ANTONYM CONTRAST GROUP ⟷" banner, the *next*
  // cluster opening is treated as a contrast cluster.
  awaitingContrast: boolean;
}

function startDay(state: ParseState, days: Day[], dayNumber: number, theme: string) {
  // close out any in-progress cluster + day
  flushCluster(state);
  if (state.day) days.push(state.day);
  state.day = {
    day_number: dayNumber,
    phase_number: phaseFor(dayNumber),
    theme: theme.trim(),
    kind: isComprehensiveDay(dayNumber)
      ? "phase_comprehensive"
      : dayNumber === 150
        ? "final_mastery"
        : "lesson",
    intro_text: null,
    instructions: null,
    word_count: 0,
    clusters: [],
  };
  state.cluster = null;
  state.awaitingContrast = false;
}

function flushCluster(state: ParseState) {
  if (state.day && state.cluster) {
    state.day.clusters.push(state.cluster);
  }
  state.cluster = null;
}

function startCluster(state: ParseState, code: string, label: string, isContrast: boolean) {
  flushCluster(state);
  state.cluster = {
    code,
    label: label.trim(),
    is_contrast: isContrast,
    memory_hook: null,
    sample_sentence: null,
    words: [],
  };
  state.awaitingContrast = false;
}

function tableToWords(rows: string[][]): Word[] {
  if (rows.length < 2) return [];
  const header = rows[0].map((c) => c.toUpperCase().trim());
  // Determine column mapping. The first column is always WORD (or "WORD / PHRASE").
  // The middle column is either POS (Phases 1-4) or ORIGIN (Phase 5 foreign words).
  // The last column is always MEANING.
  const isOriginTable = header.some((c) => c === "ORIGIN");
  const meaningIdx = header.findIndex((c) => c === "MEANING");
  const middleIdx = isOriginTable
    ? header.findIndex((c) => c === "ORIGIN")
    : header.findIndex((c) => c === "POS");
  const wordIdx = 0;

  const words: Word[] = [];
  for (let i = 1; i < rows.length; i++) {
    const r = rows[i];
    const w = (r[wordIdx] ?? "").trim();
    if (!w) continue;
    const middle = middleIdx >= 0 ? (r[middleIdx] ?? "").trim() : "";
    const meaning = meaningIdx >= 0 ? (r[meaningIdx] ?? "").trim() : "";
    if (!meaning) continue;
    words.push({
      word: w,
      pos: !isOriginTable && middle ? middle : null,
      origin: isOriginTable && middle ? middle : null,
      meaning,
    });
  }
  return words;
}

function ingestBlocks(blocks: Block[], days: Day[]) {
  const state: ParseState = { day: null, cluster: null, awaitingContrast: false };

  for (const block of blocks) {
    if (block.kind === "paragraph") {
      const text = block.text.trim();
      if (!text) continue;

      let m = text.match(RE_DAY_HEADER);
      if (m) {
        startDay(state, days, parseInt(m[1], 10), m[2]);
        continue;
      }

      // Anything before a day header is just file preamble — skip.
      if (!state.day) continue;

      m = text.match(RE_INTRO);
      if (m) {
        state.day.intro_text = text;
        state.day.word_count = parseInt(m[1], 10);
        continue;
      }

      if (RE_NO_NEW_WORDS.test(text)) {
        // Review/quiz day. Stash the rest of the day's instructions paragraph
        // (if any) as `instructions`. We won't open clusters here.
        if (state.day.kind === "lesson") state.day.kind = "review";
        continue;
      }

      if (RE_CONTRAST_BANNER.test(text)) {
        flushCluster(state);
        state.awaitingContrast = true;
        continue;
      }

      m = text.match(RE_CLUSTER_HEADER);
      if (m) {
        startCluster(state, m[1], m[2], state.awaitingContrast);
        continue;
      }

      m = text.match(RE_CONTRAST_HEADER);
      if (m) {
        const code = `${state.day.day_number}-Contrast`;
        startCluster(state, code, m[1], true);
        continue;
      }

      m = text.match(RE_MEMORY_HOOK);
      if (m && state.cluster) {
        state.cluster.memory_hook = m[1].trim();
        continue;
      }

      m = text.match(RE_SAMPLE_SENTENCE);
      if (m && state.cluster) {
        state.cluster.sample_sentence = m[1].trim();
        continue;
      }

      // Anything else inside a review day's body — collect as instructions.
      if (state.day.kind === "review" && !state.day.instructions) {
        state.day.instructions = text;
      }
    } else {
      // Table block — words for the current cluster.
      if (state.cluster) {
        const newWords = tableToWords(block.rows);
        state.cluster.words.push(...newWords);
      }
    }
  }
  // Flush trailing day
  flushCluster(state);
  if (state.day) days.push(state.day);
}

// ---- post-processing -------------------------------------------------------

/**
 * Some days (30, 60, 90, 120, 150) are testing days and don't appear in the
 * daily-words files. We still need a row for them so the rest of the schedule
 * works. Synthesize those.
 */
function ensureAllDays(days: Day[]): Day[] {
  const byNumber = new Map(days.map((d) => [d.day_number, d]));
  for (let n = 1; n <= 150; n++) {
    if (!byNumber.has(n)) {
      const kind: Day["kind"] = isComprehensiveDay(n)
        ? "phase_comprehensive"
        : n === 150
          ? "final_mastery"
          : "review";
      byNumber.set(n, {
        day_number: n,
        phase_number: phaseFor(n),
        theme:
          kind === "phase_comprehensive"
            ? `Phase ${phaseFor(n)} Comprehensive`
            : kind === "final_mastery"
              ? "Final Mastery Exam"
              : "Review",
        kind,
        intro_text: null,
        instructions: null,
        word_count: 0,
        clusters: [],
      });
    }
  }
  return Array.from(byNumber.values()).sort(
    (a, b) => a.day_number - b.day_number,
  );
}

// ---- main ------------------------------------------------------------------

async function main() {
  const root = process.cwd();
  const allDays: Day[] = [];

  for (const fname of SOURCE_FILES) {
    const path = resolve(root, fname);
    process.stdout.write(`Parsing ${fname} ... `);
    const blocks = await readDocxBlocks(path);
    const before = allDays.length;
    ingestBlocks(blocks, allDays);
    process.stdout.write(`+${allDays.length - before} days\n`);
  }

  const finalDays = ensureAllDays(allDays);
  const totalWords = finalDays.reduce(
    (acc, d) => acc + d.clusters.reduce((a, c) => a + c.words.length, 0),
    0,
  );
  const totalClusters = finalDays.reduce((a, d) => a + d.clusters.length, 0);

  const payload = CurriculumSchema.parse({
    generated_at: new Date().toISOString(),
    source_files: SOURCE_FILES,
    days: finalDays,
  });

  await writeFile(
    resolve(root, "content/curriculum.json"),
    JSON.stringify(payload, null, 2),
    "utf8",
  );

  console.log("");
  console.log("Curriculum ingestion complete.");
  console.log(`  Days:     ${finalDays.length}`);
  console.log(`  Clusters: ${totalClusters}`);
  console.log(`  Words:    ${totalWords}`);
  console.log("  Output:   content/curriculum.json");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
