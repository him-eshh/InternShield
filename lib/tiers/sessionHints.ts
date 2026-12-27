// Three-step hint ladder: the idea, the next sub-step, then a small worked example. Pure. Hints never contain code.
import { getProblem } from "./problems";
import type { InterviewRound } from "./types";

export const MAX_HINTS = 3;
export type HintLevel = 1 | 2 | 3;
export const HINT_NOTE = "Hints 1 and 2 are free. Hint 3, a worked example, counts in your scorecard.";
export const nextHintLevel = (given: number): HintLevel => Math.min(MAX_HINTS, given + 1) as HintLevel;

type Steps = [string, string, string];
const BEHAVIORAL: Steps = [
  "Name the situation, your own action, and a measurable result.",
  "Pick one moment and say what you decided, and why, before you describe what happened.",
  "For example: the club sign-up form kept failing, I rebuilt the two confusing fields, and completed sign-ups went from 20 to 35 in a week.",
];
const DISCUSSION: Steps = [
  "State your assumptions, outline your approach, then give one concrete example.",
  "Choose the first decision you would make and name the trade-off behind it.",
  "For example: for a campus event app, assume 500 students, start with one list page and one sign-up form, and say what you would check before adding more.",
];
const FALLBACK: Record<"code" | "sql", Steps> = {
  code: [
    "Name what you need to remember as you go through the input, and pick a structure that holds it.",
    "Handle the first item by hand, then say what changes when the next one arrives.",
    "Take three or four values, write down what you are tracking after each one, and check the empty case too.",
  ],
  sql: [
    "Decide which tables hold the columns you need and what links them.",
    "Build it in order: join the rows, filter them, then group or sort.",
    "Pick one student, find their rows by hand in each table, and write down the result row you expect.",
  ],
};

export const fallbackHint = (kind: "code" | "sql", level: HintLevel): string => FALLBACK[kind][level - 1];

/** A hint that needs no AI call: the written ones for runnable coding, short tips for discussion questions. Null = ask the AI. */
export function localHint(item: { kind: "text" | "code" | "sql" | "debug"; round: InterviewRound; problemId?: string }, level: HintLevel): string | null {
  if (item.kind === "code") return getProblem(item.problemId)?.hints?.[level - 1] ?? null;
  if (item.kind === "text" && item.round !== "coding") return (item.round === "behavioral" ? BEHAVIORAL : DISCUSSION)[level - 1];
  return null;
}

// shortcut: pattern check, not a parser; tighten it if code-shaped hints get through.
const CODE_SIGNS = [
  /```|~~~/,
  /`[^`\n]*[=();{}[\]][^`\n]*`/,
  /\b(?:def|function|class)\s+\w+\s*[(:{]/,
  /\b(?:for|while|if|elif)\s*\(/,
  /\bfor\s+\w+\s+in\s+(?:range\b|\w+\s*:)/,
  /^\s*(?:for|while|if|elif|else)\b.*[:{]\s*$/m,
  /^\s*return\s+[\w.]+(?:\s*[[(+*/-].*)?;?\s*$/m,
  /(?:\+=|-=|===|!==|=>)/,
  /\b\w+\[[^\]]*\]\s*=/,
  /\b(?:const|let|var)\s+\w+\s*=/,
  /\b\w+\.(?:push|append|pop|get|set|add|sort|split|join)\(/,
  /[;{}]\s*$/m,
  /\bselect\s+(?:\*|[\w.]+(?:\s*,\s*[\w.()*]+)*)\s+from\s+\w+/i,
  /\bSELECT\b[\s\S]*\bFROM\b/,
];
export const looksLikeCode = (text: string): boolean => CODE_SIGNS.some((re) => re.test(text));
