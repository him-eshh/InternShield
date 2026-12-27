// Continuous practice session engine (brief I4/I5). Pure: every function returns a new state; the input is never changed.
// A session is a list of slots (one per question). Each slot becomes a PlanItem when it comes up, so "Mixed" difficulty can adapt.
// Flow per question: answer -> review (feedback + optional follow-up) -> follow-up answers -> Continue.
import { KEYS, readKey, writeKey } from "../client/storage";
import { isRec } from "../types";
import type { BankFilter, BankRole } from "./bank";
import { pickFromBank } from "./bankPool";
import { DEBUG_PROBLEMS } from "./debugging";
import { buildScorecard } from "./scorecard";
import { PROBLEMS } from "./problems";
import { SQL_PROBLEMS } from "./sql";
import { MAX_HINTS, nextHintLevel } from "./sessionHints";
import { textPool } from "./sessionPools";
import { fitFollowUp, localReview, questionType } from "./sessionFeedback";
import {
  CODE_ROUNDS,
  MAX_ANSWER_CHARS,
  MAX_CODE_CHARS,
  MAX_FOLLOWUPS,
  MAX_PRACTICE_CALLS,
  roundLabel,
  type AnswerFeedback,
  type AnswerLevel,
  type BankQuestion,
  type CodeAttempt,
  type InterviewContext,
  type InterviewReply,
  type InterviewRequest,
  type InterviewSession,
  type NewCard,
  type ProblemLevel,
  type RoundKind,
  type ScoreBand,
  type SessionConfig,
  type SessionSummary,
  type SessionTurn,
} from "./types";
// ---------- Shapes ----------
/** Rounds the setup screen offers. */
export const SETUP_ROUNDS: RoundKind[] = ["coding", "sql", "debugging", "design", "behavioral", "screen", "case", "portfolio"];
/** Questions in one "round" when the session is counted in rounds. */
const ROUND_LEN: Partial<Record<RoundKind, number>> = { screen: 2, behavioral: 3, coding: 1, sql: 2, debugging: 1, design: 1, case: 1, portfolio: 2 };
/** Languages whose code runs in the browser; the rest are discussed only. */
const RUNNABLE_LANGS = ["python", "typescript"] as const;
const MIN_COUNT = 1;
const MAX_COUNT = 15;
const LEVELS = ["easy", "medium", "hard"] as const;
const PROFILE_LEVEL: Record<NonNullable<InterviewContext["level"]>, number> = { freshman: 0, sophomore: 0, junior: 1, senior: 2, grad: 2, new_grad: 2 };
export interface Slot {
  round: RoundKind;
  /** Which round (block) this question belongs to, 0-based. */
  block: number;
  /** Verbatim question typed by the user. */
  custom?: string;
}
export interface PlanItem {
  id: string;
  slot: number;
  round: RoundKind;
  /** code/sql/debug run in the browser (a panel); text is a textarea. */
  kind: "text" | "code" | "sql" | "debug";
  /** Empty = still to be written by the model (source "ai"). */
  question: string;
  /** Bank id, "custom", "app", "company value" or "ai". */
  source: string;
  title?: string;
  url?: string;
  difficulty?: string;
  tags?: string[];
  problemId?: string;
  note?: string;
}
interface FollowUp {
  question: string;
  answer: string | null;
  note?: string;
}
export interface Current {
  draft?: string;
  item: PlanItem;
  startedAt: number;
  answer: string | null;
  code: CodeAttempt | null;
  hints: string[];
  /** Runnable items: the session the code panel edits. */
  inner: InterviewSession | null;
  feedback: AnswerFeedback | null;
  level: AnswerLevel | null;
  followUps: FollowUp[];
  /** Answers (main + follow-ups) already reviewed or deliberately left unreviewed. */
  reviewed: number;
}
export interface PracticeState {
  v: 1;
  /** Set on sessions created after model-written rating claims were removed. */
  grounded?: true;
  /** Older active state has had unverified model text removed once. */
  legacySanitized?: true;
  id: string;
  seed: number;
  createdAt: number;
  updatedAt: number;
  config: SessionConfig;
  context: InterviewContext;
  /** Company values from cited official pages (seed the behavioral questions). */
  values: string[];
  slots: Slot[];
  /** Adaptive level for "mixed": 0 easy, 1 medium, 2 hard. */
  level: number;
  turns: SessionTurn[];
  activeQuestion: Current | null;
  /** Model calls used (reviews, hints, written questions). */
  calls: number;
  status: "active" | "done";
  endedEarly: boolean;
  endedAt: number | null;
}
type Awaiting = "question" | "answer" | "review" | "followup" | "next" | "done";
export function defaultConfig(over: Partial<SessionConfig> = {}): SessionConfig {
  return { rounds: ["coding", "behavioral", "sql"], topics: [], customQuestions: [], difficulty: "mixed", language: "python", limit: { kind: "questions", count: 5 }, ...over };
}
const clampCount = (n: number) => Math.min(MAX_COUNT, Math.max(MIN_COUNT, Math.floor(Number.isFinite(n) ? n : 5)));
// ---------- Plan ----------
/** Deterministic random in [0, 1). */
function rng(seed: number): () => number {
  let a = (seed >>> 0) || 1;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const cleanCustoms = (c: SessionConfig) => [...new Set(c.customQuestions.filter((q) => q.trim()).map((q) => q.slice(0, 400)))];
/**
 * One slot per question. Custom questions go first, verbatim (in rounds mode they form the first round).
 * Questions mode: round-robin over the chosen rounds until N. Rounds mode: N rounds of ROUND_LEN questions each.
 */
export function buildSlots(config: SessionConfig): Slot[] {
  const rounds = config.rounds.length ? config.rounds : (["behavioral"] as RoundKind[]);
  const customs = cleanCustoms(config);
  const n = clampCount(config.limit.count);
  const slots: Slot[] = [];
  if (config.limit.kind === "questions") {
    customs.slice(0, n).forEach((custom) => slots.push({ round: "screen", block: 0, custom }));
    for (let i = 0; slots.length < n; i++) slots.push({ round: rounds[i % rounds.length], block: slots.length });
    return slots;
  }
  let block = 0;
  if (customs.length) {
    customs.forEach((custom) => slots.push({ round: "screen", block: 0, custom }));
    block = 1;
  }
  for (let i = 0; block < n; i++, block++) {
    const round = rounds[i % rounds.length];
    for (let k = 0; k < (ROUND_LEN[round] ?? 1); k++) slots.push({ round, block });
  }
  return slots;
}
export const totalBlocks = (s: PracticeState): number => (s.slots.length ? s.slots[s.slots.length - 1].block + 1 : 0);
const usedKeys = (s: PracticeState): Set<string> => {
  const used = new Set<string>(s.turns.map((t) => t.source + "|" + t.question));
  s.turns.forEach((t) => used.add(t.question));
  if (s.activeQuestion) used.add(s.activeQuestion.item.question);
  return used;
};
const usedIds = (s: PracticeState): Set<string> => new Set([...s.turns.flatMap((t) => [t.source, t.problemId ?? "", t.code?.problemId ?? ""]), ...(s.activeQuestion ? [s.activeQuestion.item.source, s.activeQuestion.item.problemId ?? ""] : [])]);
function difficultyFor(s: PracticeState): "easy" | "medium" | "hard" {
  return s.config.difficulty === "mixed" ? LEVELS[Math.min(2, Math.max(0, s.level))] : s.config.difficulty;
}
const practiceLevel = (s: PracticeState) => LEVELS.indexOf(difficultyFor(s));
/** Runnable difficulties to try, best first, for easy (0), medium (1) and hard (2). */
const TIERS: ProblemLevel[][][] = [
  [["warmup", "easy"], ["medium"], ["hard"]],
  [["medium"], ["easy"], ["warmup"], ["hard"]],
  [["hard"], ["medium"], ["easy"], ["warmup"]],
];
const DIFFICULTY_LABEL: Record<ProblemLevel, string> = { warmup: "Warm-up", easy: "Easy", medium: "Medium", hard: "Hard" };
interface Runnable { id: string; title: string; prompt: string; difficulty: ProblemLevel; topics: string[] }
/** The closest unused runnable problems. `exact` = they honor the chosen filters (mixed difficulty may step down). */
function runnablePool<T extends Runnable>(items: T[], used: ReadonlySet<string>, s: PracticeState): { items: T[]; exact: boolean; otherLevel: boolean; otherTopic: boolean } {
  const open = items.filter((item) => !used.has(item.id));
  const topics = s.config.topics.map((t) => t.toLowerCase());
  const onTopic = topics.length ? open.filter((item) => item.topics.some((t) => topics.includes(t))) : open;
  for (const list of [onTopic, open]) {
    for (const [i, tier] of TIERS[practiceLevel(s)].entries()) {
      const hit = list.filter((item) => tier.includes(item.difficulty));
      const otherTopic = list !== onTopic;
      if (hit.length) return { items: hit, exact: !otherTopic && (s.config.difficulty === "mixed" || i === 0), otherLevel: i > 0, otherTopic };
    }
  }
  return { items: [], exact: false, otherLevel: false, otherTopic: false };
}
/** Says where the exercise comes from and, when a filter could not be honored, what was substituted. */
function runnableNote(s: PracticeState, p: Runnable, pool: { otherLevel: boolean; otherTopic: boolean }): string {
  const level = LEVELS[practiceLevel(s)];
  return [
    `Made-up runnable exercise selected for ${level} practice; it is not claimed to come from ${s.config.company ?? s.context.company ?? "an employer"}.`,
    pool.otherLevel ? `No unused ${level} runnable exercise was available, so this one is ${p.difficulty}.` : "",
    pool.otherTopic ? "No unused runnable exercise matched your topics, so this one is a different topic." : "",
  ].filter(Boolean).join(" ");
}
/** Bank selection keeps the user's filters while they match; otherwise it falls back to the closest pool and says so in `note`. */
function pickBank(s: PracticeState, bank: BankQuestion[], rand: () => number): { q: BankQuestion; note?: string } | null {
  const roleText = (s.config.role ?? s.context.role ?? "").toLowerCase();
  const role: BankRole | null = /front.?end/.test(roleText) ? "frontend" : /back.?end/.test(roleText) ? "backend" : /machine|\bml\b/.test(roleText) ? "ml" : /data|analyst/.test(roleText) ? "data" : null;
  const filter: BankFilter = { role, company: s.config.company ?? s.context.company, topics: s.config.topics, difficulty: difficultyFor(s) };
  return pickFromBank(bank, filter, usedIds(s), rand, !!s.config.mostAsked);
}
const bankItem = (slot: number, q: BankQuestion, note?: string): PlanItem => ({
  id: `${slot}-${q.id}`,
  slot,
  round: "coding",
  kind: "text",
  question: `${q.title} (${q.difficulty}). Explain your approach, the time and space complexity, and the edge cases. Write the code if you can.`,
  source: q.id,
  title: q.title,
  url: q.url,
  difficulty: q.difficulty,
  tags: q.tags,
  ...(note ? { note } : {}),
});
/** Builds the item for slot `i`. Never repeats a question already asked in this session. */
function makeItem(s: PracticeState, i: number, bank: BankQuestion[]): PlanItem {
  const slot = s.slots[i];
  const rand = rng(s.seed + i * 7919);
  const ids = usedIds(s);
  const mk = (over: Partial<PlanItem> & Pick<PlanItem, "kind" | "question" | "source">): PlanItem => ({ id: `${i}-${over.problemId ?? over.source}`, slot: i, round: slot.round, ...over });
  if (slot.custom) return mk({ kind: "text", question: slot.custom, source: "custom", id: `${i}-custom` });
  const runs = (RUNNABLE_LANGS as readonly string[]).includes(s.config.language);
  const own = <T extends Runnable>(kind: "code" | "sql" | "debug", pool: ReturnType<typeof runnablePool<T>>) => {
    const p = pool.items[Math.floor(rand() * pool.items.length)];
    return mk({ kind, question: p.prompt, source: "app", title: p.title, problemId: p.id, difficulty: DIFFICULTY_LABEL[p.difficulty], tags: p.topics, note: runnableNote(s, p, pool) });
  };
  if (slot.round === "coding") {
    const nth = s.turns.filter((t) => t.round === "coding").length + (s.activeQuestion?.item.round === "coding" ? 1 : 0);
    // Ours are not from any company, so for a company or "most asked" the bank goes first.
    const bankFirst = !!(s.config.company || s.context.company || s.config.mostAsked);
    const pool = runnablePool(PROBLEMS, ids, s);
    if (runs && pool.exact && nth % 2 === (bankFirst ? 1 : 0)) return own("code", pool);
    const b = pickBank(s, bank, rand);
    if (b) return bankItem(i, b.q, b.note);
    if (runs && pool.items.length) return own("code", pool);
  } else if (slot.round === "sql") {
    const pool = runnablePool(SQL_PROBLEMS, ids, s);
    if (pool.items.length) return own("sql", pool);
    return mk({ kind: "text", question: `SQL discussion ${i + 1}: How would you check a query for duplicate rows, missing values and performance on a larger data set?`, source: "app", note: "All runnable SQL exercises have been used. Discuss this one in text." });
  } else if (slot.round === "debugging") {
    const pool = runnablePool(DEBUG_PROBLEMS, ids, s);
    if (pool.items.length) return own("debug", pool);
    return mk({ kind: "text", question: `Debugging discussion ${i + 1}: Describe how you would reproduce an intermittent bug, isolate its cause and verify the fix.`, source: "app", note: "All runnable debugging exercises have been used. Discuss this one in text." });
  } else {
    const asked = usedKeys(s);
    const pool = textPool(slot.round, { values: s.values, company: s.context.company, role: s.context.role, description: s.context.description, level: s.context.level, preset: s.context.preset });
    const fresh = (xs: typeof pool.ordered) => xs.filter((o) => !asked.has(o.text));
    const first = fresh(pool.ordered)[0] ?? (() => { const r = fresh(pool.shuffled); return r.length ? r[Math.floor(rand() * r.length)] : null; })();
    if (first) return mk({ kind: "text", question: first.text, source: first.source, id: `${i}-${slot.round}` });
  }
  // Pool exhausted (or no bank): the model writes this one.
  return mk({ kind: "text", question: "", source: "unavailable", id: `${i}-unavailable`, note: "Every question the bank has for this mix has been used. Skip this slot or end the session, then start a new one." });
}
// ---------- Lifecycle ----------
function startCurrent(s: PracticeState, i: number, bank: BankQuestion[], now: number): PracticeState {
  const item = makeItem(s, i, bank);
  const inner: InterviewSession | null =
    item.kind === "text"
      ? null
      : {
          id: item.id,
          round: item.kind === "code" ? "coding" : item.kind === "sql" ? "sql" : "debugging",
          context: s.context,
          turns: [],
          pending: item.question,
          used: 0,
          seed: s.seed,
          problemId: item.problemId ?? null,
          code: null,
          hints: [],
          feedback: null,
          status: "active",
          createdAt: now,
          updatedAt: now,
        };
  return { ...s, activeQuestion: { item, startedAt: now, answer: null, code: null, hints: [], inner, feedback: null, level: null, followUps: [], reviewed: 0 }, updatedAt: now };
}
export function newPractice(config: SessionConfig, context: InterviewContext, opts: { id: string; now: number; seed: number; values?: string[] }, bank: BankQuestion[]): PracticeState {
  const cfg: SessionConfig = { ...config, limit: { kind: config.limit.kind, count: clampCount(config.limit.count) } };
  const s: PracticeState = {
    v: 1,
    grounded: true,
    id: opts.id,
    seed: opts.seed,
    createdAt: opts.now,
    updatedAt: opts.now,
    config: cfg,
    context,
    values: (opts.values ?? []).slice(0, 6),
    slots: buildSlots(cfg),
    level: (context.level && PROFILE_LEVEL[context.level]) ?? 1, // a saved profile may hold a level we no longer offer
    turns: [],
    activeQuestion: null,
    calls: 0,
    status: "active",
    endedEarly: false,
    endedAt: null,
  };
  return startCurrent(s, 0, bank, opts.now);
}
/** What the screen should do next. */
export function awaiting(s: PracticeState): Awaiting {
  const c = s.activeQuestion;
  if (s.status === "done" || !c) return "done";
  if (!c.item.question) return "question";
  if (c.answer === null) return "answer";
  if (c.followUps.some((f) => f.answer === null)) return "followup";
  if (c.reviewed < 1 + c.followUps.length) return "review";
  return "next";
}
export const canCallModel = (s: PracticeState): boolean => s.calls < MAX_PRACTICE_CALLS;
export const followUpsLeft = (c: Current): number => Math.max(0, MAX_FOLLOWUPS - c.followUps.length);
/** Saves the typed answer (and the last submitted code, for runnable items). */
export function submitAnswer(s: PracticeState, answer: string, now: number, code: CodeAttempt | null = null): PracticeState {
  const c = s.activeQuestion;
  const text = answer.trim().slice(0, MAX_ANSWER_CHARS + MAX_CODE_CHARS);
  if (!c || !text || c.answer !== null) return s;
  return { ...s, updatedAt: now, activeQuestion: { ...c, draft: "", answer: text, code: code ?? c.code } };
}
/** Runnable panels edit `inner`; keep our copy of its code and hints in step. */
export function syncInner(s: PracticeState, inner: InterviewSession, now: number): PracticeState {
  const c = s.activeQuestion;
  if (!c || !c.inner || c.inner.id !== inner.id) return s;
  const hints = inner.hints;
  return { ...s, updatedAt: now, activeQuestion: { ...c, inner, code: inner.code, hints } };
}
/** The runnable panel pressed "Finish": its approach + code become the answer. */
export function finishRunnable(s: PracticeState, inner: InterviewSession, now: number): PracticeState {
  const synced = syncInner(s, inner, now);
  const answer = inner.turns[0]?.answer ?? "";
  return submitAnswer(synced, answer, now, inner.code);
}
export function answerFollowUp(s: PracticeState, answer: string, now: number): PracticeState {
  const c = s.activeQuestion;
  const text = answer.trim().slice(0, MAX_ANSWER_CHARS);
  if (!c || !text) return s;
  const i = c.followUps.findIndex((f) => f.answer === null);
  if (i < 0) return s;
  const followUps = c.followUps.map((f, k) => (k === i ? { ...f, answer: text } : f));
  return { ...s, updatedAt: now, activeQuestion: { ...c, draft: "", followUps } };
}
/** The /api/interview body for the review (or hint) of the current question. Null when there is nothing to review. */
export function buildReviewRequest(s: PracticeState, ask: "review" | "hint"): InterviewRequest | null {
  const c = s.activeQuestion;
  if (!c) return null;
  const turns = [
    { question: c.item.question, answer: c.answer ?? "" },
    ...c.followUps.filter((f) => f.answer !== null).map((f) => ({ question: f.question, answer: f.answer ?? "" })),
  ];
  const round = c.item.round;
  // Bank questions are named, never quoted: the model knows the public problem by title.
  const problem = c.item.url ? `${c.item.title} (LeetCode, ${c.item.difficulty}; topics: ${(c.item.tags ?? []).join(", ")})` : c.item.question.slice(0, 2000);
  return {
    ask,
    round,
    context: s.context,
    turns: ask === "hint" ? [] : turns.map((t) => ({ question: t.question.slice(0, 400), answer: t.answer.slice(0, MAX_ANSWER_CHARS) })),
    used: s.calls,
    code: CODE_ROUNDS.includes(round) && c.code ? { ...c.code, code: c.code.code.slice(0, MAX_CODE_CHARS) } : null,
    problem: CODE_ROUNDS.includes(round) ? problem : null,
    practice: true,
    ...(ask === "review" ? { followUpsLeft: followUpsLeft(c) } : { hintLevel: nextHintLevel(c.hints.length) }),
  };
}
/** Applies a successful review: feedback for the newest answer, maybe a follow-up question. */
export function applyReview(s: PracticeState, reply: InterviewReply, now: number): PracticeState {
  const c = s.activeQuestion;
  const next = { ...s, calls: s.calls + 1, updatedAt: now };
  if (!c || !reply.feedback) return next;
  const answered = 1 + c.followUps.filter((f) => f.answer !== null).length;
  const item = reply.feedback.items[reply.feedback.items.length - 1];
  const fb: AnswerFeedback | null = item ? { ...item, index: answered - 1 } : null;
  const followUps = [...c.followUps];
  if (answered > 1 && fb) {
    const k = answered - 2;
    followUps[k] = { ...followUps[k], note: [fb.strength, fb.improve].filter(Boolean).join(" ") };
  }
  const raw = typeof reply.followUp === "string" ? reply.followUp.trim().slice(0, 400) : "";
  // A follow-up must fit the question type; "ten times the scale" is swapped for one from that type's own pool.
  const q = raw ? fitFollowUp(questionType(c.item), raw, c.item.id + followUps.length, [...followUps.map((f) => f.question), c.item.question]) : "";
  if (q && q !== c.item.question && !s.turns.some((t) => t.question === q) && followUpsLeft(c) > 0 && !followUps.some((f) => f.answer === null) && !followUps.some((f) => f.question === q)) followUps.push({ question: q, answer: null });
  return {
    ...next,
    activeQuestion: { ...c, feedback: answered === 1 && fb ? fb : c.feedback, level: reply.level ?? c.level, followUps, reviewed: answered },
  };
}
/** Leaves the newest answer without model feedback (call failed or the cap is hit) so the session can go on. */
export function skipReview(s: PracticeState, now: number): PracticeState {
  const c = s.activeQuestion;
  if (!c) return s;
  return { ...s, updatedAt: now, activeQuestion: { ...c, reviewed: 1 + c.followUps.filter((f) => f.answer !== null).length } };
}
/** No model feedback (call failed or budget spent): code-built, type-specific feedback so the session still says something true. */
export function applyLocalReview(s: PracticeState, now: number): PracticeState {
  const c = s.activeQuestion;
  if (!c) return s;
  const answered = 1 + c.followUps.filter((f) => f.answer !== null).length;
  if (answered > 1) return skipReview(s, now); // follow-up answers are noted by the model only
  const { feedback, level } = localReview(c);
  return { ...s, updatedAt: now, activeQuestion: { ...c, feedback: { ...feedback, index: 0 }, level: c.level ?? level, reviewed: answered } };
}
/** A hint (runnable items keep theirs in inner.hints). Counts one AI call; restore `calls` for a written hint. */
export function addHint(s: PracticeState, text: string, now: number): PracticeState {
  const c = s.activeQuestion;
  const next = { ...s, calls: s.calls + 1, updatedAt: now };
  if (!c || !text.trim() || c.hints.length >= MAX_HINTS) return next;
  return { ...next, activeQuestion: { ...c, hints: [...c.hints, text.trim().slice(0, 300)] } };
}
// ---------- Advancing ----------
/** Only runnable checks establish an answer level. */
export function outcomeOf(c: Current): AnswerLevel | null {
  if (c.code && c.code.total > 0) {
    const r = c.code.passed / c.code.total;
    if (r >= 1) return c.level === "weak" ? "ok" : "strong";
    if (r < 0.5) return "weak";
    return "ok";
  }
  return null;
}
function finalize(s: PracticeState, now: number, skipped: boolean): SessionTurn | null {
  const c = s.activeQuestion;
  if (!c) return null;
  const answered = c.followUps.filter((f) => f.answer !== null);
  const level = skipped ? null : outcomeOf(c);
  return {
    round: c.item.round,
    question: c.item.question,
    source: c.item.source,
    answer: skipped ? "" : (c.answer ?? ""),
    ...(c.code ? { code: c.code } : {}),
    ...(c.inner?.stats ? { stats: c.inner.stats } : {}),
    hintsUsed: c.hints.length,
    skipped,
    ...(c.feedback ? { feedback: c.feedback } : {}),
    ...(c.item.problemId ? { problemId: c.item.problemId } : {}),
    ...(c.item.title ? { title: c.item.title } : {}),
    ...(c.item.url ? { url: c.item.url } : {}),
    ...(c.item.difficulty ? { difficulty: c.item.difficulty } : {}),
    ...(c.item.tags ? { tags: c.item.tags } : {}),
    ...(level ? { level } : {}),
    ...(answered.length ? { followUps: answered.map((f) => ({ question: f.question, answer: f.answer ?? "", ...(f.note ? { note: f.note } : {}) })) } : {}),
    startedAt: c.startedAt,
    endedAt: now,
  };
}
function moveOn(s: PracticeState, turn: SessionTurn, bank: BankQuestion[], now: number): PracticeState {
  let level = s.level;
  if (!turn.skipped && s.config.difficulty === "mixed") level = Math.min(2, Math.max(0, level + (turn.level === "strong" ? 1 : turn.level === "weak" ? -1 : 0)));
  else if (turn.skipped) level = Math.max(0, level - 1);
  const turns = [...s.turns, turn];
  const base: PracticeState = { ...s, turns, level, activeQuestion: null, updatedAt: now };
  if (turns.length >= s.slots.length) return { ...base, status: "done", endedAt: now };
  return startCurrent(base, turns.length, bank, now);
}
/** Done with this question: store it and open the next, or finish the session after the last slot. */
export function advance(s: PracticeState, bank: BankQuestion[], now: number): PracticeState {
  const t = s.status === "active" ? finalize(s, now, false) : null;
  return t && awaiting(s) === "next" ? moveOn(s, t, bank, now) : s;
}
export function skip(s: PracticeState, bank: BankQuestion[], now: number): PracticeState {
  const t = s.status === "active" ? finalize(s, now, true) : null;
  return t ? moveOn(s, t, bank, now) : s;
}
/** "End session": keeps an answered current question, drops an unanswered one, goes to the summary. */
export function endEarly(s: PracticeState, now: number): PracticeState {
  if (s.status === "done") return s;
  const t = s.activeQuestion && s.activeQuestion.answer !== null ? finalize(s, now, false) : null;
  return { ...s, turns: t ? [...s.turns, t] : s.turns, activeQuestion: null, status: "done", endedEarly: true, endedAt: now, updatedAt: now };
}
// ---------- Progress ----------
interface Progress {
  /** 1-based question number being worked on (or the total when done). */
  question: number;
  questions: number;
  /** 1-based round (block) number and the total rounds. */
  round: number;
  rounds: number;
  label: string;
  /** 0..1 of questions finished. */
  fraction: number;
  /** One flag per question: finished, current, or ahead. */
  segments: ("done" | "current" | "todo")[];
}
export function progress(s: PracticeState): Progress {
  const questions = s.slots.length;
  const finished = s.turns.length;
  const idx = Math.min(finished, questions - 1);
  const slot = s.slots[idx];
  return {
    question: s.status === "done" ? finished : idx + 1,
    questions,
    round: (slot?.block ?? 0) + 1,
    rounds: totalBlocks(s),
    label: s.activeQuestion ? (s.activeQuestion.item.source === "custom" ? "Your question" : roundLabel(s.activeQuestion.item.round)) : "Done",
    fraction: questions ? finished / questions : 1,
    segments: s.slots.map((_, i) => (i < finished ? "done" : i === finished && s.status === "active" ? "current" : "todo")),
  };
}
// ---------- Summary ----------
const BAND_ORDER: ScoreBand[] = ["Strong", "Solid", "Developing", "Not yet"];
const SUMMARY_ORDER = [...BAND_ORDER, "Not scored"];
function innerFor(round: RoundKind, turns: SessionTurn[]): InterviewSession {
  const last = [...turns].reverse().find((t) => t.code);
  return {
    id: "summary",
    plannedQuestions: turns.length,
    round,
    context: { company: null, role: null, description: null, resume: null, field: null },
    turns: turns.map((t) => ({ question: t.question, answer: t.answer })),
    pending: null,
    used: 0,
    seed: 0,
    problemId: last?.code?.problemId ?? null,
    code: last?.code ? { ...last.code, passed: turns.reduce((n, t) => n + (t.code?.passed ?? 0), 0), total: turns.reduce((n, t) => n + (t.code?.total ?? 0), 0) } : null,
    stats: { runsBeforeSubmit: turns.reduce((n, t) => n + (t.stats?.runsBeforeSubmit ?? 0), 0), submits: turns.reduce((n, t) => n + (t.stats?.submits ?? 0), 0), firstSubmitAt: turns.find((t) => t.stats?.firstSubmitAt)?.stats?.firstSubmitAt ?? null },
    hints: turns.flatMap((t) => Array.from({ length: t.hintsUsed }, () => "hint")),
    workedExamples: turns.filter((t) => t.hintsUsed >= MAX_HINTS).length,
    feedback: { summary: "", items: turns.flatMap((t, i) => (t.feedback ? [{ ...t.feedback, index: i }] : [])) },
    status: "done",
    createdAt: turns[0]?.startedAt ?? 0,
    updatedAt: turns[turns.length - 1]?.endedAt ?? 0,
  };
}
function sessionCard(round: RoundKind, turns: SessionTurn[]) {
  const inner = innerFor(round, turns);
  if (round === "sql" && inner.code) {
    const card = buildScorecard({ ...inner, round: "coding", turns: inner.turns.map((t) => ({ ...t, answer: t.answer.replace("\n\nQuery:\n", "\n\nCode:\n") })) });
    if (!card) return null;
    const matched = inner.code.passed >= inner.code.total;
    // The coding card's tips talk about hidden tests and O(n); say them in query terms.
    const axes = card.axes.map((a) => a.id === "coding" ? { ...a, label: "Query correctness", evidence: [matched ? "Result matched the expected rows" : "Result did not match the expected rows"] } : a);
    const nextDrill = !matched ? "Compare your query result with the expected rows; check joins, NULLs and duplicate rows."
      : card.nextDrill?.includes("time complexity") ? "Write your plan in two or three sentences (tables, joins, filters, grouping) before the query."
      : card.nextDrill;
    return { ...card, axes, ...(nextDrill ? { nextDrill } : {}) };
  }
  return buildScorecard(inner);
}
/** Discussion answers are recorded without a quality grade; runnable rounds use checked results. */
function roundBand(round: RoundKind, turns: SessionTurn[]): { band: ScoreBand | "Not scored"; note: string } {
  const answered = turns.filter((t) => !t.skipped);
  if (!CODE_ROUNDS.includes(round)) {
    const note = answered.map((t) => t.feedback?.improve).find(Boolean);
    // Behavioral: band from how many STAR parts the AI found in each answer; no STAR result means the AI never answered.
    const parts = answered.flatMap((t) => { const st = round === "behavioral" ? t.feedback?.star : null; return st ? [[st.situation, st.task, st.action, st.result].filter(Boolean).length] : []; });
    if (!parts.length) return { band: "Not scored", note: note ?? (answered.length ? "Feedback unavailable - AI was offline." : "Every question was skipped.") };
    const mean = parts.reduce((a, b) => a + b, 0) / parts.length;
    return { band: mean >= 3.5 ? "Strong" : mean >= 2.5 ? "Solid" : mean >= 1.5 ? "Developing" : "Not yet", note: note ?? "Say what you did and the result, with a number." };
  }
  if (!turns.some((t) => (t.code?.total ?? 0) > 0)) return { band: "Not scored", note: "No runnable test result was recorded." };
  if (!answered.length) return { band: "Not yet", note: "Every question was skipped." };
  const card = sessionCard(round, turns);
  let band: ScoreBand;
  if (card && card.axes.length) {
    const mean = card.axes.reduce((a, x) => a + BAND_ORDER.indexOf(x.band), 0) / card.axes.length;
    band = BAND_ORDER[Math.min(3, Math.round(mean))];
  } else band = "Not yet";
  const note = card?.nextDrill ?? answered.map((t) => t.feedback?.improve).find(Boolean) ?? "";
  return { band, note };
}
export function buildSummary(s: PracticeState): SessionSummary {
  const rounds = [...new Set(s.turns.map((t) => t.round))];
  const per = rounds.map((round) => { const turns = s.turns.filter((t) => t.round === round); return { round, ...roundBand(round, turns), axes: CODE_ROUNDS.includes(round) && turns.some((t) => (t.code?.total ?? 0) > 0) ? sessionCard(round, turns)?.axes ?? [] : [] }; });
  const weakTags = new Map<string, number>();
  s.turns.filter((t) => t.level === "weak").forEach((t) => (t.tags ?? []).forEach((g) => weakTags.set(g, (weakTags.get(g) ?? 0) + 1)));
  const next: string[] = [];
  [...per].sort((a, b) => SUMMARY_ORDER.indexOf(b.band) - SUMMARY_ORDER.indexOf(a.band)).forEach((r) => {
    if (r.band !== "Strong" && r.note && next.length < 3 && !next.includes(r.note)) next.push(r.note);
  });
  [...weakTags].sort((a, b) => b[1] - a[1]).slice(0, 2).forEach(([g]) => next.length < 3 && next.push(`Do two more ${g} problems and say the complexity out loud.`));
  const skipped = s.turns.filter((t) => t.skipped).length;
  if (skipped && next.length < 3) next.push(`Come back to the ${skipped} ${skipped === 1 ? "question" : "questions"} you skipped.`);
  for (const t of s.turns) if (next.length < 3 && t.feedback?.improve && !next.includes(t.feedback.improve)) next.push(t.feedback.improve);
  if (!next.length) next.push("Try a harder level or another company's questions.");
  const strengths = [...new Set(s.turns
    .filter((t) => !t.skipped && t.code?.total && t.feedback?.strength && t.level !== "weak")
    .map((t) => t.feedback?.strength ?? ""))].slice(0, 3);
  return {
    grounded: s.grounded,
    config: s.config,
    turns: s.turns,
    answered: s.turns.filter((t) => !t.skipped).length,
    skipped,
    rounds: per,
    next: next.slice(0, 3),
    strengths,
    endedEarly: s.endedEarly,
    durationMs: Math.max(0, (s.endedAt ?? s.updatedAt) - s.createdAt),
  };
}
/** A new session config aimed at what went worst: weak topics and the weakest rounds. */
export function practiceAgain(summary: SessionSummary): SessionConfig {
  const weakTopics = [...new Set(summary.turns.filter((t) => t.level === "weak" || t.skipped).flatMap((t) => t.tags ?? []))].slice(0, 4);
  const worst = [...summary.rounds].sort((a, b) => SUMMARY_ORDER.indexOf(b.band) - SUMMARY_ORDER.indexOf(a.band)).map((r) => r.round);
  const rounds = (worst.length ? worst.filter((r) => SETUP_ROUNDS.includes(r)).slice(0, 3) : summary.config.rounds) as RoundKind[];
  return { ...summary.config, rounds: rounds.length ? rounds : summary.config.rounds, topics: weakTopics, customQuestions: [], limit: { kind: "questions", count: 5 } };
}
// ---------- Storage (this browser only) ----------
const MAX_HISTORY = 20;
export interface HistoryEntry {
  id: string;
  finishedAt: number;
  company: string | null;
  role?: string | null;
  summary: SessionSummary;
}
const LEGACY_QUESTION = "Describe a decision you made and how you checked the result.";
const LEGACY_HINT = "An earlier AI hint is hidden; use the question and your own work.";
function hideLegacyFeedback(s: PracticeState): PracticeState {
  const c = s.activeQuestion!;
  const followUp = (i: number) => `Follow-up ${i + 1}: What would you check or change next?`;
  return {
    ...s,
    legacySanitized: true,
    turns: s.turns.map((t) => ({ ...t, question: t.source === "ai" ? LEGACY_QUESTION : t.question, feedback: undefined, level: undefined,
      followUps: t.followUps?.map((f, i) => ({ question: followUp(i), answer: f.answer })) })),
    activeQuestion: {
      ...c,
      item: c.item.source === "ai" ? { ...c.item, question: LEGACY_QUESTION, note: undefined } : c.item,
      feedback: null, level: null, reviewed: 0,
      followUps: c.followUps.map((f, i) => ({ question: followUp(i), answer: f.answer })),
      hints: c.hints.map(() => LEGACY_HINT),
      inner: c.inner ? { ...c.inner, feedback: null, hints: c.inner.hints.map(() => LEGACY_HINT) } : null,
    },
  };
}
/** A saved active session, or null when missing, finished or damaged. */
export function loadActive(): PracticeState | null {
  const v = readKey<unknown>(KEYS.practiceActive);
  if (!isRec(v) || v.v !== 1 || v.status !== "active" || !Array.isArray(v.slots) || !Array.isArray(v.turns) || !isRec(v.config) || !isRec(v.context)) return null;
  const finite = (n: unknown) => typeof n === "number" && Number.isFinite(n);
  const strings = (xs: unknown) => Array.isArray(xs) && xs.every((x) => typeof x === "string");
  if (typeof v.id !== "string" || !finite(v.calls) || !finite(v.seed) || !finite(v.createdAt) || !finite(v.updatedAt) || !finite(v.level)) return null;
  if (!strings(v.values) || !strings(v.config.rounds) || !strings(v.config.topics) || !strings(v.config.customQuestions) || !isRec(v.config.limit) || !finite(v.config.limit.count)) return null;
  if (!v.slots.length || v.turns.length >= v.slots.length || !v.slots.every((x) => isRec(x) && SETUP_ROUNDS.includes(x.round as RoundKind) && finite(x.block))) return null;
  if (!v.turns.every((t) => isRec(t) && typeof t.question === "string" && typeof t.answer === "string" && finite(t.hintsUsed))) return null;
  const c = v.activeQuestion;
  if (!isRec(c) || !isRec(c.item) || typeof c.item.question !== "string" || !SETUP_ROUNDS.includes(c.item.round as RoundKind) || !["text", "code", "sql", "debug"].includes(c.item.kind as string)) return null;
  if (!Array.isArray(c.followUps) || c.followUps.length > MAX_FOLLOWUPS || !c.followUps.every((f) => isRec(f) && typeof f.question === "string" && (f.answer === null || typeof f.answer === "string"))) return null;
  if (!strings(c.hints) || !finite(c.reviewed) || (c.answer !== null && typeof c.answer !== "string") || (c.inner !== null && (!isRec(c.inner) || !Array.isArray(c.inner.turns) || !strings(c.inner.hints)))) return null;
  const state = v as unknown as PracticeState;
  return state.grounded || state.legacySanitized ? state : hideLegacyFeedback(state);
}
export const saveActive = (s: PracticeState): void => writeKey(KEYS.practiceActive, s);
export const clearActive = (): void => writeKey(KEYS.practiceActive, null);
export function loadHistory(): HistoryEntry[] {
  const v = readKey<unknown>(KEYS.practiceHistory);
  return Array.isArray(v) ? (v.filter((e) => isRec(e) && typeof e.id === "string" && isRec(e.summary) && Array.isArray(e.summary.turns) && Array.isArray(e.summary.rounds) && Array.isArray(e.summary.next) && typeof e.finishedAt === "number") as unknown as HistoryEntry[]).slice(0, MAX_HISTORY) : [];
}
export function saveToHistory(s: PracticeState): HistoryEntry {
  const entry: HistoryEntry = { id: s.id, finishedAt: s.endedAt ?? s.updatedAt, company: s.context.company, role: s.context.role, summary: buildSummary(s) };
  writeKey(KEYS.practiceHistory, [entry, ...loadHistory().filter((e) => e.id !== s.id)].slice(0, MAX_HISTORY));
  return entry;
}
// ---------- Hand-offs to the other tools ----------
/** Only runnable rounds contribute to the overall quality band. */
export function overallBand(summary: SessionSummary): ScoreBand | "Not scored" {
  if (!summary.grounded) return "Not scored";
  const r = summary.rounds.filter((x) => CODE_ROUNDS.includes(x.round) && x.band !== "Not scored" && summary.turns.some((t) => t.round === x.round && (t.code?.total ?? 0) > 0));
  return r.length ? BAND_ORDER[Math.min(3, Math.round(r.reduce((n, x) => n + SUMMARY_ORDER.indexOf(x.band), 0) / r.length))] : "Not scored";
}
/** What "Add to tracker" saves from a finished session: company, role and how it went (as the card's note). */
export function trackerCardFor(summary: SessionSummary, company: string | null | undefined, role: string | null | undefined): NewCard & { notes: string } {
  const asked = summary.answered + summary.skipped;
  return { company: company?.trim() ?? "", role: role?.trim() ?? "", link: null, risk: null, notes: `Practice: ${overallBand(summary)}, ${summary.answered} of ${asked} answered.` };
}
/** The Home "Continue" row for Practice: an unfinished session first (it resumes), else the newest finished one. Null = nothing to show. */
export function practiceContinue(active: PracticeState | null, history: HistoryEntry[]): { title: string; detail: string; resume: boolean } | null {
  if (active) return { title: active.context.company ? `Practice for ${active.context.company}` : "Practice in progress", detail: `${active.turns.length} of ${active.slots.length} questions done. Resume`, resume: true };
  const last = history[0];
  return last ? { title: last.company ? `Last practice: ${last.company}` : "Last practice", detail: `${overallBand(last.summary)}, finished`, resume: false } : null;
}
