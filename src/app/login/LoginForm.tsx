"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import GoogleButton from "@/components/GoogleButton";
import type { AuthText } from "@/lib/authText";

export default function LoginForm({ tx, google }: { tx: AuthText; google: boolean }) {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get("reset")) setNotice(tx.reset_done);
  }, [tx.reset_done]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr("");
    const res = await fetch("/api/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email, password }),
    });
    if (res.ok) router.push("/dashboard");
    else setErr((await res.json()).error || tx.login_failed);
    setBusy(false);
  }

  return (
    <>
      <form onSubmit={submit}>
        <label className="label">{tx.email}</label>
        <input className="input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
        <div style={{ height: ".75rem" }} />
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline" }}>
          <label className="label">{tx.password}</label>
          <Link href="/forgot-password" className="link" style={{ fontSize: ".8rem" }}>{tx.forgot}</Link>
        </div>
        <input className="input" type="password" value={password} onChange={(e) => setPassword(e.target.value)} required />
        {notice && <p style={{ color: "var(--green, #16a34a)", fontSize: ".85rem", marginTop: ".75rem" }}>{notice}</p>}
        {err && <p style={{ color: "var(--red)", fontSize: ".85rem", marginTop: ".75rem" }}>{err}</p>}
        <button className="btn btn-primary" style={{ width: "100%", justifyContent: "center", marginTop: "1.25rem" }} disabled={busy}>
          {busy ? "…" : tx.login}
        </button>
      </form>
      <GoogleButton enabled={google} label={tx.google} or={tx.or} />
      <p className="text-muted" style={{ fontSize: ".85rem", marginTop: "1rem", textAlign: "center" }}>
        {tx.no_account} <Link href="/signup" className="link">{tx.signup}</Link>
      </p>
    </>
  );
}
