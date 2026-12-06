"use client";
// "Continue with Google". In a normal browser it goes straight to Google. Inside the Android app
// (Capacitor) or the Windows app (Electron) Google won't sign in, so Google opens in the real browser
// and this screen waits, showing a code the person confirms there (see src/lib/google.ts).
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";

function inApp(): boolean {
  if (typeof window === "undefined") return false;
  const cap = (window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor;
  return !!cap?.isNativePlatform?.() || /Electron\//.test(navigator.userAgent) || /; wv\)/.test(navigator.userAgent);
}

export default function GoogleButton() {
  const router = useRouter();
  const [enabled, setEnabled] = useState(false);
  const [wait, setWait] = useState<{ code: string } | null>(null);
  const [err, setErr] = useState("");
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    fetch("/api/auth/google/enabled").then((r) => r.json()).then((d) => setEnabled(!!d.enabled)).catch(() => {});
    const q = new URLSearchParams(window.location.search).get("google");
    if (q === "failed") setErr("Google দিয়ে লগইন হয়নি। আবার চেষ্টা করুন।");
    if (q === "expired") setErr("সময় শেষ — আবার চেষ্টা করুন।");
    return () => { if (timer.current) clearInterval(timer.current); };
  }, []);

  async function start() {
    setErr("");
    if (!inApp()) { window.location.href = "/api/auth/google/start"; return; }
    const r = await fetch("/api/auth/google/handoff", { method: "POST" }).catch(() => null);
    const d = r ? ((await r.json().catch(() => ({}))) as { poll?: string; code?: string; url?: string; error?: string }) : {};
    if (!r?.ok || !d.poll || !d.url) { setErr(d.error || "ইন্টারনেট সংযোগ দেখুন।"); return; }
    setWait({ code: d.code || "" });
    // Capacitor and Electron open other websites (accounts.google.com) in the real browser.
    window.location.assign(d.url);
    const until = Date.now() + 10 * 60_000;
    timer.current = setInterval(async () => {
      if (Date.now() > until) { clearInterval(timer.current!); setWait(null); setErr("সময় শেষ — আবার চেষ্টা করুন।"); return; }
      const p = await fetch("/api/auth/google/poll", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ poll: d.poll }) }).catch(() => null);
      if (!p) return;
      const j = (await p.json().catch(() => ({}))) as { ok?: boolean; waiting?: boolean; error?: string };
      if (j.ok) { clearInterval(timer.current!); router.replace("/dashboard"); return; }
      if (j.error) { clearInterval(timer.current!); setWait(null); setErr(j.error); }
    }, 2000);
  }

  if (!enabled) return null;
  return (
    <div style={{ marginTop: "1rem" }}>
      <div style={{ display: "flex", alignItems: "center", gap: ".6rem", color: "var(--muted)", fontSize: ".8rem", margin: ".2rem 0 .8rem" }}>
        <span style={{ flex: 1, height: 1, background: "var(--border)" }} />or<span style={{ flex: 1, height: 1, background: "var(--border)" }} />
      </div>
      {wait ? (
        <div className="card" style={{ padding: "1rem", textAlign: "center", fontSize: ".9rem" }}>
          <div>ব্রাউজারে Google দিয়ে লগইন করুন। সেখানে এই কোডটা মিলিয়ে <b>“হ্যাঁ, লগইন করুন”</b> চাপুন:</div>
          <div style={{ fontSize: 34, fontWeight: 800, letterSpacing: ".3em", color: "var(--brand)", margin: ".6rem 0" }}>{wait.code}</div>
          <div className="text-muted" style={{ fontSize: ".8rem" }}>তারপর এখানে ফিরে আসুন — নিজে থেকেই খুলে যাবে।</div>
          <button type="button" className="btn" style={{ marginTop: ".7rem" }} onClick={() => { if (timer.current) clearInterval(timer.current); setWait(null); }}>বাতিল</button>
        </div>
      ) : (
        <button type="button" className="btn" onClick={start} style={{ width: "100%", justifyContent: "center", gap: ".6rem", background: "#fff", color: "#1f2937", border: "1px solid var(--border)" }}>
          <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden><path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z"/><path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/><path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z"/><path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z"/></svg>
          Continue with Google
        </button>
      )}
      {err && <p style={{ color: "var(--red)", fontSize: ".85rem", marginTop: ".6rem" }}>{err}</p>}
    </div>
  );
}
