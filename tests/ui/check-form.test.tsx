import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import CheckForm, { isNewMessage, messageIssue, pickAnswer, type CheckSubmit } from "@/components/CheckForm";

const noop = () => {};

describe("CheckForm (C8)", () => {
  it("explains why checking is unavailable until a message is pasted", () => {
    const html = renderToStaticMarkup(<CheckForm initial={null} onSubmit={noop} />);
    const btn = html.match(/<button type="submit"[^>]*>/)?.[0] ?? "";
    expect(btn).not.toBe("");
    expect(btn).toMatch(/\sdisabled(=|\s|>)/);
    expect(html).toContain("Check this message");
    expect(html).toContain('id="submit-reason"');
    expect(html).toContain("Paste a message to check.");
  });

  it("flags empty and too-short text with an inline hint, accepts real text", () => {
    expect(messageIssue("")).toMatch(/paste/i);
    expect(messageIssue("   ")).toMatch(/paste/i);
    expect(messageIssue("hi")).toMatch(/too short/i);
    expect(messageIssue("Hi, we would like to offer you an internship role.")).toBeNull();
  });

  it("shows sender, company and every context question without opening anything", () => {
    const html = renderToStaticMarkup(<CheckForm initial={null} onSubmit={noop} />);
    expect(html).not.toContain("<details");
    expect(html).not.toContain("Add sender and company");
    expect(html).toContain('id="sender"');
    expect(html).toContain('id="company"');
    for (const q of ["Where did it come from?", "Where are you with them?", "Did you apply for this job first?", "Have they asked you to do any of these?"]) {
      expect(html).toContain(`>${q}</legend>`);
    }
    expect(html).not.toContain('aria-pressed="true"');
  });

  it("drops old answers only when a different message replaces the old one", () => {
    const a = "Hi, this is Dana. We would like to offer you the internship.";
    expect(isNewMessage(a, "Your interview is on Tuesday at 2 pm with our team.")).toBe(true);
    expect(isNewMessage(a, "")).toBe(true);
    expect(isNewMessage("", a)).toBe(false);
    expect(isNewMessage(a, a + " Reply today with your details and more text that runs on for quite a while longer.")).toBe(false);
    expect(isNewMessage(a, a.slice(0, 40))).toBe(false);
    expect(isNewMessage(a, a.replace("Dana", "Dana Lee"))).toBe(false);
  });

  it("restores the answers it was given", () => {
    const init: CheckSubmit = { text: "x".repeat(40), form: { sender: null, company: null }, source: null, stage: null, exampleId: null, answers: { who_first: "no", asked_to_do: ["pay", "crypto"] } };
    const html = renderToStaticMarkup(<CheckForm initial={init} onSubmit={noop} />);
    const pressed = [...html.matchAll(/aria-pressed="true"[^>]*>([^<]*)</g)].map((m) => m[1]);
    expect(pressed).toEqual(["No, they found me", "Pay or buy something", "Send crypto or &quot;top up&quot;"]);
  });

  it("toggles a form answer: unset removes it, None yet and Not sure stand alone", () => {
    expect(pickAnswer({}, "who_first", "yes")).toEqual({ who_first: "yes" });
    expect(pickAnswer({ who_first: "yes" }, "who_first", "yes")).toEqual({});
    expect(pickAnswer({}, "asked_to_do", "pay")).toEqual({ asked_to_do: ["pay"] });
    expect(pickAnswer({ asked_to_do: ["pay"] }, "asked_to_do", "crypto")).toEqual({ asked_to_do: ["pay", "crypto"] });
    expect(pickAnswer({ asked_to_do: ["pay"] }, "asked_to_do", "pay")).toEqual({});
    expect(pickAnswer({ asked_to_do: ["pay"] }, "asked_to_do", "none")).toEqual({ asked_to_do: "none" });
    expect(pickAnswer({ asked_to_do: "none" }, "asked_to_do", "pay")).toEqual({ asked_to_do: ["pay"] });
    expect(pickAnswer({ asked_to_do: "unknown" }, "asked_to_do", "unknown")).toEqual({});
  });

  it("never uses verdict words", () => {
    const html = renderToStaticMarkup(<CheckForm initial={null} onSubmit={noop} />);
    expect(html).not.toMatch(/\b(safe|legit|guaranteed)\b/i);
  });
});
