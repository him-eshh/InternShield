// Six scam shapes that used to read low, and the ordinary messages the new rules must leave alone.
import { describe, expect, it } from "vitest";
import { loadMessages, toInput } from "@/eval/load";
import { backstop } from "@/lib/scoring/backstop";
import { score } from "@/lib/scoring/score";
import { company, facts, input, sender } from "./helpers";

const byName = new Map(loadMessages().map((m) => [m.name, m]));
const run = (name: string) => score(toInput(byName.get(name)!));
const ids = (text: string, over: Partial<Parameters<typeof input>[0]> = {}) => score(input({ text, ...over })).flags.map((f) => f.id);
const textOf = (name: string) => byName.get(name)!.text;

describe("mailed check, send money back", () => {
  it("is a critical fake-check flag", () => {
    const r = run("c8-mailed-check-send-back");
    expect(r.level).toBe("high");
    expect(r.flags.find((f) => f.id === "deposit_check")?.critical).toBe(true);
  });
  it.each([
    "We mailed you a $120 check for your interview travel. No action is needed.",
    "We will never mail you a check and ask you to send money back.",
    "Once your background check clears, we will send your laptop.",
  ])("leaves this alone: %s", (t) => expect(ids(t)).not.toContain("deposit_check"));
});

describe("date of birth or voided check by reply", () => {
  const ask = textOf("c8-mid-dob-voided-check-reply");
  it("is at least medium, even with the offer stage picked", () => {
    expect(run("c8-mid-dob-voided-check-reply").level).toBe("medium");
    expect(score(input({ text: ask, stage: "offer" })).level).toBe("medium");
  });
  it.each(["signed", null] as const)("is not high through a payroll portal (stage %s)", (stage) => {
    const t = "Now that you have signed your offer, upload a voided check and your date of birth in the Workday portal.";
    expect(ids(t, { stage })).not.toContain("details_by_reply");
    expect(score(input({ text: t, stage })).level).not.toBe("high");
  });
  it("skips a signed offer and a warning", () => {
    expect(ids(ask, { stage: "signed" })).not.toContain("details_by_reply");
    expect(ids("We will never ask you to email us your date of birth.")).not.toContain("details_by_reply");
  });
});

describe("paid per task", () => {
  it("counts as a second task-scam term", () => {
    const r = run("c8-mid-per-task-telegram");
    expect(r.flags.map((f) => f.id)).toEqual(expect.arrayContaining(["field_pattern", "off_platform"]));
    expect(r.level).toBe("high");
  });
  it("one per-task rate alone is not a task scam", () => expect(run("c8-low-per-task-study").level).toBe("low"));
});

describe("imitation platform hosts", () => {
  it("flags a made-up Handshake host", () => {
    const r = run("c8-mid-fake-handshake-host");
    expect(r.level).toBe("medium");
    expect(r.flags.find((f) => f.id === "link_lookalike")?.quote).toBe("handshake-verify-login.net");
  });
  it.each([
    "https://app.joinhandshake.com/inbox",
    "no-reply@greenhouse-mail.io",
    "https://acme.wd5.myworkdayjobs.com/jobs",
    "https://www.linkedin.com/jobs/view/1",
    "orders@greenhousejuice.com",
  ])("leaves the real or unrelated host alone: %s", (t) => expect(ids(`Details: ${t}`)).not.toContain("link_lookalike"));
});

describe("big-brand claim from an unrelated address", () => {
  const claim = textOf("c8-mid-brand-claim-other-domain");
  it("is medium", () => {
    const r = run("c8-mid-brand-claim-other-domain");
    expect(r.level).toBe("medium");
    expect(r.flags.map((f) => f.id)).toContain("brand_impersonation");
  });
  it.each([
    "This is Amazon's recruiting desk. Email hr.team@amazon.com to start.",
    "This is Amazon's recruiting desk. Email hr.team@amazon.jobs to start.",
    "I'm with Brightpath Staffing, hiring for an Amazon project. Email dana@brightpathstaffing.com.",
    "I interned at Amazon last summer. Email me at dana@brightpathstaffing.com.",
    "This is Amazon's recruiting desk. We will be in touch.",
  ])("does not fire: %s", (t) => expect(ids(t)).not.toContain("brand_impersonation"));
  it("does not fire for a hiring-platform sender", () => {
    expect(ids(claim, { steps: { sender: sender("no-reply@greenhouse-mail.io") } })).not.toContain("brand_impersonation");
  });
  it("counts less when the free-email flag already covers the sender", () => {
    const r = score(input({ text: "This is Amazon's recruiting desk. Email amazonhr@gmail.com.", facts: facts({ company: { value: "Amazon", quote: "Amazon" } }), steps: { sender: sender("amazonhr@gmail.com", { freeEmail: true }) } }));
    expect(r.flags.find((f) => f.id === "brand_impersonation")?.points).toBe(10);
  });
});

