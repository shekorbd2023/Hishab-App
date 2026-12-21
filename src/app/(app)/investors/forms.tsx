"use client";
// Shared modals for the Investors screens.
import { useEffect, useMemo, useState } from "react";
import { Modal, post } from "@/components/ui";
import { tk, fmtDate } from "@/lib/format";

export type Ref = { id: string; name: string };
export type SchemeRow = { id: string; name: string; pool_pct: number; start_date: string; end_date: string; notice_months: number; note: string | null; capital?: number; members?: number };
export type InvestorRow = { id: string; name: string; phone: string | null; email: string | null; address: string | null; notes: string | null };
export type Inv = {
  id: string; investor_id: string; investor: string; number: number; amount: number; start_date: string; end_date: string; share_pct: number;
  status: string; rolled_from_id: string | null; note: string | null; principal: number; profitPaid: number; profitReinvested: number;
  earned: number; due: number; daysLeft: number; matured: boolean; phase: "active" | "matured" | "closed" | "rolled";
  scheme_id: string | null; scheme: string | null; poolPct: number | null; effPct: number; cashIn: number; paidBack: number; rolledOut: number; withdrawn: number;
};
/** "50% pool · Scheme 2026" or "12% of net profit" */
export const ruleText = (i: Pick<Inv, "scheme" | "poolPct" | "effPct" | "share_pct" | "status">) =>
  i.scheme ? `${i.scheme} · এখন ${Math.round(i.effPct * 100) / 100}% (মোট ${i.poolPct}%)` : `নেট লাভের ${i.share_pct}%`;

/** Choose how an investment earns: a scheme pool, or its own fixed %. */
function RulePicker({ schemes, schemeId, sharePct, onScheme, onPct }: { schemes: SchemeRow[]; schemeId: string; sharePct: string; onScheme: (id: string) => void; onPct: (v: string) => void }) {
  const sc = schemes.find((x) => x.id === schemeId);
  return (
    <div style={{ display: "grid", gap: ".5rem" }}>
      <F label="Profit rule · লাভের নিয়ম">
        <select className="input" value={schemeId} onChange={(ev) => onScheme(ev.target.value)}>
          {schemes.map((x) => <option key={x.id} value={x.id}>Scheme: {x.name} — investors share {x.pool_pct}% (by capital × days)</option>)}
          <option value="">Fixed % of net profit (this investor alone)</option>
        </select>
      </F>
      {sc ? (
        <div className="sub" style={{ fontSize: ".78rem" }}>
          সব investor মিলে নেট লাভের {sc.pool_pct}% পাবেন, আর প্রত্যেকে পাবেন তাঁর <b>টাকা × দিন</b> অনুপাতে। Scheme: {fmtDate(sc.start_date)} → {fmtDate(sc.end_date)}{sc.notice_months ? ` · withdraw notice ${sc.notice_months} month(s)` : ""}.
        </div>
      ) : (
        <F label="Share of net profit (%) *" hint="নেট লাভের কত শতাংশ পাবেন"><input className="input" value={sharePct} onChange={(ev) => onPct(ev.target.value)} inputMode="decimal" placeholder="10" /></F>
      )}
    </div>
  );
}

export function SchemeForm({ initial, onClose, onSaved }: { initial?: SchemeRow; onClose: () => void; onSaved: () => void }) {
  const y = today().slice(0, 4);
  const [f, setF] = useState({ name: initial?.name || `Scheme ${y}`, poolPct: String(initial?.pool_pct ?? 50), startDate: initial?.start_date || `${y}-01-01`, endDate: initial?.end_date || `${y}-12-31`, noticeMonths: String(initial?.notice_months ?? 3), note: initial?.note || "" });
  const [busy, setBusy] = useState(false), [e, setE] = useState<string>();
  async function save() {
    setBusy(true); setE(undefined);
    const { ok, data } = await post("/api/investors", { op: "save_scheme", id: initial?.id, ...f });
    if (ok) onSaved(); else { setBusy(false); setE(data.error); }
  }
  const pct = Number(f.poolPct) || 0;
  return (
    <Modal title={initial ? "Edit Scheme" : "New Scheme · নতুন স্কিম"} onClose={onClose} width={520}>
      <div style={{ display: "grid", gap: ".65rem" }}>
        <F label="Name *"><input className="input" value={f.name} onChange={(ev) => setF({ ...f, name: ev.target.value })} placeholder="Mudaraba 2026" autoFocus /></F>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: ".6rem" }}>
          <F label="Investors' share of net profit (%) *" hint="সব investor মিলে কত %"><input className="input" value={f.poolPct} onChange={(ev) => setF({ ...f, poolPct: ev.target.value })} inputMode="decimal" /></F>
          <F label="Withdraw notice (months)"><input className="input" value={f.noticeMonths} onChange={(ev) => setF({ ...f, noticeMonths: ev.target.value })} inputMode="numeric" /></F>
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: ".6rem" }}>
          <F label="Starts"><input className="input" type="date" value={f.startDate} onChange={(ev) => setF({ ...f, startDate: ev.target.value })} /></F>
          <F label="Ends (last day)"><input className="input" type="date" value={f.endDate} onChange={(ev) => setF({ ...f, endDate: ev.target.value })} /></F>
        </div>
        <F label="Note"><input className="input" value={f.note} onChange={(ev) => setF({ ...f, note: ev.target.value })} placeholder="e.g. mudaraba, owner keeps full control" /></F>
        {pct > 0 && (
          <div className="card" style={{ padding: ".65rem .8rem", fontSize: ".85rem", background: "var(--green-soft)" }}>
            Net profit Tk. 1,00,000 হলে investor-রা মিলে পাবেন <b>{tk(1000 * pct)}</b>, ব্যবসা রাখবে {tk(1000 * (100 - pct))}।
            কার ভাগ কত — সেটা ঠিক হবে প্রত্যেকের টাকা কত দিন ব্যবসায় ছিল তা দিয়ে। পরে যোগ হওয়া টাকা শুধু যোগ হওয়ার দিন থেকে লাভ পায়।
          </div>
        )}
        {err(e)}
        <Foot busy={busy} onClose={onClose} onSave={save} label="Save Scheme" />
      </div>
    </Modal>
  );
}

