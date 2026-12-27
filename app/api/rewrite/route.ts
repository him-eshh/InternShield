import { guard } from "@/lib/server/guard";
import { failed, MESSAGES } from "@/lib/server/http";
import { handleEdits } from "@/lib/server/rewriteEdits";

export const maxDuration = 30;

export async function POST(req: Request) {
  try {
    const g = await guard(req, "rewrite");
    if (!g.ok) return g.response;
    if (g.body.mode !== "edits") return failed("error", { status: 400, message: MESSAGES.bad });
    return await handleEdits(g.body);
  } catch {
    return failed("error", { message: "Couldn't draft edits right now. Try again in a minute." });
  }
}
