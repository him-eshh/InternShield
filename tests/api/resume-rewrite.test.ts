import { beforeEach, describe, expect, it, vi } from "vitest";
import { resetServerState } from "@/lib/server/cache";
import { docLines, parseTextResume } from "@/lib/tiers/resumeModel";
const h = vi.hoisted(() => ({ call: vi.fn() }));
vi.mock("@/lib/server/groq", () => ({ callGroq: h.call }));
import { POST } from "@/app/api/rewrite/route";

const resume = "Sam Rivera\nEXPERIENCE\n- Built a club website with JavaScript.\nSKILLS\nPython";
const lineId = docLines(parseTextResume(resume)).find((l) => l.kind === "bullet")!.id;
const body = { mode: "edits", resume, posting: "Required: JavaScript. Preferred: React.", company: "Northwind", role: "Web Intern" };
let ip = 0;
const call = (data: unknown = body) => POST(new Request("http://localhost:3100/api/rewrite", {
  method: "POST", headers: { origin: "http://localhost:3100", "content-type": "application/json", "x-forwarded-for": `18.0.0.${++ip}` }, body: JSON.stringify(data),
}));
beforeEach(() => {
  resetServerState(); h.call.mockReset();
  vi.stubEnv("ALLOWED_ORIGINS", "http://localhost:3100");
});