/** Add more money to a running investment, on its own date. */
export function AddCapitalForm({ inv, accounts, onClose, onSaved }: { inv: Inv; accounts: Ref[]; onClose: () => void; onSaved: () => void }) {
  const [f, setF] = useState({ amount: "", date: today() > inv.end_date ? inv.end_date : today(), accountId: accounts[0]?.id || "", note: "" });
  const [busy, setBusy] = useState(false), [e, setE] = useState<string>();
  async function save() {
    setBusy(true); setE(undefined);
    const { ok, data } = await post("/api/investors", { op: "add_capital", id: inv.id, ...f });
    if (ok) onSaved(); else { setBusy(false); setE(data.error); }
  }
  return (
    <Modal title={`টাকা যোগ · ${inv.investor} #${inv.number}`} onClose={onClose}>
      <div style={{ display: "grid", gap: ".65rem" }}>
        <div className="sub">চলতি বিনিয়োগে নতুন টাকা যোগ। Principal now {tk(inv.principal)}.</div>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: ".6rem" }}>
          <F label="Amount (Tk.) *"><input className="input" value={f.amount} onChange={(ev) => setF({ ...f, amount: ev.target.value })} inputMode="decimal" autoFocus /></F>
          <F label="Date received"><input className="input" type="date" value={f.date} min={inv.start_date} max={inv.end_date} onChange={(ev) => setF({ ...f, date: ev.target.value })} /></F>
        </div>
        <F label="Received into"><select className="input" value={f.accountId} onChange={(ev) => setF({ ...f, accountId: ev.target.value })}>{accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}<option value="">— Not through an account —</option></select></F>
        {inv.scheme && <div className="sub" style={{ fontSize: ".78rem" }}>Scheme-এ এই টাকা শুধু {fmtDate(f.date)} থেকে লাভের ভাগ পাবে।</div>}
        {err(e)}
        <Foot busy={busy} onClose={onClose} onSave={save} label="টাকা যোগ করুন" />
      </div>
    </Modal>
  );
}

/** Take part of the money out of a running term (e.g. last term's profit that was rolled in). */
export function WithdrawForm({ inv, accounts, onClose, onSaved, onPayBack }: { inv: Inv; accounts: Ref[]; onClose: () => void; onSaved: () => void; onPayBack: () => void }) {
  const [f, setF] = useState({ amount: inv.profitReinvested > 0 && inv.profitReinvested < inv.principal ? String(inv.profitReinvested) : "", date: today() > inv.end_date ? inv.end_date : today(), accountId: accounts[0]?.id || "", newPct: "", note: "" });
  const [busy, setBusy] = useState(false), [e, setE] = useState<string>();
  const amt = Number(f.amount) || 0, left = Math.round((inv.principal - amt) * 100) / 100;
  const autoPct = inv.principal > 0 ? Math.round((inv.share_pct * left / inv.principal) * 1e4) / 1e4 : 0;
  const pct = f.newPct === "" ? autoPct : Number(f.newPct);
  const full = amt >= inv.principal;
  async function save() {
    setBusy(true); setE(undefined);
    const { ok, data } = await post("/api/investors", { op: "withdraw", id: inv.id, amount: f.amount, date: f.date, accountId: f.accountId, newPct: inv.scheme_id ? null : pct, note: f.note });
    if (ok) onSaved(); else { setBusy(false); setE(data.error); }
  }
  return (
    <Modal title={`টাকা তুলুন · ${inv.investor} #${inv.number}`} onClose={onClose}>
      <div style={{ display: "grid", gap: ".65rem" }}>
        <div className="sub">বিনিয়োগ চলতে থাকবে, শুধু এই টাকাটা investor-কে দেওয়া হলো। যেমন আগের মেয়াদের যে লাভ মূলধনে যোগ হয়েছিল, সেটা তুলে নেওয়া।</div>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: ".6rem" }}>
          <F label="কত টাকা *"><input className="input" value={f.amount} onChange={(ev) => setF({ ...f, amount: ev.target.value })} inputMode="decimal" autoFocus /></F>
          <F label="কবে দিলেন"><input className="input" type="date" value={f.date} min={inv.start_date} max={inv.end_date} onChange={(ev) => setF({ ...f, date: ev.target.value })} /></F>
        </div>
        <F label="কোন account থেকে দিলেন"><select className="input" value={f.accountId} onChange={(ev) => setF({ ...f, accountId: ev.target.value })}>{accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select></F>
        {!inv.scheme_id && amt > 0 && !full && (
          <F label="এখন থেকে লাভের ভাগ (%)" hint={`নিজে থেকে হিসাব: ${inv.share_pct}% × ${tk(left)} ÷ ${tk(inv.principal)} = ${autoPct}%। চাইলে বদলান।`}>
            <input className="input" value={f.newPct} placeholder={String(autoPct)} onChange={(ev) => setF({ ...f, newPct: ev.target.value })} inputMode="decimal" />
          </F>
        )}
        {amt > 0 && !full && (
          <div className="card" style={{ padding: ".65rem .85rem", background: "var(--green-soft)", fontSize: ".88rem", lineHeight: 1.6 }}>
            মূলধন {tk(inv.principal)} → <b>{tk(left)}</b><br />
            {inv.scheme_id ? <>Scheme-এ {fmtDate(f.date)}-এর পর থেকে কম টাকার উপর ভাগ হবে।</> : <>লাভের ভাগ {inv.share_pct}% → <b>{pct}%</b>, {fmtDate(f.date)}-এর পর থেকে। আগের দিনগুলোর লাভ আগের হারেই থাকবে।</>}
          </div>
        )}
        {full && <div style={{ color: "var(--amber)", fontSize: ".88rem" }}>পুরো টাকা তুলতে চাইলে <button className="btn" style={{ padding: ".1rem .5rem" }} onClick={onPayBack}>সব টাকা ফেরত দিন</button> ব্যবহার করুন।</div>}
        {err(e)}
        <Foot busy={busy} onClose={onClose} onSave={save} label="টাকা তুলুন" />
      </div>
    </Modal>
  );
}