describe("run-code wording", () => {
  it.each(["pnpm install", "pnpm dev", "bun install", "uv sync", "uv run app.py", "poetry install", "npm test", "docker compose up"])("recognises %s", (cmd) => {
    expect(backstop(`Please run ${cmd} and send a recording.`).map((h) => h.id)).toContain("run_code_or_install");
  });
  it("stays low alone and turns critical with a free-email sender", () => {
    const r = run("c8-low-takehome-pnpm-no-context");
    expect(r.level).toBe("low");
    expect(r.flags.map((f) => f.id)).toContain("untrusted_code");
    const t = "Run pnpm install and pnpm dev, then send a recording.";
    expect(score(input({ text: t, steps: { sender: sender("x@gmail.com", { freeEmail: true }) } })).level).toBe("high");
  });
});

describe("narrowed false alarms", () => {
  it.each([
    ["c8-low-urgent-deadline", "pressure"],
    ["c8-low-48-hours-scheduling", "pressure"],
    ["c8-low-reply-yes-confirm", "reply_yes"],
    ["c8-low-seasonal-no-interview", "no_interview"],
  ])("%s raises no %s flag, even if the AI quotes it", (name, id) => {
    const m = byName.get(name)!;
    const quote = m.text.split(". ").find((s) => /urgent|48 hours|reply yes|no interview/i.test(s))!;
    const ai = facts({ pressure: id === "pressure" ? [{ quote }] : [], asks: id === "reply_yes" ? [{ kind: "reply_yes", quote }] : [], interview: id === "no_interview" ? { status: "none_hired_directly", quote } : { status: "unclear", quote: null } });
    expect(run(name).flags.map((f) => f.id)).not.toContain(id);
    expect(score({ ...toInput(m), facts: ai }).flags.map((f) => f.id)).not.toContain(id);
  });
  it.each([
    ["URGENT: we are urgently hiring remote assistants.", "pressure"],
    ["Verify your account within 48 hours or it will be closed.", "pressure"],
    ["Pick a time within 48 hours or the offer goes to someone else.", "pressure"],
    ["Remote job paying $400 a day. Reply YES to learn more.", "reply_yes"],
    ["Remote data entry at $35 an hour. No interview needed.", "no_interview"],
    ["Seasonal packers, $15 an hour, no interview. Message us on Telegram.", "no_interview"],
  ])("still flags: %s", (t, id) => expect(ids(t)).toContain(id));
});

describe("platform imitation", () => {
  it("leaves the company's own confirmed site alone", () => {
    const text = "Greenhouse Careers Group is hiring. Apply at greenhouse-careers.org.";
    expect(ids(text)).toContain("link_lookalike");
    expect(ids(text, { steps: { company: company("greenhouse-careers.org") } })).not.toContain("link_lookalike");
  });
});

describe("ordinary messages the new rules must leave alone", () => {
  it.each([
    "We sent you a background check authorization. Please sign it and send the remaining documents by Friday.",
    "We sent you a link to check your application status. Please send the rest of your transcripts.",
    "We mailed you a check for your interview travel. We will also send your laptop next week.",
    "We mailed you a signed check for your stipend. Please send the remaining paperwork.",
  ])("is not a fake check: %s", (t) => expect(ids(t)).not.toContain("deposit_check"));
  it("does not hold the applicant's own address against a real brand", () => {
    expect(ids("To: ana@gmail.com\nThis is Lee from Amazon recruiting. Are you free Tuesday?")).not.toContain("brand_impersonation");
    expect(ids("This is Lee from Amazon recruiting. We have your email as ana@gmail.com. Is that right?")).not.toContain("brand_impersonation");
  });
  it("allows a date of birth given through a vendor link", () => {
    expect(ids("You will receive a link from our background check vendor, where you can securely provide your date of birth.")).not.toContain("details_by_reply");
  });
});
