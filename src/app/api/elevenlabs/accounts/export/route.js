import { NextResponse } from "next/server";
import { exportElevenAccounts } from "@/lib/elevenlabs/service";
import { errorResponse } from "../../_errors";

export const dynamic = "force-dynamic";

/**
 * GET /api/elevenlabs/accounts/export?format=json|txt&sessions=1
 * Returns plain API keys as a download. Behind the dashboard auth guard; never cached.
 * JSON carries each account's Chrome login bundle unless sessions=0, so importing the
 * file on another 9router restores the login and the Akses button opens signed in.
 */
export async function GET(request) {
  try {
    const params = new URL(request.url).searchParams;
    const format = params.get("format") === "txt" ? "txt" : "json";
    // TXT is one line per account (name|apiKey); it has nowhere to put a session.
    const withSession = format === "json" && params.get("sessions") !== "0";
    const accounts = await exportElevenAccounts({ withSession });
    const stamp = new Date().toISOString().slice(0, 10);
    const body =
      format === "txt"
        ? `# ElevenLabs accounts (name|apiKey), exported ${stamp}\n${accounts.map((a) => `${a.name}|${a.apiKey}`).join("\n")}\n`
        : JSON.stringify({ exportedAt: new Date().toISOString(), withSession, accounts }, null, 2);
    return new NextResponse(body, {
      headers: {
        "Content-Type": format === "txt" ? "text/plain; charset=utf-8" : "application/json; charset=utf-8",
        "Content-Disposition": `attachment; filename="elevenlabs-accounts-${stamp}.${format}"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    return errorResponse(error);
  }
}
