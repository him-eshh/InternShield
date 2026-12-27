// Rules 8-10 helpers (research 01 > section 9): impersonated institutions, visa threats,
// hiring paperwork before an offer, and "reply YES" texts for an interview the user booked.
// Pure text checks. Quotes are always real sentences from the message.
import { firstMatch, snippetAround } from "./backstop";

type OrgKind = "university" | "government" | "immigration";

const IDENTITY =
  String.raw`\b(?:this is|i am|i['’]m|we are|we['’]re|my name is|writing (?:to you )?(?:from|on behalf of)|(?:message|email|notice|notification|letter) from|on behalf of|from the|representing|official)\b(?:(?!\b(?:your|with|via|through|partner\w*|found)\b)[^.!?\n]){0,40}?`;
// The filler can't say "your/with/via/partnering": "we are partnering with your career center" is a company, not a claim.

const ORGS: [OrgKind, string][] = [
  ["immigration", String.raw`(?:uscis|sevp|sevis|citizenship and immigration|homeland security|\bdhs\b|immigration (?:services|office|officer|department|authority)|international student (?:office|services)|designated school official)`],
  ["government", String.raw`(?:department of (?:labor|state|education)|u\.?s\.? (?:department|embassy|government|postal service)|usps|internal revenue|social security administration|federal (?:agency|hiring|government)|government (?:agency|office))`],
  ["university", String.raw`(?:professor|faculty member|career (?:center|services)|financial aid|registrar|student employment|dean['’]?s office|office of (?:career|student|international))`],
];

const ORG_PATTERNS: [OrgKind, RegExp][] = ORGS.map(([k, org]) => [k, new RegExp(`${IDENTITY}\\b${org}`, "gi")]);

/** A "sent via" mail relay: the visible sender name is not the real sender. */
const RELAY = /\bvia\s+(?:sendinblue|brevo|mailchimp|sendgrid|mailgun|constant\s?contact|amazon\s?ses|hubspot|mandrill|gmail|outlook)\b/gi;

/** Does the message say it comes from a university, government, or immigration office? */
export function claimedInstitution(text: string): { kind: OrgKind; quote: string } | null {
  let best: { kind: OrgKind; quote: string; index: number } | null = null;
  for (const [kind, re] of ORG_PATTERNS) {
    const m = firstMatch(text, [re]);
    if (m && (!best || m.index < best.index)) best = { kind, quote: snippetAround(text, m.index, m.index + m.match.length), index: m.index };
  }
  return best && { kind: best.kind, quote: best.quote };
}

export function relayQuote(text: string): string | null {
  const m = firstMatch(text, [RELAY]);
  return m ? snippetAround(text, m.index, m.index + m.match.length) : null;
}

/** .edu / .gov / .mil, their country forms (.edu.au, .ac.uk, .gov.uk), and usps.com. The exact domain, not a look-alike. */
export function isInstitutionDomain(domain: string): boolean {
  return /(?:^|\.)(?:edu|gov|mil)$/.test(domain) || /\.(?:edu|ac|gov)\.[a-z]{2}$/.test(domain) || domain === "usps.com";
}

const THREAT = [
  /\b(?:your|the)\s+(?:f-?1\s+|j-?1\s+|h-?1b\s+|stem\s+)?(?:opt|cpt|visa|sevis|immigration|student|work authori[sz]ation|legal)\s+(?:status|record|authori[sz]ation|permit|visa)?\b[^.!?\n]{0,40}\b(?:will be|has been|is being|may be|could be|is about to be|at risk of being)\s+(?:terminated|revoked|cancell?ed|suspended|invalidated|withdrawn)\b/gi,
  /\b(?:terminate|revoke|cancel|suspend)\w*\s+(?:your\s+)?(?:f-?1\s+|stem\s+)?(?:opt|cpt|visa|sevis|immigration status|student status)\b/gi,
  /\b(?:deport\w*|removal from the (?:u\.?s\.?|united states))\b/gi,
];

/** "Your OPT status will be terminated": an immigration-status threat. */
export function visaThreat(text: string): string | null {
  const m = firstMatch(text, THREAT, true);
  return m ? snippetAround(text, m.index, m.index + m.match.length) : null;
}

/** They want money, said in the message itself. */
const PAY_ASK = [
  /\b(?:you\s+(?:(?:must|need to|have to|should|can|will)\s+)?|please\s+|to\s+|must\s+)(?:pay|send|wire|transfer|remit)\b[^.!?\n]{0,40}(?:\$\s?\d|\b\d[\d,.]*\s?(?:usd|dollars)\b)/gi,
  /\b(?:fine|fee|penalty|payment)s?\s+of\s+\$?\d/gi,
  /\b(?:reinstatement|reactivation|compliance|processing)\s+(?:fee|payment|charge)\b/gi,
];
export function paymentAsk(text: string): string | null {
  const m = firstMatch(text, PAY_ASK, true);
  return m ? snippetAround(text, m.index, m.index + m.match.length) : null;
}