/** Correct a money-received entry: amount, date, account. */
export function EditMoneyForm({ move, inv, accounts, onClose, onSaved }: {
  move: { id: string; amount: number; date: string; account_id: string | null; note: string | null }; inv: Inv; accounts: Ref[]; onClose: () => void; onSaved: () => void;
}) {
  const [f, setF] = useState({ amount: String(move.amount), date: move.date, accountId: move.account_id || "", note: move.note || "" });
  const [busy, setBusy] = useState(false), [e, setE] = useState<string>();
  async function save() {
    setBusy(true); setE(undefined);
    const { ok, data } = await post("/api/investors", { op: "update_move", id: move.id, ...f });
    if (ok) onSaved(); else { setBusy(false); setE(data.error); }
  }
  const diff = (Number(f.amount) || 0) - move.amount;
  return (
    <Modal title={`Edit Money · #${inv.number} · ${inv.investor}`} onClose={onClose}>
      <div style={{ display: "grid", gap: ".65rem" }}>
        <div className="sub">ভুল লেখা টাকার পরিমাণ, তারিখ বা account ঠিক করুন।</div>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: ".6rem" }}>
          <F label="Amount (Tk.) *"><input className="input" value={f.amount} onChange={(ev) => setF({ ...f, amount: ev.target.value })} inputMode="decimal" /></F>
          <F label="Date received"><input className="input" type="date" value={f.date} min={inv.start_date} max={inv.end_date} onChange={(ev) => setF({ ...f, date: ev.target.value })} /></F>
        </div>
        <F label="Received into"><select className="input" value={f.accountId} onChange={(ev) => setF({ ...f, accountId: ev.target.value })}>{accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}<option value="">— Not through an account —</option></select></F>
        <F label="Note"><input className="input" value={f.note} onChange={(ev) => setF({ ...f, note: ev.target.value })} /></F>
        {diff !== 0 && <div className="sub">মোট মূলধন {tk(inv.principal)} → <b>{tk(inv.principal + diff)}</b>। আগে দেওয়া লাভের হিসাব বদলাবে না; এখন থেকে লাভ নতুন মূলধনে গণনা হবে।</div>}
        {err(e)}
        <Foot busy={busy} onClose={onClose} onSave={save} />
      </div>
    </Modal>
  );
}

const today = () => new Date(Date.now() + 6 * 3600 * 1000).toISOString().slice(0, 10);
export function addMonths(iso: string, months: number): string {
  const [y, m, d] = iso.split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1 + months, d));
  t.setUTCDate(t.getUTCDate() - 1);
  return t.toISOString().slice(0, 10);
}
export function tenureText(a: string, b: string) {
  const days = Math.round((Date.parse(b) - Date.parse(a)) / 86400000) + 1;
  const months = Math.round(days / 30.44);
  return months >= 1 ? `${months} month${months === 1 ? "" : "s"}` : `${days} days`;
}
const F = ({ label, children, hint }: { label: string; children: React.ReactNode; hint?: string }) => (
  <div><label className="label">{label}</label>{children}{hint && <div className="sub" style={{ fontSize: ".74rem", marginTop: ".2rem" }}>{hint}</div>}</div>
);
const Foot = ({ busy, onClose, onSave, label = "Save" }: { busy: boolean; onClose: () => void; onSave: () => void; label?: string }) => (
  <div style={{ display: "flex", gap: ".5rem", justifyContent: "flex-end", marginTop: ".4rem" }}>
    <button className="btn" onClick={onClose}>বাতিল</button>
    <button className="btn btn-primary" disabled={busy} onClick={onSave}>{busy ? "সেভ হচ্ছে…" : label === "Save" ? "সেভ করুন" : label}</button>
  </div>
);
const err = (e: string | undefined) => e && <div style={{ color: "var(--red)", fontSize: ".85rem" }}>{e}</div>;

export function InvestorForm({ initial, onClose, onSaved }: { initial?: InvestorRow; onClose: () => void; onSaved: (id: string) => void }) {
  const [f, setF] = useState({ name: initial?.name || "", phone: initial?.phone || "", email: initial?.email || "", address: initial?.address || "", notes: initial?.notes || "" });
  const [busy, setBusy] = useState(false), [e, setE] = useState<string>();
  const set = (k: keyof typeof f) => (ev: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setF({ ...f, [k]: ev.target.value });
  async function save() {
    setBusy(true); setE(undefined);
    const { ok, data } = await post<{ id: string }>("/api/investors", { op: "save_investor", id: initial?.id, ...f });
    if (ok) onSaved(data.id); else { setBusy(false); setE(data.error); }
  }
  return (
    <Modal title={initial ? "Edit Investor" : "Add Investor · বিনিয়োগকারী"} onClose={onClose}>
      <div style={{ display: "grid", gap: ".6rem" }}>
        <F label="Name *"><input className="input" value={f.name} onChange={set("name")} autoFocus /></F>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: ".6rem" }}>
          <F label="Phone"><input className="input" value={f.phone} onChange={set("phone")} inputMode="tel" /></F>
          <F label="Email"><input className="input" value={f.email} onChange={set("email")} type="email" /></F>
        </div>
        <F label="Address"><input className="input" value={f.address} onChange={set("address")} /></F>
        <F label="Notes"><textarea className="input" rows={2} value={f.notes} onChange={set("notes")} /></F>
        {err(e)}
        <Foot busy={busy} onClose={onClose} onSave={save} />
      </div>
    </Modal>
  );
}

