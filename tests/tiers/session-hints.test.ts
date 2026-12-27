import { describe, expect, it } from "vitest";
import { PROBLEMS } from "@/lib/tiers/problems";
import { fallbackHint, localHint, looksLikeCode } from "@/lib/tiers/sessionHints";
import { addHint, advance, buildReviewRequest, buildSummary, defaultConfig, newPractice, skipReview, submitAnswer } from "@/lib/tiers/session";

const context = { company: null, role: null, description: null, resume: null, field: "tech" as const };
const sql = () => newPractice(defaultConfig({ rounds: ["sql"], limit: { kind: "questions", count: 1 } }), context, { id: "h", now: 0, seed: 1 }, []);
const HINTS = ["one", "two", "three"];

describe("hint ladder", () => {
  it.each(PROBLEMS.map((p) => [p.id, p] as const))("%s has three short written hints with no code", (_id, p) => {
    expect(p.hints).toHaveLength(3);
    for (const [i, h] of p.hints!.entries()) {
      expect(h.length).toBeLessThanOrEqual(300);
      expect(looksLikeCode(h), h).toBe(false);
      expect(localHint({ kind: "code", round: "coding", problemId: p.id }, (i + 1) as 1 | 2 | 3)).toBe(h);
    }
  });
  it("leaves SQL, debugging and bank questions to the AI, and writes discussion rounds locally", () => {
    expect(localHint({ kind: "sql", round: "sql", problemId: "sql-rank" }, 1)).toBeNull();
    expect(localHint({ kind: "debug", round: "debugging", problemId: "debug-range" }, 1)).toBeNull();
    expect(localHint({ kind: "text", round: "coding" }, 1)).toBeNull();
    const steps = ([1, 2, 3] as const).map((n) => localHint({ kind: "text", round: "behavioral" }, n));
    expect(new Set(steps).size).toBe(3);
  });
  it.each([
    "```js\nx\n```", "def solve(nums):", "for i in range(n):", "if (a > b) swap", "seen[x] = i", "total += x", "const out = []",
    "Use stack.append(x) here", "SELECT name FROM students", "select s.name, c.title from enrollments", "return out[0]", "Try `a[i] == b` now",
  ])("flags code: %s", (text) => expect(looksLikeCode(text)).toBe(true));
  it.each(["Return early if the list is empty.", "Keep a LEFT JOIN and look for NULLs.", "By hand, 3 + 4 = 7, so keep the pair.", "Select the larger half, then repeat."])(
    "allows prose: %s",
    (text) => expect(looksLikeCode(text)).toBe(false),
  );
  it("has a code-free fallback for every step", () => {
    for (const kind of ["code", "sql"] as const) for (const n of [1, 2, 3] as const) expect(looksLikeCode(fallbackHint(kind, n))).toBe(false);
  });
  it("sends the next step number and stops keeping hints after three", () => {
    let s = sql();
    for (const [i, h] of HINTS.entries()) {
      expect(buildReviewRequest(s, "hint")!.hintLevel).toBe(i + 1);
      s = addHint(s, h, 1);
    }
    expect(addHint(s, "four", 2).activeQuestion!.hints).toEqual(HINTS);
  });
  it.each([[2, "Strong"], [3, "Solid"]] as const)("with %i hints the problem solving band is %s", (count, band) => {
    let s = sql();
    for (const h of HINTS.slice(0, count)) s = addHint(s, h, 1);
    s = submitAnswer(s, "Approach\n\nQuery:\nSELECT 1", 2, { problemId: s.activeQuestion!.item.problemId!, language: "sql", code: "SELECT 1", passed: 1, total: 1 });
    const axis = buildSummary(advance(skipReview(s, 3), [], 4)).rounds[0].axes!.find((a) => a.id === "problem")!;
    expect(axis.band).toBe(band);
    expect(axis.evidence).toContain(`${count} hints used`);
    expect(axis.evidence.join(" ")).toContain("Only the worked example (hint 3) counts");
  });
});
