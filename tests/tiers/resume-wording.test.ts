import { afterEach, describe, expect, it, vi } from "vitest";
import { PROMPT_EXAMPLES, SYSTEM } from "@/lib/server/rewriteEdits";
import { checkedEdits, checkEdit } from "@/lib/tiers/resumeEdits";
import { docLines, parseTextResume } from "@/lib/tiers/resumeModel";
import { draftResumeEdits } from "@/lib/client/resumeEditor";
import { buildResumePlan } from "@/lib/tiers/resumePlan";

const original = "Built a club website with JavaScript for the student robotics team.";

describe("edit wording limits", () => {
  it("allows two more words than the original, not three", () => {
    const two = "Built a club website with JavaScript for the new student robotics club team.";
    const three = "Built a club website with JavaScript for the new and big student robotics team.";
    expect(checkEdit({ resume: original, original, proposed: two }).failures).not.toContain("words");
    expect(checkEdit({ resume: original, original, proposed: three }).failures).toContain("words");
  });
  it("allows one newly added posting term, not two", () => {
    const base = "Built a club website for the student robotics team using several tools.";
    const args = { resume: `${base}\nReact SQL`, original: base, facts: ["React", "SQL"], keywords: ["React", "SQL"] };
    expect(checkEdit({ ...args, proposed: "Built a React club website for the student robotics team using several tools." }).ok).toBe(true);
    const both = checkEdit({ ...args, proposed: "Built a React SQL club website for the student robotics team using several tools." });
    expect(both.failures).toContain("keywords");
    const doc = parseTextResume(`- ${base}`);
    expect(checkedEdits(doc, [{ lineId: "l0", proposed: "Built a React SQL club website for the student robotics team using several tools." }], ["React", "SQL"], ["React", "SQL"])).toEqual([]);
  });
  it("shows the model only examples that pass the checker", () => {
    expect(PROMPT_EXAMPLES.length).toBeGreaterThan(0);
    for (const e of PROMPT_EXAMPLES) {
      expect(SYSTEM).toContain(e.original);
      expect(SYSTEM).toContain(e.proposed);
      const check = checkEdit({ resume: `- ${e.original}`, original: e.original, proposed: e.proposed, facts: e.confirmed ? [e.confirmed] : [], keywords: e.confirmed ? [e.confirmed] : [], posting: e.confirmed });
      expect(check).toMatchObject({ ok: true });
    }
  });
  it("asks for zero to five edits and no story-telling", () => {
    expect(SYSTEM).toContain("0 to 5");
    expect(SYSTEM).toContain("not a sentence in a story");
    expect(SYSTEM).not.toMatch(/Even well-written|neighboring bullets|to the front|Suggest 3 to 5/);
  });
});

describe("draftResumeEdits with nothing to show", () => {
  afterEach(() => vi.unstubAllGlobals());
  const file = { doc: parseTextResume(`- ${original}`), bytes: null, name: "resume.txt" };
  const plan = buildResumePlan({ resume: original, posting: "JavaScript" });
  const run = (data: unknown) => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({ status: "done", data })));
    return draftResumeEdits(file, "JavaScript", plan, [], new AbortController().signal);
  };
  it("reports a quiet empty draft as not blocked", async () => {
    await expect(run({ edits: [] })).resolves.toEqual({ edits: [], blocked: false });
  });
  it("reports failed drafts as blocked", async () => {
    await expect(run({ edits: [], blocked: true })).resolves.toEqual({ edits: [], blocked: true });
    await expect(run({ edits: [{ lineId: "l0", proposed: "Built a club website with Rust." }] })).resolves.toEqual({ edits: [], blocked: true });
  });
});