const TENURES = [3, 6, 12, 24, 36];

/** "Valuation" helper: if Tk. `capital` of investment buys `pool`% of net profit, what % does this amount get? */
function ValuationCalc({ amount, committed, onUse }: { amount: number; committed?: number; onUse: (pct: string) => void }) {
  const load = () => { try { return JSON.parse(localStorage.getItem("hishab_valuation") || "null") as { pool: string; capital: string } | null; } catch { return null; } };
  const [open, setOpen] = useState(false);
  const [v, setV] = useState<{ pool: string; capital: string }>(() => (typeof window !== "undefined" && load()) || { pool: "50", capital: "600000" });
  const set = (k: "pool" | "capital") => (ev: React.ChangeEvent<HTMLInputElement>) => {
    const n = { ...v, [k]: ev.target.value }; setV(n);
    try { localStorage.setItem("hishab_valuation", JSON.stringify(n)); } catch { /* private mode */ }
  };
  const pool = Number(v.pool) || 0, capital = Number(v.capital) || 0;
  const pct = capital > 0 ? Math.round((amount / capital) * pool * 10000) / 10000 : 0;
  const per1L = capital > 0 ? Math.round((100000 / capital) * pool * 100) / 100 : 0;
  const after = committed !== undefined ? Math.round((committed + pct) * 100) / 100 : undefined;
  const room = committed !== undefined ? Math.max(0, pool - committed) : undefined;
  const maxAmt = room !== undefined && pool > 0 ? Math.floor((room / pool) * capital) : undefined;
  if (!open) return <button type="button" className="btn" style={{ justifySelf: "start" }} onClick={() => setOpen(true)}>🧮 Valuation calculator · মূল্যায়ন দিয়ে % বের করুন</button>;
  return (
    <div className="card" style={{ padding: ".7rem .8rem", display: "grid", gap: ".5rem", fontSize: ".86rem" }}>
      <div className="row" style={{ justifyContent: "space-between" }}><b>🧮 Valuation calculator</b><button type="button" className="btn" style={{ padding: ".1rem .5rem" }} onClick={() => setOpen(false)}>✕</button></div>
      <div style={{ display: "flex", gap: ".4rem", alignItems: "center", flexWrap: "wrap" }}>
        <span>Investors get</span>
        <input className="input" style={{ width: 70 }} value={v.pool} onChange={set("pool")} inputMode="decimal" /><span>% of net profit for</span>
        <span>Tk.</span><input className="input" style={{ width: 120 }} value={v.capital} onChange={set("capital")} inputMode="decimal" /><span>of investment</span>
      </div>
      <div className="sub">মানে প্রতি ১ লাখ টাকায় {per1L}% · মূল্যায়ন বাড়লে "of investment"-এর টাকা বাড়িয়ে দিন — একই টাকায় % কমবে।</div>
      {amount > 0 && capital > 0 && (
        <div className="row" style={{ justifyContent: "space-between", gap: ".5rem", flexWrap: "wrap" }}>
          <span>{tk(amount)} → <b className="pos">{pct}%</b> of net profit</span>
          <button type="button" className="btn btn-primary" onClick={() => onUse(String(pct))}>Use {pct}%</button>
        </div>
      )}
      {committed !== undefined && (
        <div className="sub">
          Already given to investors: {Math.round(committed * 100) / 100}%{amount > 0 ? ` → after this: ${after}%` : ""} · room left within {pool}%: {Math.round((room || 0) * 100) / 100}%
          {maxAmt !== undefined && <> (about {tk(maxAmt)} more at this valuation)</>}
          {after !== undefined && after > pool + 0.0001 && <div style={{ color: "var(--red)", fontWeight: 600 }}>⚠ This goes over the {pool}% you set for investors.</div>}
        </div>
      )}
    </div>
  );
}

