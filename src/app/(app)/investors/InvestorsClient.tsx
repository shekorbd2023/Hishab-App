"use client";
import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { PageHeader } from "@/components/Modal";
import { Kpi, Seg, SearchBox, Empty, useToast } from "@/components/ui";
import { tk, fmtDate } from "@/lib/format";
import { InvestorForm, InvestmentForm, ShareProfit, PhasePill, tenureText, type Inv, type InvestorRow, type Ref } from "./forms";

type Tab = "active" | "matured" | "past" | "all";

export default function InvestorsClient({ canEdit, list, investors, accounts, paidThisYear, today }: {
  canEdit: boolean; list: Inv[]; investors: InvestorRow[]; accounts: Ref[]; paidThisYear: number; today: string;
}) {
  const router = useRouter();
  const { toast, node } = useToast();
  const [modal, setModal] = useState<null | "investor" | "investment" | "share">(null);
  const [backTo, setBackTo] = useState<null | "investment">(null);
  const [tab, setTab] = useState<Tab>("active");
  const [q, setQ] = useState("");

  const live = list.filter((i) => i.status === "active");
  const matured = live.filter((i) => i.matured);
  const soon = live.filter((i) => !i.matured && i.daysLeft <= 30);
  const capital = live.reduce((a, i) => a + i.principal, 0);
  const due = live.reduce((a, i) => a + i.due, 0);
  const avgPct = live.length ? live.reduce((a, i) => a + i.share_pct, 0) : 0;

  const shown = useMemo(() => list.filter((i) =>
    (tab === "all" || (tab === "active" && i.phase === "active") || (tab === "matured" && i.phase === "matured") || (tab === "past" && (i.phase === "closed" || i.phase === "rolled")))
    && (!q || i.investor.toLowerCase().includes(q.toLowerCase()) || String(i.number) === q.replace("#", ""))), [list, tab, q]);
  const withoutInv = investors.filter((v) => !list.some((i) => i.investor_id === v.id));
  const done = (m: string) => { setModal(null); toast(m); router.refresh(); };

  return (
    <div>
      <PageHeader title="Investors · বিনিয়োগকারী" count={investors.length}>
        <button className="btn" onClick={() => setModal("share")}>Share Profit</button>
        {canEdit && <button className="btn" onClick={() => setModal("investor")}>+ Investor</button>}
        {canEdit && <button className="btn btn-primary" onClick={() => setModal(investors.length ? "investment" : "investor")}>+ New Investment</button>}
      </PageHeader>

      <div className="kpis">
        <Kpi value={tk(capital)} label={`Active capital · ${live.length} investment${live.length === 1 ? "" : "s"}`} />
        <Kpi value={`${Math.round(avgPct * 100) / 100}%`} label="Net profit committed to investors" tone={avgPct > 50 ? "neg" : undefined} />
        <Kpi value={tk(due)} label="Profit earned, not yet paid" tone={due > 0 ? "neg" : undefined} />
        <Kpi value={tk(paidThisYear)} label={`Profit shared in ${today.slice(0, 4)}`} tone="pos" />
      </div>

      {(matured.length > 0 || soon.length > 0) && (
        <div className="card" style={{ padding: ".7rem 1rem", marginBottom: "1rem", borderColor: "var(--amber)", display: "grid", gap: ".35rem" }}>
          {matured.map((i) => (
            <div key={i.id} className="row" style={{ justifyContent: "space-between", gap: ".5rem", flexWrap: "wrap" }}>
              <span>⏰ <b>{i.investor}</b> #{i.number} matured on {fmtDate(i.end_date)} — {tk(i.principal)}{i.due > 0 ? ` + ${tk(i.due)} profit due` : ""}. Pay back or roll over.</span>
              <Link className="btn" href={`/investors/${i.investor_id}`}>Open</Link>
            </div>
          ))}
          {soon.map((i) => <div key={i.id} className="sub">⌛ {i.investor} #{i.number} ends in {i.daysLeft} day{i.daysLeft === 1 ? "" : "s"} ({fmtDate(i.end_date)}).</div>)}
        </div>
      )}

      <div className="row" style={{ justifyContent: "space-between", gap: ".5rem", flexWrap: "wrap", marginBottom: ".6rem" }}>
        <Seg value={tab} onChange={setTab} options={[{ v: "active", l: "Active" }, { v: "matured", l: `Matured${matured.length ? ` (${matured.length})` : ""}` }, { v: "past", l: "Closed / Rolled" }, { v: "all", l: "All" }]} />
        <SearchBox value={q} onChange={setQ} placeholder="Search investor…" />
      </div>

      <div className="card" style={{ overflowX: "auto" }}>
        {shown.length === 0 ? (
          <Empty title={list.length ? "Nothing here" : "No investments yet"} text={list.length ? "Try another tab." : "Add an investor, then record their investment: amount, tenure and their % of net profit."} icon="users" />
        ) : (
          <table className="tbl">
            <thead><tr><th>Investor</th><th className="num">Principal</th><th className="num">Share</th><th>Tenure</th><th>Status</th><th className="num">Profit earned</th><th className="num">Paid / reinvested</th><th className="num">Due</th></tr></thead>
            <tbody>
              {shown.map((i) => (
                <tr key={i.id} className="clickable" onClick={() => router.push(`/investors/${i.investor_id}`)}>
                  <td><div style={{ fontWeight: 600 }}>{i.investor}</div><div className="sub">#{i.number}{i.rolled_from_id ? " · rolled over" : ""}</div></td>
                  <td className="num">{tk(i.principal)}</td>
                  <td className="num">{i.share_pct}%</td>
                  <td><div>{fmtDate(i.start_date)} → {fmtDate(i.end_date)}</div><div className="sub">{tenureText(i.start_date, i.end_date)}</div></td>
                  <td><PhasePill inv={i} /></td>
                  <td className="num">{tk(i.earned)}</td>
                  <td className="num">{tk(i.profitPaid + i.profitReinvested)}</td>
                  <td className={`num ${i.due > 0 ? "neg" : ""}`}>{tk(i.due)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {withoutInv.length > 0 && (
        <div style={{ marginTop: "1rem" }}>
          <div className="sub" style={{ marginBottom: ".4rem" }}>Investors without an investment</div>
          <div style={{ display: "flex", gap: ".4rem", flexWrap: "wrap" }}>
            {withoutInv.map((v) => <Link key={v.id} href={`/investors/${v.id}`} className="chip">{v.name}</Link>)}
          </div>
        </div>
      )}

      <div className="sub" style={{ fontSize: ".78rem", marginTop: "1rem" }}>
        Profit earned = each investor&apos;s % of the business&apos;s net profit (Profit &amp; Loss, FIFO) from the start of their term to today. Use “Share Profit” to pay it or add it to their principal.
        Money received and paid here is counted in the chosen account&apos;s balance; investor money is capital, not income or expense, so it does not change net profit.
      </div>

      {modal === "investor" && <InvestorForm onClose={() => { setModal(backTo); setBackTo(null); }} onSaved={() => { const b = backTo; setBackTo(null); router.refresh(); if (b) setModal(b); else done("Investor added"); }} />}
      {modal === "investment" && <InvestmentForm investors={investors} accounts={accounts} onClose={() => setModal(null)} onSaved={() => done("Investment saved")} onNewInvestor={() => { setBackTo("investment"); setModal("investor"); }} />}
      {modal === "share" && <ShareProfit canEdit={canEdit} onClose={() => setModal(null)} onSaved={() => done("Profit share recorded")} />}
      {node}
    </div>
  );
}
