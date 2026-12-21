"use client";
// One investor: what they have in the business, what they earned, and every term — kept simple:
// the running term shows big plain-Bangla numbers and the 4 things you can do; finished terms fold
// into one line (tap to open). The printed statement shows everything.
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Kpi, MoreButton, post, useToast, BackButton, Modal } from "@/components/ui";
import { tk, fmtDate } from "@/lib/format";
import { InvestorForm, InvestmentForm, ShareProfit, RollOverForm, CloseForm, EditTermForm, AddCapitalForm, EditMoneyForm, WithdrawForm, PhasePill, tenureText, ruleText, type Inv, type InvestorRow, type Ref, type SchemeRow } from "../forms";

type Move = { id: string; investment_id: string; kind: string; amount: number; date: string; account_id: string | null; account: string | null; period_from: string | null; period_to: string | null; net_profit: number | null; share_pct: number | null; note: string | null; created_at: string };

const LABEL: Record<string, string> = {
  capital_in: "টাকা দিয়েছেন", rollover_in: "আগের মেয়াদ থেকে এসেছে", profit_paid: "লাভ দেওয়া হয়েছে (নগদ)",
  profit_reinvested: "লাভ মূলধনে যোগ", principal_return: "মূলধন ফেরত দেওয়া হয়েছে", rollover_out: "নতুন মেয়াদে গেছে", withdrawal: "টাকা তুলে নিয়েছেন",
};
const AUTO_NOTES = new Set(["Investment received", "Investment (recorded, cash not through an account)", "Profit share paid", "Profit share added to principal",
  "Principal paid back", "Rolled over into a new term", "New cash added", "Additional investment", "Money taken out"]);
const OUT = new Set(["principal_return", "rollover_out", "withdrawal"]);
const PROFIT = new Set(["profit_paid", "profit_reinvested"]);
const DELETABLE = new Set(["profit_paid", "profit_reinvested", "principal_return", "withdrawal"]);

type ModalState = null | { k: "edit" | "new" | "share" } | { k: "roll" | "close" | "terms" | "add" | "withdraw" | "end"; inv: Inv } | { k: "money"; inv: Inv; move: Move };

