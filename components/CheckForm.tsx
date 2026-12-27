"use client";
import ToolHero from "./ToolHero";
import { CheckIllustration } from "./illustrations";
import { Building2, CircleCheck, CircleDollarSign, ClipboardPaste, Link2, MailCheck, ShieldCheck, Timer, X } from "lucide-react";
import { useRef, useState } from "react";
import { autofill } from "@/lib/autofill";
import { EXAMPLES } from "@/lib/examples";
import { QUESTIONS } from "@/lib/scoring/questions";
import { MAX_MESSAGE_CHARS, type Answers, type Source, type Stage } from "@/lib/types";
import ScreenshotUpload from "./tiers/ScreenshotUpload";
import { btnPrimary, btnSecondary, pillOff, pillOn } from "./ui";

export interface CheckSubmit {
  text: string;
  form: { sender: string | null; company: string | null };
  source: Source | null;
  stage: Stage | null;
  exampleId: "scam" | "real" | null;
  answers?: Answers;
}

const CHECKS = [
  { Icon: MailCheck, label: "Who sent it, and from where" },
  { Icon: Building2, label: "Whether the company is real" },
  { Icon: Link2, label: "Links and where they lead" },
  { Icon: CircleDollarSign, label: "Requests for money or details" },
  { Icon: Timer, label: "Pressure to answer quickly" },
];
const SOURCES: { value: Source; label: string }[] = [
  { value: "company_site", label: "Applied on the company site" },
  { value: "linkedin", label: "LinkedIn" },
  { value: "handshake", label: "Handshake" },
  { value: "email", label: "Email" },
  { value: "text_whatsapp", label: "Surprise text or WhatsApp" },
];
const STAGES: { value: Stage; label: string }[] = [
  { value: "message", label: "Just got a message" },
  { value: "interviewing", label: "Interviewing" },
  { value: "offer", label: "Got an offer" },
  { value: "signed", label: "Signed an offer letter" },
];

type Tracked = "sender" | "company";

const MIN_MESSAGE_CHARS = 20;

/** Inline hint for text that can't be checked yet; null when it can. */
export function messageIssue(text: string): string | null {
  const n = text.trim().length;
  if (n === 0) return "Paste a message to check.";
  if (n < MIN_MESSAGE_CHARS) return "That's too short. Paste the whole message.";
  return null;
}

type FormQuestion = "who_first" | "asked_to_do";

/** One tap on a form answer: tapping it again unsets it; "None yet" and "Not sure" stand alone. */
export function pickAnswer(answers: Answers, id: FormQuestion, value: string): Answers {
  const now = answers[id];
  const multi = QUESTIONS[id].kind === "multi" && value !== "none" && value !== "unknown";
  const list: string[] = Array.isArray(now) ? now : [];
  const next = multi ? (list.includes(value) ? list.filter((v) => v !== value) : [...list, value]) : now === value ? undefined : value;
  const out: Record<string, unknown> = { ...answers };
  if (next === undefined || next.length === 0) delete out[id];
  else out[id] = next;
  return out as Answers;
}

function Pills({ legend, options, isOn, onPick }: { legend: string; options: { value: string; label: string }[]; isOn: (v: string) => boolean; onPick: (v: string) => void }) {
  return (
    <fieldset>
      <legend className="text-[15px] font-medium">{legend}</legend>
      <div className="mt-2 flex flex-wrap gap-2">
        {options.map((o) => (
          <button key={o.value} type="button" aria-pressed={isOn(o.value)} className={`${isOn(o.value) ? pillOn : pillOff} !min-h-11 ${isOn(o.value) ? "!text-tool-strong" : ""}`} onClick={() => onPick(o.value)}>
            {o.label}
          </button>
        ))}
      </div>
    </fieldset>
  );
}

function FilledTag({ label }: { label: string }) {
  return <span className="ml-2 rounded-full bg-accent/10 px-2 py-0.5 text-[12px] font-medium text-tool-strong">{label}</span>;
}