export function InvestmentForm({ investors, accounts, schemes = [], investorId, onClose, onSaved, onNewInvestor, committedPct }: {
  investors: Ref[]; accounts: Ref[]; schemes?: SchemeRow[]; investorId?: string; onClose: () => void; onSaved: () => void; onNewInvestor?: () => void; committedPct?: number;
}) {
  const sc0 = schemes.find((x) => x.end_date >= today());
  const [f, setF] = useState({ investorId: investorId || investors[0]?.id || "", amount: "", startDate: sc0 ? (today() < sc0.start_date ? sc0.start_date : today()) : today(), months: sc0 ? 0 : 12, endDate: sc0 ? sc0.end_date : addMonths(today(), 12), sharePct: "", schemeId: sc0?.id || "", accountId: accounts[0]?.id || "", note: "" });
  const sc = schemes.find((x) => x.id === f.schemeId);
  const pickScheme = (id: string) => { const x = schemes.find((y) => y.id === id); setF((o) => x ? { ...o, schemeId: id, months: 0, startDate: o.startDate < x.start_date || o.startDate > x.end_date ? x.start_date : o.startDate, endDate: x.end_date } : { ...o, schemeId: "", months: 12, endDate: addMonths(o.startDate, 12) }); };
  const [busy, setBusy] = useState(false), [e, setE] = useState<string>();
  const setMonths = (m: number) => setF((o) => ({ ...o, months: m, endDate: m ? addMonths(o.startDate, m) : o.endDate }));
  async function save() {
    setBusy(true); setE(undefined);
    const { ok, data } = await post("/api/investors", { op: "create_investment", ...f, months: undefined });
    if (ok) onSaved(); else { setBusy(false); setE(data.error); }
  }
  const amt = Number(f.amount) || 0, pct = Number(f.sharePct) || 0;
  return (
    <Modal title="New Investment · নতুন বিনিয়োগ" onClose={onClose} width={560}>
      <div style={{ display: "grid", gap: ".65rem" }}>
        <F label="Investor *">
          <div style={{ display: "flex", gap: ".4rem" }}>
            <select className="input" value={f.investorId} onChange={(ev) => setF({ ...f, investorId: ev.target.value })}>
              {investors.length === 0 && <option value="">Add an investor first</option>}
              {investors.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
            </select>
            {onNewInvestor && <button className="btn" type="button" onClick={onNewInvestor}>+ New</button>}
          </div>
        </F>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: ".6rem" }}>
          <F label="Amount (Tk.) *"><input className="input" value={f.amount} onChange={(ev) => setF({ ...f, amount: ev.target.value })} inputMode="decimal" placeholder="100000" /></F>
          <div />
        </div>
        <RulePicker schemes={schemes} schemeId={f.schemeId} sharePct={f.sharePct} onScheme={pickScheme} onPct={(v) => setF({ ...f, sharePct: v })} />
        {!sc && <ValuationCalc amount={amt} committed={committedPct} onUse={(v) => setF({ ...f, sharePct: v })} />}
        {!sc && <F label="Tenure · মেয়াদ">
          <div style={{ display: "flex", gap: ".35rem", flexWrap: "wrap" }}>
            {TENURES.map((m) => <button key={m} type="button" className={`chip ${f.months === m ? "on" : ""}`} onClick={() => setMonths(m)}>{m < 12 ? `${m} months` : `${m / 12} year${m > 12 ? "s" : ""}`}</button>)}
            <button type="button" className={`chip ${f.months === 0 ? "on" : ""}`} onClick={() => setMonths(0)}>Custom</button>
          </div>
        </F>}
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: ".6rem" }}>
          <F label="Start date" hint={sc ? "যেদিন টাকা পেয়েছেন — সেদিন থেকে লাভ গণনা" : undefined}><input className="input" type="date" value={f.startDate} onChange={(ev) => setF((o) => ({ ...o, startDate: ev.target.value, endDate: o.months ? addMonths(ev.target.value, o.months) : o.endDate }))} /></F>
          <F label="End date (last day)"><input className="input" type="date" value={f.endDate} onChange={(ev) => setF({ ...f, months: 0, endDate: ev.target.value })} /></F>
        </div>
        <F label="Money received into" hint="The account balance goes up by this amount. Choose “not through an account” for money already recorded elsewhere.">
          <select className="input" value={f.accountId} onChange={(ev) => setF({ ...f, accountId: ev.target.value })}>
            {accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
            <option value="">— Not through an account —</option>
          </select>
        </F>
        <F label="Note"><input className="input" value={f.note} onChange={(ev) => setF({ ...f, note: ev.target.value })} placeholder="e.g. agreement signed on …" /></F>
        {amt > 0 && sc && (
          <div className="card" style={{ padding: ".65rem .8rem", fontSize: ".85rem", background: "var(--green-soft)" }}>
            {tk(amt)} joins <b>{sc.name}</b> from {fmtDate(f.startDate)} to {fmtDate(f.endDate)}. Investors together get {sc.pool_pct}% of net profit; this investor&apos;s part = their taka × days ÷ everyone&apos;s taka × days.
          </div>
        )}
        {amt > 0 && !sc && pct > 0 && f.endDate > f.startDate && (
          <div className="card" style={{ padding: ".65rem .8rem", fontSize: ".85rem", background: "var(--green-soft)" }}>
            {tk(amt)} for {tenureText(f.startDate, f.endDate)} ({fmtDate(f.startDate)} → {fmtDate(f.endDate)}). The investor earns <b>{pct}% of the business&apos;s net profit</b> in that time.
            If net profit is Tk. 1,00,000, the share is <b>{tk(1000 * pct)}</b>.
          </div>
        )}
        {err(e)}
        <Foot busy={busy} onClose={onClose} onSave={save} label="Save Investment" />
      </div>
    </Modal>
  );
}

type Preview = { rows: { id: string; number: number; investor: string; principal: number; sharePct: number; from: string; to: string; netProfit: number; share: number; already: number; scheme: string | null; poolPct: number | null; capitalDays?: number; poolCapitalDays?: number }[]; accounts: Ref[]; total: number };

function presets() {
  const t = today(), y = Number(t.slice(0, 4)), m = Number(t.slice(5, 7));
  const lastDay = (yy: number, mm: number) => new Date(Date.UTC(yy, mm, 0)).toISOString().slice(0, 10);
  const pm = m === 1 ? 12 : m - 1, py = m === 1 ? y - 1 : y;
  const q = Math.floor((m - 1) / 3), pq = q === 0 ? 3 : q - 1, pqy = q === 0 ? y - 1 : y;
  return [
    { l: "Last month", from: `${py}-${String(pm).padStart(2, "0")}-01`, to: lastDay(py, pm) },
    { l: "Last quarter", from: `${pqy}-${String(pq * 3 + 1).padStart(2, "0")}-01`, to: lastDay(pqy, pq * 3 + 3) },
    { l: "This year so far", from: `${y}-01-01`, to: t },
    { l: "Last year", from: `${y - 1}-01-01`, to: `${y - 1}-12-31` },
  ];
}