export default function InvestorDetail({ canEdit, investor, list, moves, accounts, investors, schemes, business, today, committedPct }: {
  canEdit: boolean; investor: InvestorRow & { created_at: string }; list: Inv[]; moves: Move[]; accounts: Ref[]; investors: Ref[]; schemes: SchemeRow[];
  business: { name: string; phone: string | null; address: string | null }; today: string;
  committedPct?: number;
}) {
  const router = useRouter();
  const { toast, node } = useToast();
  const [modal, setModal] = useState<ModalState>(null);
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const done = (m: string) => { setModal(null); toast(m); router.refresh(); };
  const live = list.filter((i) => i.status === "active");
  const past = list.filter((i) => i.status !== "active");
  const invested = live.reduce((a, i) => a + i.principal, 0);
  const gotProfit = list.reduce((a, i) => a + i.profitPaid + i.profitReinvested, 0);
  const due = live.reduce((a, i) => a + i.due, 0);

  async function del(op: string, id: string, msg: string) {
    if (!confirm(msg)) return;
    const { ok, data } = await post("/api/investors", { op, id });
    if (!ok) { toast(data.error || "মুছা গেল না"); return; }
    if (op === "delete_investor") router.push("/investors"); else done("মুছে ফেলা হয়েছে");
  }

  const entries = (i: Inv) => {
    const mv = moves.filter((m) => m.investment_id === i.id);
    return (
      <table className="tbl inv-moves" style={{ marginTop: ".5rem" }}>
        <thead><tr><th>তারিখ</th><th>কী হয়েছে</th><th>লাভের সময়</th><th>Account</th><th className="num">টাকা</th>{canEdit && <th className="no-print"></th>}</tr></thead>
        <tbody>
          {mv.map((m) => (
            <tr key={m.id}>
              <td className="im-date">{fmtDate(m.date)}</td>
              <td className="im-entry">{LABEL[m.kind] || m.kind}{m.note && !AUTO_NOTES.has(m.note) && !m.note.startsWith("Rolled over from") ? <div className="sub">{m.note}</div> : null}</td>
              <td className="sub im-period">{m.period_from ? `${fmtDate(m.period_from)} → ${fmtDate(m.period_to)}` : ""}</td>
              <td className="sub im-acc">{m.account || "—"}</td>
              <td className={`im-amt num ${PROFIT.has(m.kind) ? "pos" : OUT.has(m.kind) ? "neg" : ""}`}>{OUT.has(m.kind) ? "− " : ""}{tk(m.amount)}</td>
              {canEdit && <td className="no-print im-act" style={{ textAlign: "right", whiteSpace: "nowrap" }}>
                {m.kind === "capital_in" && i.status === "active" &&
                  <button className="btn" style={{ padding: ".15rem .45rem" }} onClick={() => setModal({ k: "money", inv: i, move: m })}>✎ ঠিক করুন</button>}
                {DELETABLE.has(m.kind) &&
                  <button className="btn btn-danger" style={{ padding: ".15rem .4rem" }} title="ভুল এন্ট্রি মুছুন" onClick={() => del("delete_move", m.id, `"${LABEL[m.kind]}" ${tk(m.amount)} মুছে ফেলবেন?`)}>✕</button>}</td>}
            </tr>
          ))}
        </tbody>
      </table>
    );
  };

  return (
    <div className="inv-detail">
      <div className="page-head no-print">
        <div className="row" style={{ gap: ".5rem" }}><BackButton href="/investors" /><h1 className="page-title">{investor.name}</h1></div>
        <div style={{ display: "flex", gap: ".45rem", flexWrap: "wrap" }}>
          {canEdit && live.length > 0 && <button className="btn btn-primary" onClick={() => setModal({ k: "share" })}>লাভ দিন</button>}
          {canEdit && <button className="btn" onClick={() => setModal({ k: "new" })}>+ নতুন বিনিয়োগ</button>}
          <button className="btn" onClick={() => window.print()}>প্রিন্ট</button>
          {canEdit && <MoreButton items={[
            { label: "নাম / ফোন বদলান", icon: "edit", onClick: () => setModal({ k: "edit" }) },
            { label: "Investor মুছুন", icon: "trash", danger: true, onClick: () => del("delete_investor", investor.id, `${investor.name}-কে মুছে ফেলবেন?`) },
          ]} />}
        </div>
      </div>

      {/* printable statement header */}
      <div className="print-only" style={{ marginBottom: "1rem" }}>
        <div style={{ fontSize: "20px", fontWeight: 700 }}>{business.name}</div>
        <div className="sub">{[business.address, business.phone].filter(Boolean).join(" · ")}</div>
        <div style={{ marginTop: ".8rem", fontSize: "16px", fontWeight: 700 }}>বিনিয়োগ বিবরণী · Investor Statement</div>
        <div>{investor.name}{investor.phone ? ` · ${investor.phone}` : ""} · {fmtDate(today)} পর্যন্ত</div>
      </div>
      {(investor.phone || investor.notes) && <div className="sub no-print" style={{ marginBottom: ".8rem" }}>{[investor.phone, investor.email, investor.address, investor.notes].filter(Boolean).join(" · ")}</div>}

      <div className="kpis">
        <Kpi value={tk(invested)} label="এখন ব্যবসায় আছে" />
        <Kpi value={tk(gotProfit)} label="এ পর্যন্ত লাভ পেয়েছেন" tone="pos" />
        <Kpi value={tk(due)} label="লাভ পাওনা (এখনো দেওয়া হয়নি)" tone={due > 0 ? "neg" : undefined} />
      </div>

      {list.length === 0 && <div className="card" style={{ padding: "1.5rem", textAlign: "center" }}>এখনো কোনো বিনিয়োগ নেই।{canEdit && <> <button className="btn btn-primary" style={{ marginLeft: ".5rem" }} onClick={() => setModal({ k: "new" })}>+ নতুন বিনিয়োগ</button></>}</div>}

      <div style={{ display: "grid", gap: ".8rem" }}>
        {live.map((i) => {
          const elapsed = Math.min(1, Math.max(0, (Date.parse(today) - Date.parse(i.start_date)) / (Date.parse(i.end_date) - Date.parse(i.start_date) + 86400000)));
          const showAll = !!open[i.id];
          return (
            <div key={i.id} className="card inv-term" style={{ padding: "1rem", breakInside: "avoid" }}>
              <div className="row" style={{ justifyContent: "space-between", gap: ".5rem", alignItems: "flex-start" }}>
                <div style={{ minWidth: 0, flex: 1 }}>
                  <div style={{ fontWeight: 700, fontSize: "15px" }}>বিনিয়োগ #{i.number} <PhasePill inv={i} /></div>
                  <div className="sub">{fmtDate(i.start_date)} → {fmtDate(i.end_date)} ({tenureText(i.start_date, i.end_date)}) · {ruleText(i)}</div>
                </div>
                {canEdit && <div className="no-print"><MoreButton items={[
                  { label: "শর্ত বদলান (%, মেয়াদ)", icon: "edit", onClick: () => setModal({ k: "terms", inv: i }) },
                  { label: "বিনিয়োগ মুছুন (ভুল এন্ট্রি হলে)", icon: "trash", danger: true, onClick: () => del("delete_investment", i.id, `বিনিয়োগ #${i.number} মুছে ফেলবেন? শুধু ভুল করে লেখা হলে মুছুন।`) },
                ]} /></div>}
              </div>

              <div className="inv-big">
                <div><span>মূলধন</span><b>{tk(i.principal)}</b></div>
                <div><span>এ পর্যন্ত লাভ হয়েছে</span><b className="pos">{tk(i.earned)}</b></div>
                <div><span>লাভ পাওনা</span><b className={i.due > 0 ? "neg" : ""}>{tk(i.due)}</b></div>
              </div>
              <div style={{ height: 6, borderRadius: 4, background: "var(--hover)", overflow: "hidden", marginTop: ".6rem" }}><div style={{ width: `${elapsed * 100}%`, height: "100%", background: i.matured ? "var(--red)" : "var(--brand)" }} /></div>
              <div className="sub" style={{ fontSize: ".78rem", marginTop: ".25rem" }}>
                {i.matured ? `মেয়াদ ${-i.daysLeft} দিন আগে শেষ হয়েছে — নিচে "মেয়াদ শেষ করুন" চাপুন` : `${i.daysLeft} দিন বাকি`}
                {i.withdrawn > 0 ? ` · তুলে নিয়েছেন ${tk(i.withdrawn)}` : ""}{i.profitPaid + i.profitReinvested > 0 ? ` · লাভ দেওয়া হয়েছে ${tk(i.profitPaid + i.profitReinvested)}` : ""}
              </div>

              {canEdit && (
                <div className="inv-actions no-print">
                  <button className="btn" onClick={() => setModal({ k: "add", inv: i })}>+ টাকা যোগ</button>
                  <button className="btn" onClick={() => setModal({ k: "withdraw", inv: i })}>− টাকা তুলুন</button>
                  <button className="btn" onClick={() => setModal({ k: "share" })}>লাভ দিন</button>
                  <button className={`btn ${i.matured ? "btn-primary" : ""}`} onClick={() => setModal({ k: "end", inv: i })}>মেয়াদ শেষ করুন</button>
                </div>
              )}

              <button className="btn btn-ghost no-print" style={{ marginTop: ".5rem", padding: ".2rem .4rem" }} onClick={() => setOpen({ ...open, [i.id]: !showAll })}>
                {showAll ? "▲ লেনদেন লুকান" : `▼ সব লেনদেন দেখুন (${moves.filter((m) => m.investment_id === i.id).length})`}
              </button>
              <div className={showAll ? "" : "inv-fold"}>{entries(i)}</div>
            </div>
          );
        })}

        {past.length > 0 && <div className="sub" style={{ fontWeight: 600, marginTop: ".4rem" }}>আগের মেয়াদগুলো</div>}
        {past.map((i) => {
          const next = list.find((x) => x.rolled_from_id === i.id);
          const showAll = !!open[i.id];
          const profit = i.profitPaid + i.profitReinvested;
          return (
            <div key={i.id} className="card inv-term" style={{ padding: ".75rem 1rem", breakInside: "avoid" }}>
              <button className="inv-past-line" onClick={() => setOpen({ ...open, [i.id]: !showAll })}>
                <span><b>#{i.number}</b> · {fmtDate(i.start_date)} → {fmtDate(i.end_date)} · মূলধন {tk(i.principal - i.profitReinvested + i.withdrawn)} · লাভ <span className="pos">{tk(profit)}</span></span>
                <span><PhasePill inv={i} />{next ? <span className="sub"> → #{next.number}</span> : null} <span className="no-print">{showAll ? "▲" : "▼"}</span></span>
              </button>
              <div className={showAll ? "" : "inv-fold"}>
                <div className="sub" style={{ marginTop: ".4rem" }}>{ruleText(i)}{i.note ? ` · ${i.note}` : ""}</div>
                {entries(i)}
              </div>
            </div>
          );
        })}
      </div>

      <div className="sub" style={{ fontSize: ".78rem", marginTop: "1rem", lineHeight: 1.6 }}>
        লাভের ভাগ = ব্যবসার নেট লাভ × investor-এর %, যতদিন টাকা ব্যবসায় ছিল ততদিনের। লোকসান হলে লাভ শূন্য, মূলধন কমে না।
        “টাকা তুলুন” দিলে সেদিনের পর থেকে কম টাকার উপর লাভ হয়।
      </div>
      <div className="print-only" style={{ marginTop: "2.5rem" }}>
        <div style={{ display: "flex", justifyContent: "space-between" }}>
          <div>______________________<br />{business.name}</div><div>______________________<br />{investor.name}</div>
        </div>
      </div>

      {modal?.k === "end" && (
        <EndChooser inv={modal.inv} onClose={() => setModal(null)}
          onRoll={() => setModal({ k: "roll", inv: modal.inv })} onClose2={() => setModal({ k: "close", inv: modal.inv })} />
      )}
      {modal?.k === "edit" && <InvestorForm initial={investor} onClose={() => setModal(null)} onSaved={() => done("সেভ হয়েছে")} />}
      {modal?.k === "add" && <AddCapitalForm inv={modal.inv} accounts={accounts} onClose={() => setModal(null)} onSaved={() => done("টাকা যোগ হয়েছে")} />}
      {modal?.k === "withdraw" && <WithdrawForm inv={modal.inv} accounts={accounts} onClose={() => setModal(null)} onSaved={() => done("টাকা তোলা লেখা হয়েছে")} onPayBack={() => setModal({ k: "close", inv: modal.inv })} />}
      {modal?.k === "new" && <InvestmentForm investors={investors} accounts={accounts} schemes={schemes} committedPct={committedPct} investorId={investor.id} onClose={() => setModal(null)} onSaved={() => done("বিনিয়োগ সেভ হয়েছে")} />}
      {modal?.k === "share" && <ShareProfit canEdit={canEdit} onClose={() => setModal(null)} onSaved={() => done("লাভ দেওয়া লেখা হয়েছে")} />}
      {modal?.k === "roll" && <RollOverForm inv={modal.inv} accounts={accounts} schemes={schemes} onClose={() => setModal(null)} onSaved={() => done("নতুন মেয়াদ শুরু হয়েছে")} />}
      {modal?.k === "close" && <CloseForm inv={modal.inv} accounts={accounts} onClose={() => setModal(null)} onSaved={() => done("টাকা ফেরত দেওয়া হয়েছে")} />}
      {modal?.k === "money" && <EditMoneyForm move={modal.move} inv={modal.inv} accounts={accounts} onClose={() => setModal(null)} onSaved={() => done("সেভ হয়েছে")} />}
      {modal?.k === "terms" && <EditTermForm inv={modal.inv} schemes={schemes} onClose={() => setModal(null)} onSaved={() => done("সেভ হয়েছে")} />}
      {node}
    </div>
  );
}

/** "End this term" — the two choices in plain words. */
function EndChooser({ inv, onClose, onRoll, onClose2 }: { inv: Inv; onClose: () => void; onRoll: () => void; onClose2: () => void }) {
  return (
    <Modal title={`মেয়াদ শেষ · ${inv.investor} #${inv.number}`} onClose={onClose} width={460}>
      <div className="sub" style={{ marginBottom: ".8rem" }}>মূলধন {tk(inv.principal)}{inv.due > 0 ? ` · লাভ পাওনা ${tk(inv.due)}` : ""}। টাকা নিয়ে কী হবে?</div>
      <div style={{ display: "grid", gap: ".55rem" }}>
        <button className="btn inv-choice" onClick={onRoll}><b>🔁 নতুন মেয়াদে রাখুন</b><span>টাকা ব্যবসাতেই থাকবে, নতুন মেয়াদ শুরু হবে। চাইলে লাভ আর নতুন টাকাও যোগ করা যায়।</span></button>
        <button className="btn inv-choice" onClick={onClose2}><b>💵 সব টাকা ফেরত দিন</b><span>মূলধন investor-কে ফেরত দিয়ে বিনিয়োগ শেষ।</span></button>
      </div>
    </Modal>
  );
}
