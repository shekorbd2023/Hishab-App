// "Continue with Google" (OAuth 2.0 authorization-code flow, no extra packages).
//
//  • Normal browser: /api/auth/google/start → Google → /api/auth/google/callback → signed in.
//  • Android app (Capacitor) and Windows app (Electron): Google refuses to sign in inside an embedded
//    window, so the app opens Google in the phone's / PC's real browser (handoff) and polls
//    /api/auth/google/poll with a secret only it knows. The browser page shows a short code that the
//    app also shows, and the person confirms it — so a link someone else sent can't sign them in for that person.
//
// Env: GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET (Vercel). Optional GOOGLE_REDIRECT_BASE (e.g. https://hishab-six.vercel.app).
import { randomBytes, randomInt } from "node:crypto";
import { cookies } from "next/headers";
import { get, run } from "./db";
import { uid, nowIso, hashPassword } from "./util";
import { createSession, createBusinessForUser, SESSION_COOKIE, BUSINESS_COOKIE, cookieOpts } from "./auth";

export const googleEnabled = () => !!(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET);

export function baseUrl(req: Request): string {
  if (process.env.GOOGLE_REDIRECT_BASE) return process.env.GOOGLE_REDIRECT_BASE.replace(/\/$/, "");
  const u = new URL(req.url);
  const host = req.headers.get("x-forwarded-host") || u.host;
  const proto = req.headers.get("x-forwarded-proto") || u.protocol.replace(":", "");
  return `${proto}://${host}`;
}
export const redirectUri = (req: Request) => `${baseUrl(req)}/api/auth/google/callback`;

export function googleAuthUrl(req: Request, state: string): string {
  const p = new URLSearchParams({
    client_id: process.env.GOOGLE_CLIENT_ID || "",
    redirect_uri: redirectUri(req),
    response_type: "code",
    scope: "openid email profile",
    state,
    prompt: "select_account",
  });
  return `https://accounts.google.com/o/oauth2/v2/auth?${p}`;
}

export const randomToken = () => randomBytes(24).toString("hex");
export const shortCode = () => String(randomInt(1000, 10000));

/** Exchanges the code with Google (server to server, over HTTPS) and returns the verified email + name. */
export async function exchangeCode(req: Request, code: string): Promise<{ email: string; name: string }> {
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code, client_id: process.env.GOOGLE_CLIENT_ID || "", client_secret: process.env.GOOGLE_CLIENT_SECRET || "",
      redirect_uri: redirectUri(req), grant_type: "authorization_code",
    }),
  });
  const tok = (await res.json().catch(() => ({}))) as { id_token?: string; error?: string };
  if (!res.ok || !tok.id_token) throw new Error("Google sign-in failed" + (tok.error ? ` (${tok.error})` : ""));
  // The id_token came straight from Google's token endpoint over TLS, so its claims can be read directly
  // (Google's documented exception to signature checking); audience, issuer and expiry are still checked.
  const claims = JSON.parse(Buffer.from(tok.id_token.split(".")[1], "base64url").toString("utf8")) as {
    aud?: string; iss?: string; exp?: number; email?: string; email_verified?: boolean | string; name?: string;
  };
  if (claims.aud !== process.env.GOOGLE_CLIENT_ID) throw new Error("Google sign-in failed (audience)");
  if (claims.iss !== "https://accounts.google.com" && claims.iss !== "accounts.google.com") throw new Error("Google sign-in failed (issuer)");
  if (!claims.exp || claims.exp * 1000 < Date.now()) throw new Error("Google sign-in failed (expired)");
  if (!claims.email || !(claims.email_verified === true || claims.email_verified === "true")) throw new Error("This Google account's email is not verified.");
  return { email: claims.email.trim().toLowerCase(), name: (claims.name || claims.email.split("@")[0]).trim() };
}

/** Existing account with that email → that account. Otherwise a new account with its own empty business. */
export async function userForGoogle(email: string, name: string): Promise<{ userId: string; businessId?: string }> {
  const u = await get<{ id: string }>("SELECT id FROM users WHERE email = ?", [email]);
  if (u) return { userId: u.id };
  const userId = uid();
  // random password nobody knows: they sign in with Google (or set one later with "Forgot password")
  await run("INSERT INTO users (id, email, name, password_hash, created_at) VALUES (?,?,?,?,?)",
    [userId, email, name, hashPassword(randomBytes(24).toString("hex")), nowIso()]);
  const businessId = await createBusinessForUser(userId, `${name}-এর ব্যবসা`);
  return { userId, businessId };
}

/** Signs the browser in (sets the same cookies as the email/password login). */
export async function signIn(req: Request, userId: string, businessId?: string) {
  const token = await createSession(userId);
  const jar = await cookies();
  jar.set(SESSION_COOKIE, token, cookieOpts(req));
  if (businessId) jar.set(BUSINESS_COOKIE, businessId, cookieOpts(req, false));
}

export const HANDOFF_MINUTES = 10;
export const STATE_COOKIE = "hishab_g_state";