/** Work out each active investor's share of net profit for a period, then pay or reinvest it. */
export function ShareProfit({ onClose, onSaved, canEdit }: { onClose: () => void; onSaved: () => void; canEdit: boolean }) {
  const P = useMemo(presets, []);
  const [from, setFrom] = useState(P[0].from), [to, setTo] = useState(P[0].to);
  const [data, setData] = useState<Preview | null>(null), [loading, setLoading] = useState(false);
  const [lines, setLines] = useState<Record<string, { on: boolean; amount: string; mode: "pay" | "reinvest"; again?: boolean }>>({});
  const [date, setDate] = useState(today()), [accountId, setAccountId] = useState("");
  const [busy, setBusy] = useState(false), [e, setE] = useState<string>();
  useEffect(() => {
    if (!from || !to || from > to) return;
    let stop = false;
    setLoading(true); setE(undefined);
    fetch(`/api/investors?from=${from}&to=${to}`).then((r) => r.json()).then((d) => {
      if (stop) return;
      setLoading(false);
      if (d.error) { setE(d.error); setData(null); return; }
      setData(d);
      setAccountId((a) => a || d.accounts[0]?.id || "");
      // pre-fill only what is still owed for this period (share − already recorded)
      setLines(Object.fromEntries(d.rows.map((r: Preview["rows"][number]) => {
        const left = Math.max(0, Math.round((r.share - r.already) * 100) / 100);
        return [r.id, { on: left > 0 && r.already === 0, amount: String(left), mode: "pay" as const }];
      })));
    });
    return () => { stop = true; };
  }, [from, to]);
  const chosen = data?.rows.filter((r) => lines[r.id]?.on && Number(lines[r.id].amount) > 0) || [];
  const totalPay = chosen.filter((r) => lines[r.id].mode === "pay").reduce((a, r) => a + Number(lines[r.id].amount), 0);
  async function save() {
    setBusy(true); setE(undefined);
    const { ok, data: d } = await post("/api/investors", { op: "record_profit", from, to, date, accountId: totalPay > 0 ? accountId : null, items: chosen.map((r) => ({ investmentId: r.id, amount: Number(lines[r.id].amount), mode: lines[r.id].mode, allowOverlap: r.already > 0 && !!lines[r.id].again })) });
    if (ok) onSaved(); else { setBusy(false); setE(d.error); }
  }
  const np = data?.rows[0]?.netProfit;
  return (
    <Modal title="Share Profit · লাভ বণ্টন" onClose={onClose} width={860}>
      <div style={{ display: "grid", gap: ".7rem" }}>
        <div style={{ display: "flex", gap: ".35rem", flexWrap: "wrap", alignItems: "center" }}>
          {P.map((p) => <button key={p.l} type="button" className={`chip ${from === p.from && to === p.to ? "on" : ""}`} onClick={() => { setFrom(p.from); setTo(p.to); }}>{p.l}</button>)}
          <input className="input" type="date" value={from} onChange={(ev) => setFrom(ev.target.value)} style={{ width: 150 }} />
          <span className="sub">to</span>
          <input className="input" type="date" value={to} onChange={(ev) => setTo(ev.target.value)} style={{ width: 150 }} />
        </div>
        {loading && <div className="sub">Calculating net profit…</div>}
        {data && !loading && (data.rows.length === 0
          ? <div className="sub" style={{ padding: "1rem", textAlign: "center" }}>No active investment in this period.</div>
          : <>
            {np !== undefined && data.rows.every((r) => r.from === data.rows[0].from && r.to === data.rows[0].to) && (
              <div className={`card`} style={{ padding: ".6rem .8rem", fontSize: ".88rem" }}>
                Net profit {fmtDate(from)} → {fmtDate(to)}: <b className={np >= 0 ? "pos" : "neg"}>{tk(np)}</b>
                {np <= 0 && " — no profit to share for a loss period."}
              </div>
            )}
            <div style={{ overflowX: "auto" }}>
              <table className="tbl">
                <thead><tr><th></th><th>Investor</th><th>Days counted</th><th className="num">Net profit</th><th className="num">Share</th><th className="num">Amount</th><th>Action</th></tr></thead>
                <tbody>{data.rows.map((r) => {
                  const l = lines[r.id] || { on: false, amount: "0", mode: "pay" as const };
                  const setL = (p: Partial<typeof l>) => {
                    // turning on a row whose period was already paid: ask once
                    if (p.on && !l.on && r.already > 0 && !l.again) {
                      if (!confirm("এই সময়ের লাভ আগে দেওয়া হয়েছে। আবার দেবেন?")) return;
                      p = { ...p, again: true };
                    }
                    setLines({ ...lines, [r.id]: { ...l, ...p } });
                  };
                  return (
                    <tr key={r.id}>
                      <td><input type="checkbox" checked={l.on} disabled={!canEdit} onChange={(ev) => setL({ on: ev.target.checked })} /></td>
                      <td><div style={{ fontWeight: 600 }}>{r.investor}</div><div className="sub">#{r.number} · {tk(r.principal)}</div>
                        {r.already > 0 && <div style={{ color: "var(--amber)", fontSize: ".75rem" }}>⚠ এই সময়ের লাভ আগেই {tk(r.already)} দেওয়া/যোগ করা হয়েছে</div>}</td>
                      <td className="sub">{fmtDate(r.from)} → {fmtDate(r.to)}</td>
                      <td className="num">{tk(r.netProfit)}</td>
                      <td className="num">{r.sharePct}%{r.scheme && <div className="sub" style={{ fontSize: ".72rem" }}>pool {r.poolPct}% × {r.poolCapitalDays ? Math.round(((r.capitalDays || 0) / r.poolCapitalDays) * 1000) / 10 : 0}% of capital-days</div>}<div className="pos" style={{ fontWeight: 600 }}>{tk(r.share)}</div></td>
                      <td className="num"><input className="input" style={{ width: 110, textAlign: "right" }} value={l.amount} disabled={!canEdit} onChange={(ev) => setL({ amount: ev.target.value, on: true })} inputMode="decimal" /></td>
                      <td><select className="input" value={l.mode} disabled={!canEdit} onChange={(ev) => setL({ mode: ev.target.value as "pay" | "reinvest" })}>
                        <option value="pay">Pay out · নগদ দিন</option><option value="reinvest">Reinvest · মূলধনে যোগ</option></select></td>
                    </tr>);
                })}</tbody>
              </table>
            </div>
            {canEdit && chosen.length > 0 && (
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: ".6rem" }}>
                <F label="Date"><input className="input" type="date" value={date} onChange={(ev) => setDate(ev.target.value)} /></F>
                {totalPay > 0 && <F label={`Pay ${tk(totalPay)} from`}><select className="input" value={accountId} onChange={(ev) => setAccountId(ev.target.value)}>{data.accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select></F>}
              </div>
            )}
          </>)}
        <div className="sub" style={{ fontSize: ".76rem" }}>Fixed %: net profit (Profit &amp; Loss, FIFO cost) of the days the investment was active × its %. Scheme: net profit of the scheme period × the pool % × the investor&apos;s share of taka × days. A loss gives no share; principal is never reduced.</div>
        {err(e)}
        {canEdit && chosen.length > 0 && <Foot busy={busy} onClose={onClose} onSave={save} label={`Record ${chosen.length} profit share${chosen.length === 1 ? "" : "s"}`} />}
      </div>
    </Modal>
  );
}

