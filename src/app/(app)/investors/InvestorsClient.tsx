"use client";
import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { PageHeader } from "@/components/Modal";
import { Kpi, Seg, SearchBox, Empty, useToast, MoreButton } from "@/components/ui";
import { tk, fmtDate } from "@/lib/format";
import { InvestorForm, InvestmentForm, ShareProfit, SchemeForm, PhasePill, tenureText, type Inv, type InvestorRow, type Ref, type SchemeRow } from "./forms";

type Tab = "active" | "matured" | "past" | "all";

export default function InvestorsClient({ canEdit, list, investors, accounts, schemes, paidThisYear, today }: {
  canEdit: boolean; list: Inv[]; investors: InvestorRow[]; accounts: Ref[]; schemes: SchemeRow[]; paidThisYear: number; today: string;
}) {
  const router = useRouter();
  const { toast, node } = useToast();
  const [modal, setModal] = useState<null | "investor" | "investment" | "share" | "scheme">(null);
  const [editScheme, setEditScheme] = useState<SchemeRow | null>(null);
  const [backTo, setBackTo] = useState<null | "investment">(null);
  const [tab, setTab] = useState<Tab>("active");
  const [q, setQ] = useState("");

  const live = list.filter((i) => i.status === "active");
  const matured = live.filter((i) => i.matured);
  const soon = live.filter((i) => !i.matured && i.daysLeft <= 30);
  const capital = live.reduce((a, i) => a + i.principal, 0);
  const due = live.reduce((a, i) => a + i.due, 0);
  // fixed-% investments add their own %; each scheme counts its pool % once
  const avgPct = live.filter((i) => !i.scheme_id).reduce((a, i) => a + i.share_pct, 0) + schemes.filter((s) => live.some((i) => i.scheme_id === s.id)).reduce((a, s) => a + s.pool_pct, 0);

  const shown = useMemo(() => list.filter((i) =>
    (tab === "all" || (tab === "active" && i.phase === "active") || (tab === "matured" && i.phase === "matured") || (tab === "past" && (i.phase === "closed" || i.phase === "rolled")))
    && (!q || i.investor.toLowerCase().includes(q.toLowerCase()) || String(i.number) === q.replace("#", ""))), [list, tab, q]);
  const withoutInv = investors.filter((v) => !list.some((i) => i.investor_id === v.id));
  const done = (m: string) => { setModal(null); toast(m); router.refresh(); };

  return (
    <div>
      <PageHeader title="বিনিয়োগকারী · Investors" count={investors.length}>
        {canEdit && <button className="btn btn-primary" onClick={() => setModal(investors.length ? "investment" : "investor")}>+ নতুন বিনিয়োগ</button>}
        <button className="btn" onClick={() => setModal("share")}>লাভ দিন</button>
        {canEdit && <MoreButton items={[
          { label: "নতুন investor যোগ", icon: "plus", onClick: () => setModal("investor") },
          { label: "নতুন scheme (মুদারাবা পুল)", icon: "plus", onClick: () => { setEditScheme(null); setModal("scheme"); } },
        ]} />}
      </PageHeader>

      <div className="kpis">
        <Kpi value={tk(capital)} label={`ব্যবসায় investor-দের টাকা · ${live.length}টি বিনিয়োগ`} />
        <Kpi value={tk(due)} label="লাভ পাওনা (এখনো দেওয়া হয়নি)" tone={due > 0 ? "neg" : undefined} />
        <Kpi value={tk(paidThisYear)} label={`${today.slice(0, 4)}-এ লাভ দেওয়া হয়েছে`} tone="pos" />
        <Kpi value={`${Math.round(avgPct * 100) / 100}%`} label="নেট লাভের যত % investor-দের" tone={avgPct > 50 ? "neg" : undefined} />
      </div>

      {schemes.length > 0 && (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(260px, 1fr))", gap: ".7rem", marginBottom: "1rem" }}>
          {schemes.map((s) => (
            <div key={s.id} className="card" style={{ padding: ".8rem 1rem" }}>
              <div className="row" style={{ justifyContent: "space-between", gap: ".4rem" }}>
                <div style={{ fontWeight: 700 }}>{s.name}</div>
                {canEdit && <button className="btn" style={{ padding: ".15rem .5rem" }} onClick={() => { setEditScheme(s); setModal("scheme"); }}>Edit</button>}
              </div>
              <div className="sub">{fmtDate(s.start_date)} → {fmtDate(s.end_date)}</div>
              <div style={{ marginTop: ".4rem", fontSize: ".9rem" }}>Investor-রা পাবেন নেট লাভের <b>{s.pool_pct}%</b> · ব্যবসা রাখবে {Math.round((100 - s.pool_pct) * 100) / 100}%</div>
              <div className="sub" style={{ marginTop: ".2rem" }}>{s.members || 0}টি বিনিয়োগ · মূলধন {tk(s.capital || 0)}</div>
            </div>
          ))}
        </div>
      )}

      {(matured.length > 0 || soon.length > 0) && (
        <div className="card" style={{ padding: ".7rem 1rem", marginBottom: "1rem", borderColor: "var(--amber)", display: "grid", gap: ".35rem" }}>
          {matured.map((i) => (
            <div key={i.id} className="row" style={{ justifyContent: "space-between", gap: ".5rem", flexWrap: "wrap" }}>
              <span>⏰ <b>{i.investor}</b>-এর মেয়াদ {fmtDate(i.end_date)}-এ শেষ — {tk(i.principal)}{i.due > 0 ? ` + লাভ ${tk(i.due)}` : ""}। নতুন মেয়াদে রাখুন বা ফেরত দিন।</span>
              <Link className="btn" href={`/investors/${i.investor_id}`}>খুলুন</Link>
            </div>
          ))}
          {soon.map((i) => <div key={i.id} className="sub">⌛ {i.investor}-এর মেয়াদ {i.daysLeft} দিন পর শেষ ({fmtDate(i.end_date)})।</div>)}
        </div>
      )}

      <div className="row" style={{ justifyContent: "space-between", gap: ".5rem", flexWrap: "wrap", marginBottom: ".6rem" }}>
        <Seg value={tab} onChange={setTab} options={[{ v: "active", l: "চলছে" }, { v: "matured", l: `মেয়াদ শেষ${matured.length ? ` (${matured.length})` : ""}` }, { v: "past", l: "আগের" }, { v: "all", l: "সব" }]} />
        <SearchBox value={q} onChange={setQ} placeholder="নাম দিয়ে খুঁজুন…" />
      </div>

      <div className="card" style={{ overflowX: "auto" }}>
        {shown.length === 0 ? (
          <Empty title={list.length ? "এখানে কিছু নেই" : "এখনো কোনো বিনিয়োগ নেই"} text={list.length ? "অন্য ট্যাব দেখুন।" : "“+ নতুন বিনিয়োগ” চেপে investor-এর নাম, টাকা, মেয়াদ আর লাভের % লিখুন।"} icon="users" />
        ) : (
          <table className="tbl">
            <thead><tr><th>Investor</th><th className="num">মূলধন</th><th className="num">লাভের ভাগ</th><th className="m-hide">মেয়াদ</th><th>অবস্থা</th><th className="num m-hide">লাভ হয়েছে</th><th className="num m-hide">দেওয়া হয়েছে</th><th className="num">পাওনা</th></tr></thead>
            <tbody>
              {shown.map((i) => (
                <tr key={i.id} className="clickable" onClick={() => router.push(`/investors/${i.investor_id}`)}>
                  <td><div style={{ fontWeight: 600 }}>{i.investor}</div><div className="sub">#{i.number}</div></td>
                  <td className="num">{tk(i.principal)}</td>
                  <td className="num">{i.scheme ? <><div>{Math.round(i.effPct * 100) / 100}%</div><div className="sub" style={{ fontSize: ".72rem" }}>{i.scheme}</div></> : `${i.share_pct}%`}</td>
                  <td className="m-hide"><div>{fmtDate(i.start_date)} → {fmtDate(i.end_date)}</div><div className="sub">{tenureText(i.start_date, i.end_date)}</div></td>
                  <td><PhasePill inv={i} /></td>
                  <td className="num m-hide">{tk(i.earned)}</td>
                  <td className="num m-hide">{tk(i.profitPaid + i.profitReinvested)}</td>
                  <td className={`num ${i.due > 0 ? "neg" : ""}`}>{tk(i.due)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {withoutInv.length > 0 && (
        <div style={{ marginTop: "1rem" }}>
          <div className="sub" style={{ marginBottom: ".4rem" }}>যাদের এখন কোনো বিনিয়োগ নেই</div>
          <div style={{ display: "flex", gap: ".4rem", flexWrap: "wrap" }}>
            {withoutInv.map((v) => <Link key={v.id} href={`/investors/${v.id}`} className="chip">{v.name}</Link>)}
          </div>
        </div>
      )}

      <div className="sub" style={{ fontSize: ".78rem", marginTop: "1rem", lineHeight: 1.6 }}>
        লাভ হয়েছে = ব্যবসার নেট লাভ × investor-এর %, মেয়াদের শুরু থেকে আজ পর্যন্ত। Scheme হলে পুরো পুল ভাগ হয় প্রত্যেকের টাকা × দিন অনুপাতে।
        Investor-এর টাকা ব্যবসার মূলধন, আয় বা খরচ নয়। তাই এতে নেট লাভ বদলায় না।
      </div>

      {modal === "investor" && <InvestorForm onClose={() => { setModal(backTo); setBackTo(null); }} onSaved={() => { const b = backTo; setBackTo(null); router.refresh(); if (b) setModal(b); else done("Investor added"); }} />}
      {modal === "scheme" && <SchemeForm initial={editScheme || undefined} onClose={() => setModal(null)} onSaved={() => done("Scheme saved")} />}
      {modal === "investment" && <InvestmentForm investors={investors} accounts={accounts} schemes={schemes} committedPct={avgPct} onClose={() => setModal(null)} onSaved={() => done("Investment saved")} onNewInvestor={() => { setBackTo("investment"); setModal("investor"); }} />}
      {modal === "share" && <ShareProfit canEdit={canEdit} onClose={() => setModal(null)} onSaved={() => done("Profit share recorded")} />}
      {node}
    </div>
  );
}
