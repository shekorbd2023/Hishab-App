// Android / Windows app: start a sign-in that finishes in the real browser (see src/lib/google.ts).
import { NextResponse } from "next/server";
import { run } from "@/lib/db";
import { nowIso } from "@/lib/util";
import { googleAuthUrl, googleEnabled, randomToken, shortCode, HANDOFF_MINUTES } from "@/lib/google";

export const dynamic = "force-dynamic";
export async function POST(req: Request) {
  if (!googleEnabled()) return NextResponse.json({ error: "Google login is not set up yet." }, { status: 503 });
  const handle = randomToken(), poll = randomToken(), code = shortCode();
  const old = new Date(Date.now() - HANDOFF_MINUTES * 60_000).toISOString();
  await run("DELETE FROM auth_handoffs WHERE created_at < ?", [old]);
  await run("INSERT INTO auth_handoffs (handle, poll, code, created_at) VALUES (?,?,?,?)", [handle, poll, code, nowIso()]);
  return NextResponse.json({ poll, code, url: googleAuthUrl(req, "h:" + handle) });
}
