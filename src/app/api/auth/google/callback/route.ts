// Google sends the person back here.
import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { get, run } from "@/lib/db";
import { exchangeCode, userForGoogle, signIn, STATE_COOKIE, HANDOFF_MINUTES } from "@/lib/google";
import { page, esc } from "@/lib/googlePage";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const u = new URL(req.url);
  const code = u.searchParams.get("code") || "";
  const state = u.searchParams.get("state") || "";
  const denied = u.searchParams.get("error");

  // ---- App sign-in (Android / Windows): finished in the real browser ----
  if (state.startsWith("h:")) {
    const handle = state.slice(2);
    const h = await get<{ status: string; code: string; created_at: string }>("SELECT status, code, created_at FROM auth_handoffs WHERE handle = ?", [handle]);
    if (!h || h.status !== "waiting" || Date.parse(h.created_at) < Date.now() - HANDOFF_MINUTES * 60_000) {
      return page("সময় শেষ", "এই লগইনের সময় শেষ হয়ে গেছে। অ্যাপে ফিরে আবার “Google দিয়ে লগইন” চাপুন।", 410);
    }
    if (denied || !code) return page("লগইন বাতিল", "Google লগইন বাতিল করা হয়েছে। অ্যাপে ফিরে আবার চেষ্টা করুন।", 400);
    try {
      const g = await exchangeCode(req, code);
      const who = await userForGoogle(g.email, g.name);
      const upd = await run("UPDATE auth_handoffs SET status = 'signed', user_id = ?, business_id = ? WHERE handle = ? AND status = 'waiting'",
        [who.userId, who.businessId || null, handle]);
      if (!upd.changes) return page("সময় শেষ", "অ্যাপে ফিরে আবার চেষ্টা করুন।", 410);
      return page("অ্যাপে কি এই কোড দেখাচ্ছে?", `${g.email} দিয়ে Hishab অ্যাপে লগইন হবে। অ্যাপের স্ক্রিনে এই একই কোড থাকলে নিচের বোতাম চাপুন। না মিললে চাপবেন না।`, 200,
        `<div class="code">${esc(h.code)}</div><form method="post" action="/api/auth/google/confirm"><input type="hidden" name="handle" value="${esc(handle)}"><button>হ্যাঁ, একই কোড — লগইন করুন</button></form>`);
    } catch (e) {
      return page("লগইন হয়নি", (e as Error).message || "Google sign-in failed", 400);
    }
  }

  // ---- Normal browser ----
  const jar = await cookies();
  const expected = jar.get(STATE_COOKIE)?.value;
  jar.delete(STATE_COOKIE);
  if (denied) return NextResponse.redirect(new URL("/login?google=cancel", req.url));
  if (!code || !expected || expected !== state) return NextResponse.redirect(new URL("/login?google=expired", req.url));
  try {
    const g = await exchangeCode(req, code);
    const who = await userForGoogle(g.email, g.name);
    await signIn(req, who.userId, who.businessId);
    return NextResponse.redirect(new URL("/dashboard", req.url));
  } catch {
    return NextResponse.redirect(new URL("/login?google=failed", req.url));
  }
}