export function RollOverForm({ inv, accounts, schemes = [], onClose, onSaved }: { inv: Inv; accounts: Ref[]; schemes?: SchemeRow[]; onClose: () => void; onSaved: () => void }) {
  const dflt = inv.end_date >= today() ? new Date(Date.parse(inv.end_date) + 86400000).toISOString().slice(0, 10) : today();
  const sc0 = schemes.find((x) => x.end_date > inv.end_date && x.id !== inv.scheme_id) || schemes.find((x) => x.end_date > dflt);
  const [f, setF] = useState({ date: today(), months: sc0 ? 0 : 12, startDate: sc0 && sc0.start_date > inv.start_date ? sc0.start_date : dflt, endDate: sc0 ? sc0.end_date : addMonths(dflt, 12),
    sharePct: String(inv.share_pct), schemeId: sc0?.id || "", withProfit: inv.due > 0, extra: "", extraDate: "", extraAccountId: accounts[0]?.id || "", note: "" });
  const [busy, setBusy] = useState(false), [e, setE] = useState<string>();
  const sc = schemes.find((x) => x.id === f.schemeId);
  const extra = Number(f.extra) || 0;
  const carried = inv.principal + (f.withProfit ? inv.due : 0), total = carried + extra;
  const end = f.months ? addMonths(f.startDate, f.months) : f.endDate;
  const pickScheme = (id: string) => { const x = schemes.find((y) => y.id === id); setF((o) => x ? { ...o, schemeId: id, months: 0, startDate: x.start_date > inv.start_date ? x.start_date : o.startDate, endDate: x.end_date } : { ...o, schemeId: "", months: 12, endDate: addMonths(o.startDate, 12) }); };
  async function save() {
    setBusy(true); setE(undefined);
    const { ok, data } = await post("/api/investors", { op: "rollover", id: inv.id, ...f, endDate: f.months ? null : f.endDate, extraDate: f.extraDate || f.startDate });
    if (ok) onSaved(); else { setBusy(false); setE(data.error); }
  }
  return (
    <Modal title={`নতুন মেয়াদে রাখুন · ${inv.investor} #${inv.number}`} onClose={onClose} width={580}>
      <div style={{ display: "grid", gap: ".65rem" }}>
        <div className="sub">টাকা নগদে ফেরত না দিয়ে নতুন মেয়াদে আবার বিনিয়োগ (roll over)। এতে কোনো নগদ লেনদেন হয় না — শুধু নতুন টাকা যোগ হলে সেটা account-এ ঢোকে।</div>
        <label style={{ display: "flex", gap: ".5rem", alignItems: "center" }}>
          <input type="checkbox" checked={f.withProfit} onChange={(ev) => setF({ ...f, withProfit: ev.target.checked })} disabled={inv.due <= 0} />
          <span>লাভসহ roll over — unpaid profit ({tk(inv.due)}) নতুন মূলধনে যোগ হবে</span>
        </label>
        <RulePicker schemes={schemes} schemeId={f.schemeId} sharePct={f.sharePct} onScheme={pickScheme} onPct={(v) => setF({ ...f, sharePct: v })} />
        {!sc && <F label="New tenure">
          <div style={{ display: "flex", gap: ".35rem", flexWrap: "wrap" }}>
            {TENURES.map((m) => <button key={m} type="button" className={`chip ${f.months === m ? "on" : ""}`} onClick={() => setF({ ...f, months: m, endDate: addMonths(f.startDate, m) })}>{m < 12 ? `${m} months` : `${m / 12} year${m > 12 ? "s" : ""}`}</button>)}
            <button type="button" className={`chip ${f.months === 0 ? "on" : ""}`} onClick={() => setF({ ...f, months: 0 })}>Custom</button>
          </div>
        </F>}
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: ".6rem" }}>
          <F label="New term starts"><input className="input" type="date" value={f.startDate} onChange={(ev) => setF({ ...f, startDate: ev.target.value })} /></F>
          <F label="New term ends"><input className="input" type="date" value={end} onChange={(ev) => setF({ ...f, months: 0, endDate: ev.target.value })} /></F>
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: ".6rem" }}>
          <F label="New cash added (optional)"><input className="input" value={f.extra} onChange={(ev) => setF({ ...f, extra: ev.target.value })} inputMode="decimal" placeholder="0" /></F>
          {extra > 0 && <F label="Cash received on"><input className="input" type="date" value={f.extraDate || f.startDate} onChange={(ev) => setF({ ...f, extraDate: ev.target.value })} /></F>}
          {extra > 0 && <F label="Received into"><select className="input" value={f.extraAccountId} onChange={(ev) => setF({ ...f, extraAccountId: ev.target.value })}>{accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}<option value="">— Not through an account —</option></select></F>}
        </div>
        <div className="card" style={{ padding: ".7rem .9rem", background: "var(--green-soft)", fontSize: ".88rem" }}>
          <table style={{ width: "100%", borderCollapse: "collapse" }}><tbody>
            <tr><td>আগের মূলধন (principal)</td><td className="num">{tk(inv.principal)}</td></tr>
            {f.withProfit && inv.due > 0 && <tr><td>+ লাভ (roll over)</td><td className="num">{tk(inv.due)}</td></tr>}
            <tr><td>= Roll over (নগদ লেনদেন নেই)</td><td className="num">{tk(carried)}</td></tr>
            {extra > 0 && <tr><td>+ নতুন নগদ ({fmtDate(f.extraDate || f.startDate)})</td><td className="num">{tk(extra)}</td></tr>}
            <tr style={{ fontWeight: 700, borderTop: "1px solid var(--border)" }}><td>নতুন মোট মূলধন</td><td className="num">{tk(total)}</td></tr>
          </tbody></table>
          <div className="sub" style={{ marginTop: ".35rem" }}>{fmtDate(f.startDate)} → {fmtDate(end)} · {sc ? `${sc.name} (pool ${sc.pool_pct}%)` : `${f.sharePct}% of net profit`}
            {!f.withProfit && inv.due > 0 && <> · unpaid profit {tk(inv.due)} পাওনা থাকবে — “Share Profit” থেকে দিন।</>}</div>
        </div>
        {err(e)}
        <Foot busy={busy} onClose={onClose} onSave={save} label="নতুন মেয়াদ শুরু করুন" />
      </div>
    </Modal>
  );
}

