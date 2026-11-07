"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Kpi, MoreButton, post, useToast, BackButton } from "@/components/ui";
import { tk, fmtDate } from "@/lib/format";
import { InvestorForm, InvestmentForm, ShareProfit, RollOverForm, CloseForm, EditTermForm, PhasePill, tenureText, type Inv, type InvestorRow, type Ref } from "../forms";

type Move = { id: string; investment_id: string; kind: string; amount: number; date: string; account_id: string | null; account: string | null; period_from: string | null; period_to: string | null; net_profit: number | null; share_pct: number | null; note: string | null; created_at: string };

const LABEL: Record<string, string> = {
  capital_in: "Investment received", rollover_in: "Rolled over from previous term", profit_paid: "Profit paid",
  profit_reinvested: "Profit added to principal", principal_return: "Principal paid back", rollover_out: "Rolled over to next term",
};
// from the investor's side: + money the business holds for them, − money they took out
const SIGN: Record<string, number> = { capital_in: 1, rollover_in: 1, profit_reinvested: 1, profit_paid: 0, principal_return: -1, rollover_out: -1 };

export default function InvestorDetail({ canEdit, investor, list, moves, accounts, investors, business, today }: {
  canEdit: boolean; investor: InvestorRow & { created_at: string }; list: Inv[]; moves: Move[]; accounts: Ref[]; investors: Ref[];
  business: { name: string; phone: string | null; address: string | null }; today: string;
}) {
  const router = useRouter();
  const { toast, node } = useToast();
  const [modal, setModal] = useState<null | { k: "edit" | "new" | "share" } | { k: "roll" | "close" | "terms"; inv: Inv }>(null);
  const done = (m: string) => { setModal(null); toast(m); router.refresh(); };
  const live = list.filter((i) => i.status === "active");
  const invested = live.reduce((a, i) => a + i.principal, 0);
  const totalProfit = list.reduce((a, i) => a + i.profitPaid + i.profitReinvested, 0);
  const due = live.reduce((a, i) => a + i.due, 0);
  const cashIn = moves.filter((m) => m.kind === "capital_in").reduce((a, m) => a + m.amount, 0);

  async function del(op: string, id: string, msg: string) {
    if (!confirm(msg)) return;
    const { ok, data } = await post("/api/investors", { op, id });
    if (!ok) { toast(data.error || "Could not delete"); return; }
    if (op === "delete_investor") router.push("/investors"); else done("Deleted");
  }

  return (
    <div className="inv-detail">
      <div className="page-head no-print">
        <div className="row" style={{ gap: ".5rem" }}><BackButton href="/investors" /><h1 className="page-title">{investor.name}</h1></div>
        <div style={{ display: "flex", gap: ".45rem", flexWrap: "wrap" }}>
          <button className="btn" onClick={() => window.print()}>Print Statement</button>
          {canEdit && <button className="btn" onClick={() => setModal({ k: "share" })}>Share Profit</button>}
          {canEdit && <button className="btn btn-primary" onClick={() => setModal({ k: "new" })}>+ Investment</button>}
          {canEdit && <MoreButton items={[
            { label: "Edit investor", icon: "edit", onClick: () => setModal({ k: "edit" }) },
            { label: "Delete investor", icon: "trash", danger: true, onClick: () => del("delete_investor", investor.id, `Delete ${investor.name}?`) },
          ]} />}
        </div>
      </div>

      {/* printable statement header */}
      <div className="print-only" style={{ marginBottom: "1rem" }}>
        <div style={{ fontSize: "20px", fontWeight: 700 }}>{business.name}</div>
        <div className="sub">{[business.address, business.phone].filter(Boolean).join(" · ")}</div>
        <div style={{ marginTop: ".8rem", fontSize: "16px", fontWeight: 700 }}>Investor Statement · বিনিয়োগ বিবরণী</div>
        <div>{investor.name}{investor.phone ? ` · ${investor.phone}` : ""} · as of {fmtDate(today)}</div>
      </div>

      <div className="sub no-print" style={{ marginBottom: ".8rem" }}>{[investor.phone, investor.email, investor.address].filter(Boolean).join(" · ") || "No contact details"}{investor.notes ? ` · ${investor.notes}` : ""}</div>

      <div className="kpis">
        <Kpi value={tk(invested)} label="Invested now (active)" />
        <Kpi value={tk(totalProfit)} label="Total profit received / reinvested" tone="pos" />
        <Kpi value={tk(due)} label="Profit earned, not yet paid" tone={due > 0 ? "neg" : undefined} />
        <Kpi value={tk(cashIn)} label="Cash invested over all terms" />
      </div>

      {list.length === 0 && <div className="card" style={{ padding: "1.5rem", textAlign: "center" }} >No investment yet.{canEdit && <> <button className="btn btn-primary" style={{ marginLeft: ".5rem" }} onClick={() => setModal({ k: "new" })}>+ Investment</button></>}</div>}

      <div style={{ display: "grid", gap: ".8rem" }}>
        {list.map((i) => {
          const mv = moves.filter((m) => m.investment_id === i.id);
          const elapsed = Math.min(1, Math.max(0, (Date.parse(today) - Date.parse(i.start_date)) / (Date.parse(i.end_date) - Date.parse(i.start_date) + 86400000)));
          return (
            <div key={i.id} className="card" style={{ padding: "1rem", breakInside: "avoid" }}>
              <div className="row" style={{ justifyContent: "space-between", gap: ".5rem", flexWrap: "wrap" }}>
                <div>
                  <div style={{ fontWeight: 700, fontSize: "15px" }}>Investment #{i.number} · {tk(i.principal)} · {i.share_pct}% of net profit <PhasePill inv={i} /></div>
                  <div className="sub">{fmtDate(i.start_date)} → {fmtDate(i.end_date)} ({tenureText(i.start_date, i.end_date)}){i.rolled_from_id ? " · continued from a previous term" : ""}{i.note ? ` · ${i.note}` : ""}</div>
                </div>
                {canEdit && i.status === "active" && (
                  <div className="no-print" style={{ display: "flex", gap: ".4rem", flexWrap: "wrap" }}>
                    <button className={`btn ${i.matured ? "btn-primary" : ""}`} onClick={() => setModal({ k: "roll", inv: i })}>Roll Over</button>
                    <button className="btn" onClick={() => setModal({ k: "close", inv: i })}>Pay Back</button>
                    <MoreButton items={[
                      { label: "Edit % / end date", icon: "edit", onClick: () => setModal({ k: "terms", inv: i }) },
                      { label: "Delete investment", icon: "trash", danger: true, onClick: () => del("delete_investment", i.id, `Delete investment #${i.number}? Use this only for a wrong entry.`) },
                    ]} />
                  </div>
                )}
              </div>
              {i.status === "active" && (
                <div style={{ margin: ".7rem 0 .2rem" }}>
                  <div style={{ height: 6, borderRadius: 4, background: "var(--hover)", overflow: "hidden" }}><div style={{ width: `${elapsed * 100}%`, height: "100%", background: i.matured ? "var(--red)" : "var(--brand)" }} /></div>
                  <div className="sub" style={{ fontSize: ".75rem", marginTop: ".25rem" }}>{i.matured ? `Matured ${-i.daysLeft} day(s) ago` : `${i.daysLeft} day(s) left`} · earned {tk(i.earned)} · paid {tk(i.profitPaid)} · reinvested {tk(i.profitReinvested)} · due <b className={i.due > 0 ? "neg" : ""}>{tk(i.due)}</b></div>
                </div>
              )}
              <table className="tbl" style={{ marginTop: ".5rem" }}>
                <thead><tr><th>Date</th><th>Entry</th><th>Profit period</th><th>Account</th><th className="num">Amount</th>{canEdit && <th className="no-print"></th>}</tr></thead>
                <tbody>
                  {mv.map((m) => (
                    <tr key={m.id}>
                      <td>{fmtDate(m.date)}</td>
                      <td>{LABEL[m.kind] || m.kind}{m.note && m.note !== LABEL[m.kind] ? <div className="sub">{m.note}</div> : null}</td>
                      <td className="sub">{m.period_from ? `${fmtDate(m.period_from)} → ${fmtDate(m.period_to)}${m.net_profit !== null ? ` · net profit ${tk(m.net_profit)} × ${m.share_pct}%` : ""}` : "—"}</td>
                      <td className="sub">{m.account || "—"}</td>
                      <td className={`num ${m.kind === "profit_paid" || m.kind === "profit_reinvested" ? "pos" : SIGN[m.kind] < 0 ? "neg" : ""}`}>{tk(m.amount)}</td>
                      {canEdit && <td className="no-print" style={{ textAlign: "right" }}>{["profit_paid", "profit_reinvested", "principal_return"].includes(m.kind) &&
                        <button className="btn btn-danger" style={{ padding: ".15rem .4rem" }} title="Delete entry" onClick={() => del("delete_move", m.id, "Delete this entry?")}>✕</button>}</td>}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          );
        })}
      </div>

      <div className="sub" style={{ fontSize: ".78rem", marginTop: "1rem" }}>
        Profit share = {investor.name}&apos;s % × the business&apos;s net profit (Profit &amp; Loss with FIFO cost) for the days the investment was active. A loss period gives no share; the principal is not reduced.
      </div>
      <div className="print-only" style={{ marginTop: "2.5rem", display: "flex", justifyContent: "space-between" }}>
        <div>______________________<br />{business.name}</div><div>______________________<br />{investor.name}</div>
      </div>

      {modal?.k === "edit" && <InvestorForm initial={investor} onClose={() => setModal(null)} onSaved={() => done("Saved")} />}
      {modal?.k === "new" && <InvestmentForm investors={investors} accounts={accounts} investorId={investor.id} onClose={() => setModal(null)} onSaved={() => done("Investment saved")} />}
      {modal?.k === "share" && <ShareProfit canEdit={canEdit} onClose={() => setModal(null)} onSaved={() => done("Profit share recorded")} />}
      {modal?.k === "roll" && <RollOverForm inv={modal.inv} accounts={accounts} onClose={() => setModal(null)} onSaved={() => done("Rolled over into a new term")} />}
      {modal?.k === "close" && <CloseForm inv={modal.inv} accounts={accounts} onClose={() => setModal(null)} onSaved={() => done("Principal paid back")} />}
      {modal?.k === "terms" && <EditTermForm inv={modal.inv} onClose={() => setModal(null)} onSaved={() => done("Saved")} />}
      {node}
    </div>
  );
}