/** A different message was pasted over the old one, not an edit or a first paste. */
export function isNewMessage(prev: string, next: string): boolean {
  if (!prev.trim()) return false;
  const short = Math.min(prev.length, next.length);
  let same = 0;
  while (same < short && prev[same] === next[same]) same++;
  let tail = 0;
  while (tail < short - same && prev[prev.length - 1 - tail] === next[next.length - 1 - tail]) tail++;
  return same + tail < prev.length / 2 && same + tail < next.length / 2 || !next.trim();
}

export default function CheckForm({ initial, onSubmit }: { initial: CheckSubmit | null; onSubmit: (s: CheckSubmit) => void }) {
  const [text, setText] = useState(initial?.text ?? "");
  const [sender, setSender] = useState(initial?.form.sender ?? "");
  const [company, setCompany] = useState(initial?.form.company ?? "");
  const [source, setSource] = useState<Source | null>(initial?.source ?? null);
  const [stage, setStage] = useState<Stage | null>(initial?.stage ?? null);
  const [filled, setFilled] = useState<Record<Tracked, boolean>>({ sender: false, company: false });
  const [example, setExample] = useState<"scam" | "real" | null>(null);
  const [trimmed, setTrimmed] = useState(false);
  const [fromShot, setFromShot] = useState(false);
  const [hint, setHint] = useState<string | null>(null);
  const [clipboardError, setClipboardError] = useState<string | null>(null);
  const [answers, setAnswers] = useState<Answers>(initial?.answers ?? {});
  const areaRef = useRef<HTMLTextAreaElement>(null);
  // Fields the user typed in themselves: auto-fill never overwrites these.
  const [touched, setTouched] = useState<Record<Tracked | "source" | "stage", boolean>>({
    sender: !!initial?.form.sender,
    company: !!initial?.form.company,
    source: !!initial?.source,
    stage: !!initial?.stage,
  });

  function onTextChange(raw: string, screenshot = false) {
    setFromShot(screenshot);
    const over = raw.length > MAX_MESSAGE_CHARS;
    const next = over ? raw.slice(0, MAX_MESSAGE_CHARS) : raw;
    setTrimmed(over);
    setText(next);
    setExample(null);
    setHint(null);
    setClipboardError(null);
    if (isNewMessage(text, next)) setAnswers({});
    const g = autofill(next);
    const f = { ...filled };
    if (!touched.sender) {
      setSender(g.sender ?? "");
      f.sender = !!g.sender;
    }
    if (!touched.company) {
      setCompany(g.company ?? "");
      f.company = !!g.company;
    }
    if (!touched.source) setSource(g.source);
    if (!touched.stage) setStage(g.stage);
    setFilled(f);
  }

  function submit() {
    const issue = messageIssue(text);
    if (issue) {
      setHint(issue);
      areaRef.current?.focus();
      return;
    }
    onSubmit({
      text,
      form: { sender: sender.trim() || null, company: company.trim() || null },
      source,
      stage,
      exampleId: example,
      answers,
    });
  }

  function tryExample(id: "scam" | "real") {
    const ex = EXAMPLES[id];
    setText(ex.text);
    setSender(ex.form.sender);
    setCompany(ex.form.company);
    setSource(ex.source);
    setStage(ex.stage);
    setExample(id);
    setTrimmed(false);
    setFromShot(false);
    setHint(null);
    setAnswers({});
    areaRef.current?.focus();
  }

  function clearForm() {
    setText(""); setSender(""); setCompany(""); setSource(null); setStage(null);
    setExample(null); setTrimmed(false); setFromShot(false); setHint(null); setClipboardError(null);
    setFilled({ sender: false, company: false }); setAnswers({});
    setTouched({ sender: false, company: false, source: false, stage: false });
    areaRef.current?.focus();
  }

  async function pasteFromClipboard() {
    try {
      const copied = await navigator.clipboard.readText();
      if (!copied.trim()) { setClipboardError("The clipboard is empty. Copy the message, then try again."); return; }
      onTextChange(copied);
      areaRef.current?.focus();
    } catch {
      setClipboardError("Clipboard access was blocked. Paste the message into the box instead.");
    }
  }

  const inputCls = "mt-1.5 min-h-12 w-full rounded-[14px] border border-border bg-card px-4 text-[17px] placeholder:text-muted";
  const noSender = text.trim().length > 0 && !sender.trim();
  const describedBy = hint ? "message-hint" : trimmed ? "message-trimmed" : undefined;
  const issue = messageIssue(text);

  return (
    <section data-tool="check" className="mx-auto max-w-[1100px] px-4 py-8 sm:px-6 sm:py-12">
      <ToolHero Icon={ShieldCheck} name="Check" title="What does this message actually say?" art={<CheckIllustration size={150} />}>Paste the whole recruiter message. We’ll mark the evidence, what we could not verify, and what to do next.</ToolHero>
      <form
        className="mt-8 grid items-start gap-8 lg:grid-cols-[minmax(0,2fr)_minmax(240px,1fr)]"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <div className="min-w-0"><div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
          <label htmlFor="message" className="flex items-center text-[15px] font-medium">
            The message
            {example && <FilledTag label="Example" />}
            {fromShot && !example && <FilledTag label="from screenshot" />}
          </label>
          <div className="flex flex-wrap items-center gap-2"><button type="button" className={`${btnSecondary} !min-h-11 !w-auto !px-3 !py-1.5 !text-sm`} onClick={() => void pasteFromClipboard()}><ClipboardPaste size={16} aria-hidden="true" />Paste from clipboard</button><ScreenshotUpload
            onText={(t) => {
              onTextChange(t, true);
            }}
          /></div>
        </div>
        <textarea
          id="message"
          ref={areaRef}
          value={text}
          onChange={(e) => onTextChange(e.target.value)}
          onKeyDown={(e) => { if ((e.ctrlKey || e.metaKey) && e.key === "Enter") { e.preventDefault(); submit(); } }}
          placeholder="Paste the whole message here"
          rows={8}
          aria-invalid={hint ? true : undefined}
          aria-describedby={describedBy}
          className="ruled mt-2 min-h-56 max-h-[60dvh] w-full resize-y rounded-[6px] border border-border-strong bg-paper-2 px-5 py-[17px] font-mono text-[15px] leading-7 placeholder:text-fg-3 [field-sizing:content]"
        />
        <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-sm text-fg-2"><span>{text.length > 200 ? `${text.length.toLocaleString()} of ${MAX_MESSAGE_CHARS.toLocaleString()} characters` : "Include the sender, links, and the full request when you can."}</span>{text && <button type="button" className="inline-flex min-h-11 items-center gap-1 px-2 text-tool-strong underline-offset-4 hover:underline" onClick={clearForm}><X size={16} aria-hidden="true" />Clear</button>}</div>
        {clipboardError && <p role="alert" className="mt-2 text-sm">{clipboardError}</p>}
        {hint && (
          <p id="message-hint" role="alert" className="mt-2 text-[14px] text-text">
            {hint}
          </p>
        )}
        {trimmed && (
          <p id="message-trimmed" role="status" className="mt-2 text-[14px] text-muted">
            Too long. We kept the first {MAX_MESSAGE_CHARS.toLocaleString()} characters.
          </p>
        )}

        <div className="mt-6 grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="sender" className="flex items-center text-[15px] font-medium">
              Sender&apos;s email or phone
              {filled.sender && !touched.sender && <FilledTag label="from message" />}
            </label>
            <input
              id="sender"
              value={sender}
              onChange={(e) => {
                setSender(e.target.value);
                setTouched((t) => ({ ...t, sender: true }));
                setFilled((f) => ({ ...f, sender: false }));
              }}
              placeholder="name@company.com"
              aria-describedby={noSender ? "sender-hint" : undefined}
              className={inputCls}
            />
            {noSender && (
              <p id="sender-hint" className="mt-1.5 text-[14px] text-muted">
                No sender found.
              </p>
            )}
          </div>
          <div>
            <label htmlFor="company" className="flex items-center text-[15px] font-medium">
              Company
              {filled.company && !touched.company && <FilledTag label="from message" />}
            </label>
            <input
              id="company"
              value={company}
              onChange={(e) => {
                setCompany(e.target.value);
                setTouched((t) => ({ ...t, company: true }));
                setFilled((f) => ({ ...f, company: false }));
              }}
              placeholder="Company name"
              className={inputCls}
            />
          </div>
        </div>

        <div className="mt-6 space-y-5 rounded-[14px] border border-border bg-card p-4">
          <p className="text-[15px] font-medium">
            More context <span className="font-normal text-muted">(optional)</span>
          </p>
          <Pills
            legend="Where did it come from?"
            options={SOURCES}
            isOn={(v) => source === v}
            onPick={(v) => {
              setSource(source === v ? null : (v as Source));
              setTouched((t) => ({ ...t, source: true }));
            }}
          />
          <Pills
            legend="Where are you with them?"
            options={STAGES}
            isOn={(v) => stage === v}
            onPick={(v) => {
              setStage(stage === v ? null : (v as Stage));
              setTouched((t) => ({ ...t, stage: true }));
            }}
          />
          {(["who_first", "asked_to_do"] as const).map((id) => (
            <Pills
              key={id}
              legend={QUESTIONS[id].text}
              options={QUESTIONS[id].options}
              isOn={(v) => {
                const a = answers[id];
                return Array.isArray(a) ? (a as string[]).includes(v) : a === v;
              }}
              onPick={(v) => setAnswers((a) => pickAnswer(a, id, v))}
            />
          ))}
        </div>

        <div className="mt-8 flex flex-col items-start gap-4">
          <button type="submit" className={`${btnPrimary} w-full sm:w-auto sm:min-w-56`} disabled={!!issue} aria-describedby={issue ? "submit-reason" : hint ? "message-hint" : undefined} title="Ctrl or Command + Enter">
            <ShieldCheck size={19} strokeWidth={1.75} aria-hidden="true" />Check this message
          </button>
          {issue && <p id="submit-reason" className="text-sm text-fg-2">{issue}</p>}
          <p className="text-sm text-fg-2">Press Ctrl or Command + Enter to check.</p>
        </div>
        </div>
        <aside className="border-t border-rule pt-5 lg:sticky lg:top-6"><h2 className="font-display text-xl">What we check</h2><ul className="mt-3 space-y-2.5 text-sm">{CHECKS.map(({ Icon, label }) => <li key={label} className="flex items-center gap-3"><span aria-hidden="true" className="grid size-8 shrink-0 place-items-center rounded-[var(--radius-sm)] bg-tool-tint text-tool-strong"><Icon size={17} strokeWidth={1.75} /></span>{label}</li>)}</ul><h2 className="mt-7 font-display text-xl">Try a made-up example</h2><p className="mt-2 text-sm text-fg-2">The examples fill the sheet so you can see what gets checked before submitting.</p><div className="mt-4 flex flex-wrap gap-2"><button type="button" aria-pressed={example === "scam"} className={`${example === "scam" ? pillOn : pillOff} !w-auto`} onClick={() => tryExample("scam")}>A suspicious offer</button><button type="button" aria-pressed={example === "real"} className={`${example === "real" ? pillOn : pillOff} !w-auto`} onClick={() => tryExample("real")}>An ordinary update</button></div>{example && <p role="status" className="mt-3 inline-flex items-center gap-1.5 rounded-full bg-tool-tint px-3 py-1 text-[13px] font-medium text-tool-strong"><CircleCheck size={14} aria-hidden="true" />Filled with a made-up message</p>}<p className="mt-7 border-l-2 border-tool pl-4 text-sm text-fg-2">Your message is sent to AI and search services for these checks. Extracted facts may be cached temporarily in server memory; your report is saved on this device.</p></aside>
      </form>
    </section>
  );
}
