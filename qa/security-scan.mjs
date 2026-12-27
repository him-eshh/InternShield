// Pre-push check: `npm run security`. Scans tracked files and every line ever added in this branch's history for
// keys, private files and personal details. Matches are masked. Exits 1 on any finding, so a push can wait on it.
import { execFileSync } from "node:child_process";

const git = (...args) => execFileSync("git", args, { encoding: "utf8", maxBuffer: 1 << 30 });
const config = (key) => { try { return git("config", key).trim(); } catch { return ""; } };
const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const SECRETS = [
  ["Groq key", /\bgsk_[A-Za-z0-9]{20,}/],
  ["Tavily key", /\btvly-[A-Za-z0-9_-]{16,}/],
  ["OpenAI or Anthropic key", /\bsk-[A-Za-z0-9_-]{20,}/],
  ["GitHub token", /\b(?:gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,})/],
  ["AWS key", /\bAKIA[0-9A-Z]{16}\b/],
  ["Google key", /\bAIza[0-9A-Za-z_-]{35}/],
  ["Slack token", /\bxox[abprs]-[A-Za-z0-9-]{10,}/],
  ["Private key", /-----BEGIN (?:[A-Z]+ )?PRIVATE KEY-----/],
  ["Token (JWT)", /\beyJ[A-Za-z0-9_-]{15,}\.eyJ[A-Za-z0-9_-]{15,}\.[A-Za-z0-9_-]{10,}/],
  ["Filled-in secret", /\b[A-Z][A-Z0-9_]*(?:API_KEY|SECRET|TOKEN|PASSWORD)["']?\s*[:=]\s*["']?(?!process\b|test|fake|your|example|undefined|null)[A-Za-z0-9_-]{16,}/],
];
const PERSONAL = [["Computer path", /\b[A-Za-z]:[\\/]+Users[\\/]+(?!<|you\b|name\b|user\b|example\b)[\w.-]+|(?<![\w.])\/(?:home|Users)\/(?!<|you\b|name\b|user\b|example\b)[a-z][\w.-]+\//]];
// Read from this computer's git settings, so no personal detail is written in this file.
const email = config("user.email");
if (email) PERSONAL.push(["Your git email", new RegExp(escape(email), "i")]);
const PRIVATE_FILES = /(?:^|\/)(?:\.env(?!\.example$)[^/]*|learner-profile\.md|[^/]+\.(?:pem|p12|pfx|key))$|^qa\/live-.*(?:\.json|shots\/)/;

const found = new Set();
const known = new Set(); // personal details in commits already on GitHub: reported, but holding back a push can't undo them
function check(where, line, published = false) {
  for (const [kind, re] of [...SECRETS, ...PERSONAL]) {
    const m = re.exec(line);
    if (m) (published && PERSONAL.some(([k]) => k === kind) ? known : found).add(`${kind} | ${where} | ${m[0].slice(0, 6)}… (${m[0].length} characters)`);
  }
}

const files = git("ls-files", "-z").split("\0").filter(Boolean);
for (const f of files) if (PRIVATE_FILES.test(f)) found.add(`Private file tracked | ${f}`);
// -I skips binaries; an empty pattern prints every line as file:line:text. Staged content is what a commit would hold.
for (const row of git("grep", "-I", "--cached", "-n", "").split("\n")) {
  const m = /^(.+?):(\d+):(.*)$/.exec(row);
  if (m) check(`${m[1]}:${m[2]}`, m[3]);
}

let published = new Set();
try { published = new Set(git("rev-list", "origin/main").split("\n")); } catch { /* nothing pushed yet */ }
let commit = "", file = "";
// --cc also shows lines that only a merge commit introduced.
for (const line of git("log", "-p", "--cc", "--no-color", "--no-ext-diff", "--format=commit %H", "HEAD").split("\n")) {
  if (/^commit [0-9a-f]{40}$/.test(line)) commit = line.slice(7);
  else if (line.startsWith("+++ ")) {
    file = line.replace(/^\+\+\+ (?:b\/)?/, "");
    if (PRIVATE_FILES.test(file)) found.add(`Private file in history | ${commit} ${file}`);
  } else if (line.startsWith("+")) check(`history ${commit.slice(0, 7)} ${file}`, line.slice(1), published.has(commit));
}

// Binary files have no "+++" line in the patch, so check names (and commit messages) on their own.
for (const line of git("log", "-m", "--name-only", "--format=commit %H%n%B", "HEAD").split("\n")) {
  if (/^commit [0-9a-f]{40}$/.test(line)) commit = line.slice(7);
  else {
    if (PRIVATE_FILES.test(line)) found.add(`Private file in history | ${commit} ${line}`);
    check(`commit message or file name ${commit.slice(0, 7)}`, line, published.has(commit));
  }
}

for (const hit of known) console.log(`Already public: ${hit}`);
for (const hit of found) console.log(hit);
console.log(found.size ? `\nFAILED: ${found.size} finding(s). Do not push.` : `PASSED: ${files.length} tracked files and the full history. Images need a look by eye.`);
process.exit(found.size ? 1 : 0);
