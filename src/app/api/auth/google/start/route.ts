// Normal browser: remember a random state in a cookie, then go to Google.
import { NextResponse } from "next/server";
import { googleAuthUrl, googleEnabled, randomToken, STATE_COOKIE } from "@/lib/google";

export const dynamic = "force-dynamic";
export async function GET(req: Request) {
  if (!googleEnabled()) return NextResponse.redirect(new URL("/login?google=off", req.url));
  const state = "w:" + randomToken();
  const res = NextResponse.redirect(googleAuthUrl(req, state));
  const secure = (req.headers.get("x-forwarded-proto") || new URL(req.url).protocol.replace(":", "")) === "https";
  res.cookies.set(STATE_COOKIE, state, { httpOnly: true, sameSite: "lax", path: "/", maxAge: 600, secure });
  return res;
}