const PAPERWORK = [
  /\b(?:i-?9|e-?verify|w-?4|w-?9)\b/gi,
  /\bdirect[- ]deposit\s+(?:forms?|details|information|authori[sz]ation)\b/gi,
  /\b(?:fill out|complete|submit|send|sign)\b[^.!?\n]{0,30}\bdirect[- ]deposit\b/gi,
  /\bbackground[- ]check\s+(?:forms?|authori[sz]ation|consent)\b/gi,
  /\b(?:voided check|employment eligibility)\b/gi,
];
const FEE = /\b(?:fees?|(?<!in )charges?(?! of)|you\s+(?:(?:must|will|need to|have to)\s+)?pay|pay\s+(?:us|a|the)|payment of)\b/gi;
/** The message itself says an offer was signed or accepted. */
const SIGNED_IN_TEXT = /\b(?:sign(?:ed|ing)|accept(?:ed|ing))\b[^.!?\n]{0,30}\boffer|\boffer\b[^.!?\n]{0,25}\b(?:signed|accepted)\b/i;

/** I-9, W-4, direct deposit forms and the like. `fee` is true when the same sentence asks for a charge. */
export function earlyPaperwork(text: string): { quote: string; fee: boolean } | null {
  if (SIGNED_IN_TEXT.test(text)) return null;
  const m = firstMatch(text, PAPERWORK, true);
  if (!m) return null;
  const quote = snippetAround(text, m.index, m.index + m.match.length);
  return { quote, fee: Boolean(firstMatch(quote, [FEE], true)) };
}

const TIME_WORD =
  /\b(?:\d{1,2}(?::\d{2})?\s?(?:a\.?m\.?|p\.?m\.?)|(?:mon|tues|wednes|thurs|fri|satur|sun)day|tomorrow|today|\d{1,2}\/\d{1,2}|(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+\d{1,2})\b/i;
/** The text names an interview with a date or time, and says it is scheduled or asks to confirm it. */
export function namesScheduledInterview(text: string): boolean {
  return /\binterview\b/i.test(text) && /\b(?:scheduled|booked|confirm\w*)\b/i.test(text) && TIME_WORD.test(text);
}

/** The message asks to get your date of birth or a voided check back by reply. A signed offer makes it paperwork. */
const DETAILS_BY_REPLY = [
  /\b(?:reply|respond|text|email|send)\b[^.!?\n]{0,60}?\b(?:date of birth|dob|voided (?:check|cheque))\b/i,
  // Typing it into a vendor's form is how real onboarding asks.
  { re: /\b(?:share|provide)\b[^.!?\n]{0,60}?\b(?:date of birth|dob|voided (?:check|cheque))\b/i, unless: /\b(?:link|portal|vendor|secure(?:ly)?)\b/i },
];
export function detailsByReply(text: string): string | null {
  if (SIGNED_IN_TEXT.test(text)) return null;
  const m = firstMatch(text, DETAILS_BY_REPLY, true);
  return m ? snippetAround(text, m.index, m.index + m.match.length) : null;
}

/** Big employers scammers name, with the domains they really write from. */
const BRAND_DOMAINS: Record<string, string[]> = {
  Amazon: ["amazon.com", "amazon.jobs", "aboutamazon.com", "amazon.co.uk", "amazon.ca", "amazon.in", "amazon.de", "aws.com"],
  Google: ["google.com", "withgoogle.com"],
  Microsoft: ["microsoft.com"],
  Apple: ["apple.com"],
  Meta: ["meta.com", "metacareers.com", "fb.com", "facebook.com"],
  Netflix: ["netflix.com"],
  Tesla: ["tesla.com"],
  Walmart: ["walmart.com", "wal-mart.com"],
};
// The writer must call themselves the brand's hiring side; naming the brand is not a claim.
const BRAND_CLAIM = new RegExp(
  String.raw`\b(?:this is|i am|i['’]m|we are|we['’]re)\s+(?:(?:(?!partner|work)\w+\s+)?(?:from|with|at)\s+)?(?:the\s+)?(${Object.keys(BRAND_DOMAINS).join("|")})(?:['’]s)?\s+(?:(?:university|campus|global)\s+)?(?:recruiting|recruitment|hiring|talent|hr|human resources|careers)\b`,
  "i",
);
export function claimedBrand(text: string): { brand: string; domains: string[]; quote: string } | null {
  const m = BRAND_CLAIM.exec(text);
  if (!m) return null;
  const brand = Object.keys(BRAND_DOMAINS).find((b) => b.toLowerCase() === m[1].toLowerCase())!;
  return { brand, domains: BRAND_DOMAINS[brand], quote: snippetAround(text, m.index, m.index + m[0].length) };
}

/** "Your interview is Tuesday at 2 pm. Reply YES to confirm": a booked time being confirmed, with no money in sight. */
export function confirmsBookedTime(text: string): boolean {
  return (
    /\b(?:yes|y)\b["'”’]?\s+to\s+(?:confirm|keep|hold)\b/i.test(text) &&
    /\b(?:interview|appointment|shift|orientation|session|meeting|call)\b/i.test(text) &&
    TIME_WORD.test(text) &&
    !/\$\s?\d/.test(text)
  );
}

/** Hourly or seasonal on-site hiring, where skipping the interview is common. */
export function isHourlyHiring(text: string): boolean {
  // shortcut: no pay ceiling, since money asks and chat apps are flagged on their own; add one if inflated rates slip through.
  return (
    /\b(?:seasonal|hourly|per hour|an hour)\b|\/\s?(?:hr|hour)\b/i.test(text) &&
    !/\b(?:remote(?:ly)?|from home|home[- ]based|online|weekly|(?:a|per) week)\b/i.test(text)
  );
}