export function CloseForm({ inv, accounts, onClose, onSaved }: { inv: Inv; accounts: Ref[]; onClose: () => void; onSaved: () => void }) {
  const [f, setF] = useState({ date: today(), accountId: accounts[0]?.id || "", note: "" });
  const [busy, setBusy] = useState(false), [e, setE] = useState<string>();
  async function save() {
    setBusy(true); setE(undefined);
    const { ok, data } = await post("/api/investors", { op: "close", id: inv.id, ...f });
    if (ok) onSaved(); else { setBusy(false); setE(data.error); }
  }
  return (
    <Modal title={`সব টাকা ফেরত · ${inv.investor} #${inv.number}`} onClose={onClose}>
      <div style={{ display: "grid", gap: ".65rem" }}>
        <div>মূলধন <b>{tk(inv.principal)}</b> ফেরত দিয়ে এই বিনিয়োগ শেষ করুন।</div>
        {inv.due > 0 && <div style={{ color: "var(--amber)", fontSize: ".85rem" }}>⚠ {tk(inv.due)} টাকা লাভ এখনো দেওয়া হয়নি। “লাভ দিন” থেকে সেটা আলাদা করে দিন।</div>}
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: ".6rem" }}>
          <F label="তারিখ"><input className="input" type="date" value={f.date} onChange={(ev) => setF({ ...f, date: ev.target.value })} /></F>
          <F label="কোন account থেকে"><select className="input" value={f.accountId} onChange={(ev) => setF({ ...f, accountId: ev.target.value })}>{accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select></F>
        </div>
        <F label="Note"><input className="input" value={f.note} onChange={(ev) => setF({ ...f, note: ev.target.value })} /></F>
        {err(e)}
        <Foot busy={busy} onClose={onClose} onSave={save} label="ফেরত দিয়ে শেষ করুন" />
      </div>
    </Modal>
  );
}

export function EditTermForm({ inv, schemes = [], onClose, onSaved }: { inv: Inv; schemes?: SchemeRow[]; onClose: () => void; onSaved: () => void }) {
  const [f, setF] = useState({ sharePct: String(inv.share_pct), schemeId: inv.scheme_id || "", startDate: inv.start_date, endDate: inv.end_date, note: inv.note || "" });
  const [busy, setBusy] = useState(false), [e, setE] = useState<string>();
  async function save() {
    setBusy(true); setE(undefined);
    const { ok, data } = await post("/api/investors", { op: "update_investment", id: inv.id, ...f });
    if (ok) onSaved(); else { setBusy(false); setE(data.error); }
  }
  return (
    <Modal title={`Edit Terms #${inv.number}`} onClose={onClose} width={520}>
      <div style={{ display: "grid", gap: ".65rem" }}>
        <RulePicker schemes={schemes} schemeId={f.schemeId} sharePct={f.sharePct} onScheme={(id) => setF({ ...f, schemeId: id })} onPct={(v) => setF({ ...f, sharePct: v })} />
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: ".6rem" }}>
          <F label="Start date"><input className="input" type="date" value={f.startDate} disabled={!!inv.rolled_from_id} onChange={(ev) => setF({ ...f, startDate: ev.target.value })} /></F>
          <F label="End date"><input className="input" type="date" value={f.endDate} onChange={(ev) => setF({ ...f, endDate: ev.target.value })} /></F>
        </div>
        <F label="Note"><input className="input" value={f.note} onChange={(ev) => setF({ ...f, note: ev.target.value })} /></F>
        <div className="sub" style={{ fontSize: ".76rem" }}>Profit already recorded is not changed. To fix the amount, use “✎ Edit” on the money-received line; to add more, “+ Add Money”.</div>
        {err(e)}
        <Foot busy={busy} onClose={onClose} onSave={save} />
      </div>
    </Modal>
  );
}

export function PhasePill({ inv }: { inv: Inv }) {
  if (inv.phase === "closed") return <span className="pill pill-muted">শেষ · টাকা ফেরত</span>;
  if (inv.phase === "rolled") return <span className="pill pill-muted">শেষ · নতুন মেয়াদে</span>;
  if (inv.phase === "matured") return <span className="pill pill-red">মেয়াদ শেষ</span>;
  if (inv.daysLeft <= 30) return <span className="pill pill-amber">{inv.daysLeft} দিন বাকি</span>;
  return <span className="pill pill-green">চলছে</span>;
}