describe("v3 rewrite route enforces edits guard", () => {
  it("returns only validated edits with source metadata and each bullet section in the prompt", async () => {
    h.call.mockResolvedValue({ ok: true, data: JSON.stringify({ edits: [
      { lineId, proposed: "Built a club website using JavaScript." },
      { lineId: "l0", proposed: "Sam Microsoft" },
      { lineId, proposed: "Built a club website with Rust." },
    ] }) });
    const response = await call();
    const json = await response.json();
    expect(response.status).toBe(200);
    expect(json.data.edits).toHaveLength(1);
    expect(json.data.edits[0].original).toBe("Built a club website with JavaScript.");
    expect(h.call.mock.calls[0][1].user).toContain('"section":"EXPERIENCE"');
    expect(h.call.mock.calls[0][1].user).not.toContain('"previous"');
    expect(h.call.mock.calls[0][1].user).not.toContain('"next"');
    expect(h.call.mock.calls[0][1].schema).toBeDefined();
  });
  it("rejects a foreign origin, an oversized body and anything but bullet edits before calling the model", async () => {
    const foreign = new Request("http://localhost:3100/api/rewrite", { method: "POST", headers: { origin: "https://evil.example", "content-type": "application/json" }, body: JSON.stringify(body) });
    expect((await POST(foreign)).status).toBe(403);
    expect((await call({ ...body, resume: "a".repeat(17_000) })).status).toBe(413);
    expect((await call({ text: "Built a website", instruction: "Shorten it" })).status).toBe(400);
    expect(h.call).not.toHaveBeenCalled();
  });
  it("stops at REWRITE_DAILY_CAP with the daily message", async () => {
    vi.stubEnv("REWRITE_DAILY_CAP", "1");
    h.call.mockResolvedValue({ ok: true, data: JSON.stringify({ edits: [] }) });
    expect((await call()).status).toBe(200);
    const res = await call();
    expect(res.status).toBe(429);
    expect((await res.json()).message).toMatch(/resting for today/);
    expect(h.call).toHaveBeenCalledTimes(1);
    vi.unstubAllEnvs();
  });
  it("drops an entire unsafe result rather than exposing it to the browser", async () => {
    h.call.mockResolvedValue({ ok: true, data: JSON.stringify({ edits: [{ lineId, proposed: "Spearheaded a robust website at Microsoft in 2026." }] }) });
    expect((await (await call()).json()).data.edits).toEqual([]);
  });
  it("allows a new tool only after the user confirms it", async () => {
    h.call.mockResolvedValue({ ok: true, data: JSON.stringify({ edits: [{ lineId, proposed: "Built a club website using React." }] }) });
    expect((await (await call()).json()).data.edits).toEqual([]);
    expect((await (await call({ ...body, facts: ["React"] })).json()).data.edits).toHaveLength(1);
  });
  it("allows empty posting only with truthful company or role context", async () => {
    h.call.mockResolvedValue({ ok: true, data: JSON.stringify({ edits: [] }) });
    expect((await call({ ...body, posting: "", company: "Northwind", role: "Data Intern" })).status).toBe(200);
    expect(h.call.mock.calls[0][1].user).toContain('"POSTING":null');
    h.call.mockClear();
    expect((await call({ ...body, posting: "", company: "", role: "" })).status).toBe(400);
    expect(h.call).not.toHaveBeenCalled();
  });
  it("uses a validated profile level without weakening edit checks", async () => {
    h.call.mockResolvedValue({ ok: true, data: JSON.stringify({ edits: [{ lineId, proposed: "Spearheaded a robust website at Microsoft." }] }) });
    const response = await call({ ...body, level: "freshman" });
    expect((await response.json()).data.edits).toEqual([]);
    expect(h.call.mock.calls[0][1].system).toContain("credible for a freshman candidate");
    expect((await call({ ...body, level: "executive" })).status).toBe(400);
  });
  it("drops a metric copied from another experience before returning model edits", async () => {
    const twoJobs = "Sam Rivera\nEXPERIENCE\n- Built a club website with JavaScript for 12 members.\n- Wrote Python scripts that cut review time by 40%.";
    const first = docLines(parseTextResume(twoJobs)).find((l) => l.kind === "bullet")!;
    h.call.mockResolvedValue({ ok: true, data: JSON.stringify({ edits: [
      { lineId: first.id, proposed: "Built a club website with JavaScript for 40 members." },
    ] }) });
    const result = await (await call({ ...body, resume: twoJobs })).json();
    expect(result.data.edits).toEqual([]);
  });
  it.each([{ ...body, resume: "" }, { ...body, posting: 5 }, { ...body, facts: [5] }, { ...body, company: {} }, { ...body, facts: ["Microsoft"] }, { ...body, facts: ["50%"] }])("rejects malformed requests before calling the model", async (data) => {
    expect((await call(data)).status).toBe(400);
    expect(h.call).not.toHaveBeenCalled();
  });
  it("retries once with the failed checks when every draft fails, and still guards the retry", async () => {
    h.call
      .mockResolvedValueOnce({ ok: true, data: JSON.stringify({ edits: [{ lineId, proposed: "Built a club website with Rust." }] }) })
      .mockResolvedValueOnce({ ok: true, data: JSON.stringify({ edits: [{ lineId, proposed: "Built a club website using JavaScript." }] }) });
    expect((await (await call()).json()).data.edits).toHaveLength(1);
    expect(h.call.mock.calls[1][1].user).toContain(`${lineId}: fact`);
    expect(h.call.mock.calls[1][1].user).toContain("Returning [] is correct");
    h.call.mockReset();
    h.call.mockResolvedValue({ ok: true, data: JSON.stringify({ edits: [{ lineId, proposed: "Built a club website with Rust." }] }) });
    expect((await (await call()).json()).data).toEqual({ edits: [], blocked: true });
    expect(h.call).toHaveBeenCalledTimes(2);
  });
  it("does not retry or report a block when the model changes nothing", async () => {
    for (const edits of [[], [{ lineId, proposed: "Built a club website with JavaScript." }]]) {
      h.call.mockReset();
      h.call.mockResolvedValue({ ok: true, data: JSON.stringify({ edits }) });
      expect((await (await call()).json()).data).toEqual({ edits: [] });
      expect(h.call).toHaveBeenCalledTimes(1);
    }
  });
  it("keeps each edit in its own section", async () => {
    const two = "Sam Rivera\nWork Experience\n- Built a club website with JavaScript.\nAcademic Projects\n- Built a quiz app with JavaScript.";
    const [a, b] = docLines(parseTextResume(two)).filter((l) => l.kind === "bullet");
    h.call.mockResolvedValue({ ok: true, data: JSON.stringify({ edits: [{ lineId: b.id, proposed: "Built a quiz app using JavaScript.", section: "Work Experience" }] }) });
    const json = await (await call({ ...body, resume: two })).json();
    expect(json.data.edits[0]).toMatchObject({ lineId: b.id, section: "Academic Projects" });
    const user = JSON.parse(h.call.mock.calls[0][1].user);
    expect(user.BULLETS.map((x: { lineId: string; section: string }) => [x.lineId, x.section])).toEqual([[a.id, "Work Experience"], [b.id, "Academic Projects"]]);
  });
  it("marks a wrapped PDF bullet whose sentence continues on the next printed line", async () => {
    h.call.mockResolvedValue({ ok: true, data: JSON.stringify({ edits: [] }) });
    await call({ ...body, resume: "Sam Rivera\nEXPERIENCE\n- Built a club website with JavaScript and\nReact for 12 members.\nSKILLS\nPython" });
    expect(h.call.mock.calls[0][1].user).toContain('"continuesOnNextLine":true');
  });
  it("keeps Word layout by permitting deletions, never new or reordered words", async () => {
    h.call.mockResolvedValueOnce({ ok: true, data: JSON.stringify({ edits: [{ lineId, proposed: "Built a club website using JavaScript." }] }) });
    expect((await (await call({ ...body, source: "docx" })).json()).data.edits).toEqual([]);
    h.call.mockResolvedValueOnce({ ok: true, data: JSON.stringify({ edits: [{ lineId, proposed: "Built a website with JavaScript." }] }) });
    expect((await (await call({ ...body, source: "docx" })).json()).data.edits).toHaveLength(1);
  });

  it("uses the shared rendered-width guard before returning a PDF suggestion", async () => {
    h.call.mockResolvedValue({ ok: true, data: JSON.stringify({ edits: [{ lineId, proposed: "Built a club website using JavaScript." }] }) });
    const box = { pageIndex: 0, x: 20, y: 100, w: 1, h: 10, family: "Helvetica", bold: false, italic: false };
    const data = { ...body, geometry: [{ lineId, boxes: [box] }], guidance: ["Explain your testing choices."] };
    expect((await (await call(data)).json()).data.edits).toEqual([]);
    expect(h.call.mock.calls[0][1].user).toContain("Explain your testing choices.");
    const wide = { ...data, geometry: [{ lineId, boxes: [{ ...box, w: 500 }] }] };
    expect((await (await call(wide)).json()).data.edits).toHaveLength(1);
    expect((await call({ ...body, geometry: [{ lineId, boxes: [{ ...box, w: -1 }] }] })).status).toBe(400);
  }, 20_000);

  it("handles bad JSON and upstream limits without leaking output", async () => {
    h.call.mockResolvedValueOnce({ ok: true, data: "not json" }).mockResolvedValueOnce({ ok: false, reason: "limit", retryAfter: 20 });
    expect((await call()).status).toBe(502);
    expect((await call()).status).toBe(429);
  });
});
