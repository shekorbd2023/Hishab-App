// Android / Windows app asks: has the browser finished? When yes, this response signs the app in.
import { NextResponse } from "next/server";
import { get, run } from "@/lib/db";
import { signIn, HANDOFF_MINUTES } from "@/lib/google";

export const dynamic = "force-dynamic";
export async function POST(req: Request) {
  const { poll } = (await req.json().catch(() => ({}))) as { poll?: string };
  if (!poll || !/^[a-f0-9]{48}$/.test(poll)) return NextResponse.json({ error: "Bad request" }, { status: 400 });
  const h = await get<{ handle: string; status: string; user_id: string | null; business_id: string | null; created_at: string }>(
    "SELECT handle, status, user_id, business_id, created_at FROM auth_handoffs WHERE poll = ?", [poll]);
  if (!h || Date.parse(h.created_at) < Date.now() - HANDOFF_MINUTES * 60_000) {
    return NextResponse.json({ error: "সময় শেষ — আবার Google দিয়ে লগইন চাপুন।" }, { status: 410 });
  }
  if (h.status !== "confirmed" || !h.user_id) return NextResponse.json({ waiting: true });
  // one use only: delete first, so two polls can't both sign in
  const del = await run("DELETE FROM auth_handoffs WHERE handle = ? AND status = 'confirmed'", [h.handle]);
  if (!del.changes) return NextResponse.json({ waiting: true });
  await signIn(req, h.user_id, h.business_id || undefined);
  return NextResponse.json({ ok: true });
}
