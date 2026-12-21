"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import GoogleButton from "@/components/GoogleButton";
import type { AuthText } from "@/lib/authText";

export default function SignupForm({ tx, google }: { tx: AuthText; google: boolean }) {
  const router = useRouter();
  const [f, setF] = useState({ name: "", email: "", password: "", businessName: "" });
  const [demo, setDemo] = useState(false); // off by default: real businesses were getting sample data
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const set = (k: string) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value });

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr("");
    const res = await fetch("/api/auth/signup", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ ...f, demo }),
    });
    if (res.ok) router.push("/dashboard");
    else setErr((await res.json()).error || tx.signup_failed);
    setBusy(false);
  }

  return (
    <>
        <form onSubmit={submit}>
          <label className="label">{tx.your_name}</label>
          <input className="input" value={f.name} onChange={set("name")} required />
          <div style={{ height: ".6rem" }} />
          <label className="label">{tx.business_name}</label>
          <input className="input" value={f.businessName} onChange={set("businessName")} required />
          <div style={{ height: ".6rem" }} />
          <label className="label">{tx.email}</label>
          <input className="input" type="email" value={f.email} onChange={set("email")} required />
          <div style={{ height: ".6rem" }} />
          <label className="label">{tx.password}</label>
          <input className="input" type="password" value={f.password} onChange={set("password")} required minLength={6} />
          <label style={{ display: "flex", gap: ".5rem", alignItems: "center", marginTop: ".9rem", fontSize: ".85rem" }}>
            <input type="checkbox" checked={demo} onChange={(e) => setDemo(e.target.checked)} />
            {tx.demo}
          </label>
          {err && <p style={{ color: "var(--red)", fontSize: ".85rem", marginTop: ".75rem" }}>{err}</p>}
          <button className="btn btn-primary" style={{ width: "100%", justifyContent: "center", marginTop: "1.1rem" }} disabled={busy}>
            {busy ? "…" : tx.create}
          </button>
        </form>
        <GoogleButton enabled={google} label={tx.google} or={tx.or} />
        <p className="text-muted" style={{ fontSize: ".85rem", marginTop: "1rem", textAlign: "center" }}>
          {tx.have_account} <Link href="/login" className="link">{tx.login_link}</Link>
        </p>
    </>
  );
}
