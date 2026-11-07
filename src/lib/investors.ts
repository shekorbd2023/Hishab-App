// Investors — fixed amount, fixed tenure, fixed % of the business's NET PROFIT. Server only.
//
// Rules (all derived, nothing cached):
//  • An investment earns  share_pct × net profit  for the days it is active
//    (its tenure ∩ the period being shared). Net profit is the Profit & Loss figure (FIFO cost).
//    A loss in a period gives 0 profit share (the investor's principal is not reduced).
//  • "Earned" = share of net profit from start_date to min(today, end_date).
//    "Due" = earned − profit already paid or reinvested.
//  • Principal = amount (+ profit reinvested into it during the term).
//  • At the end of the tenure the owner either pays the principal back, or rolls it into a new
//    term (with or without the due profit), optionally adding fresh money.
//  • Cash really moving goes through an account (investment_moves.account_id) and counts in that
//    account's balance; rollovers and reinvested profit are book entries only.
import { all, get, run, tx, par } from "./db";
import { uid, nowIso, todayIso } from "./util";
import { buildReport } from "./reports";

export type Investment = {
  id: string; investor_id: string; investor: string; number: number; amount: number; start_date: string; end_date: string;
  share_pct: number; status: string; rolled_from_id: string | null; note: string | null; created_at: string; closed_at: string | null;
};
export type Move = {
  id: string; investment_id: string; kind: string; amount: number; date: string; account_id: string | null; account: string | null;
  period_from: string | null; period_to: string | null; net_profit: number | null; share_pct: number | null; note: string | null; created_at: string;
};
export type InvSummary = Investment & {
  principal: number; profitPaid: number; profitReinvested: number; earned: number; due: number;
  daysLeft: number; matured: boolean; phase: "active" | "matured" | "closed" | "rolled";
};

const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
const min = (a: string, b: string) => (a < b ? a : b);
const max = (a: string, b: string) => (a > b ? a : b);
export const dayDiff = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000);
export function addMonths(iso: string, months: number): string {
  const [y, m, d] = iso.split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1 + months, d));
  t.setUTCDate(t.getUTCDate() - 1); // tenure end is inclusive: 1 Jan + 12 months → 31 Dec
  return t.toISOString().slice(0, 10);
}

/** Net profit (Profit & Loss, FIFO) for [from, to]. Memoised per request via the passed map. */
export async function netProfit(bid: string, from: string, to: string, memo?: Map<string, number>): Promise<number> {
  if (from > to) return 0;
  const k = from + "|" + to;
  if (memo?.has(k)) return memo.get(k)!;
  const rep = await buildReport(bid, "profit-and-loss", { range: "custom", from, to });
  const np = rep.rows.find((r) => r.id === "np");
  const v = Number(np?.c.a ?? 0) || 0;
  memo?.set(k, v);
  return v;
}

/** Profit share of one investment for [from, to] (clipped to its tenure). */
export async function shareFor(bid: string, inv: Pick<Investment, "start_date" | "end_date" | "share_pct">, from: string, to: string, memo?: Map<string, number>) {
  const f = max(from, inv.start_date), t = min(to, inv.end_date);
  if (f > t) return { from: f, to: t, netProfit: 0, share: 0 };
  const np = await netProfit(bid, f, t, memo);
  return { from: f, to: t, netProfit: r2(np), share: np > 0 ? r2((np * inv.share_pct) / 100) : 0 };
}

export async function loadInvestments(bid: string, investorId?: string): Promise<{ list: InvSummary[]; moves: Move[] }> {
  const where = investorId ? "AND i.investor_id=?" : "";
  const args = investorId ? [bid, investorId] : [bid];
  const [list, moves] = await par(
    () => all<Investment>(`SELECT i.*, v.name investor FROM investments i JOIN investors v ON v.id=i.investor_id WHERE i.business_id=? ${where} ORDER BY i.start_date DESC, i.number DESC`, args),
    () => all<Move>(`SELECT m.*, a.name account FROM investment_moves m JOIN investments i ON i.id=m.investment_id LEFT JOIN accounts a ON a.id=m.account_id
                     WHERE m.business_id=? ${where} ORDER BY m.date, m.created_at`, args),
  );
  const today = todayIso();
  const memo = new Map<string, number>();
  const out: InvSummary[] = [];
  // net profit for each distinct earning window, fetched together
  const windows = list.filter((i) => i.status === "active").map((i) => [i.start_date, min(today, i.end_date)] as const);
  await Promise.all(windows.map(([f, t]) => netProfit(bid, f, t, memo)));
  for (const i of list) {
    const mv = moves.filter((m) => m.investment_id === i.id);
    const sum = (k: string) => r2(mv.filter((m) => m.kind === k).reduce((a, m) => a + m.amount, 0));
    const profitPaid = sum("profit_paid"), profitReinvested = sum("profit_reinvested");
    let earned = profitPaid + profitReinvested;
    if (i.status === "active") earned = Math.max(earned, (await shareFor(bid, i, i.start_date, min(today, i.end_date), memo)).share);
    const matured = today > i.end_date;
    out.push({
      ...i, principal: r2(i.amount + profitReinvested), profitPaid, profitReinvested, earned: r2(earned),
      due: r2(Math.max(0, earned - profitPaid - profitReinvested)), daysLeft: dayDiff(today, i.end_date), matured,
      phase: i.status === "closed" ? "closed" : i.status === "rolled" ? "rolled" : matured ? "matured" : "active",
    });
  }
  return { list: out, moves };
}

/* ============================== Writes ============================== */
async function nextNumber(bid: string) {
  return ((await get<{ n: number }>("SELECT COALESCE(MAX(number),0) n FROM investments WHERE business_id=?", [bid]))?.n ?? 0) + 1;
}
async function move(bid: string, m: Omit<Move, "id" | "account" | "created_at" | "net_profit" | "share_pct" | "period_from" | "period_to"> & Partial<Move>, by?: string) {
  await run(`INSERT INTO investment_moves (id, business_id, investment_id, kind, amount, date, account_id, period_from, period_to, net_profit, share_pct, note, created_by, created_at)
             VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    [uid(), bid, m.investment_id, m.kind, r2(m.amount), m.date, m.account_id || null, m.period_from || null, m.period_to || null, m.net_profit ?? null, m.share_pct ?? null, m.note || null, by || null, nowIso()]);
}

export async function createInvestment(bid: string, a: { investorId: string; amount: number; startDate: string; endDate: string; sharePct: number; accountId: string | null; note?: string | null }, by?: string) {
  return tx(async () => {
    const id = uid(), number = await nextNumber(bid);
    await run(`INSERT INTO investments (id, business_id, investor_id, number, amount, start_date, end_date, share_pct, status, note, created_by, created_at)
               VALUES (?,?,?,?,?,?,?,?, 'active', ?,?,?)`, [id, bid, a.investorId, number, r2(a.amount), a.startDate, a.endDate, a.sharePct, a.note || null, by || null, nowIso()]);
    await move(bid, { investment_id: id, kind: "capital_in", amount: a.amount, date: a.startDate, account_id: a.accountId, note: a.accountId ? "Investment received" : "Investment (recorded, cash not through an account)" }, by);
    return { id, number };
  });
}

export async function recordProfit(bid: string, a: { investmentId: string; amount: number; date: string; mode: "pay" | "reinvest"; accountId: string | null; from: string; to: string; netProfit: number; sharePct: number; note?: string | null }, by?: string) {
  await move(bid, {
    investment_id: a.investmentId, kind: a.mode === "pay" ? "profit_paid" : "profit_reinvested", amount: a.amount, date: a.date,
    account_id: a.mode === "pay" ? a.accountId : null, period_from: a.from, period_to: a.to, net_profit: a.netProfit, share_pct: a.sharePct,
    note: a.note || (a.mode === "pay" ? "Profit share paid" : "Profit share added to principal"),
  }, by);
}

export async function closeInvestment(bid: string, inv: InvSummary, a: { date: string; accountId: string | null; note?: string | null }, by?: string) {
  return tx(async () => {
    await move(bid, { investment_id: inv.id, kind: "principal_return", amount: inv.principal, date: a.date, account_id: a.accountId, note: a.note || "Principal paid back" }, by);
    await run("UPDATE investments SET status='closed', closed_at=? WHERE id=? AND business_id=?", [a.date, inv.id, bid]);
  });
}

/** Roll a (usually matured) investment into a new term. withProfit: due profit is added to the new principal. */
export async function rollOver(bid: string, inv: InvSummary, a: { date: string; months: number; endDate?: string | null; sharePct: number; withProfit: boolean; extra: number; extraAccountId: string | null; note?: string | null }, by?: string) {
  return tx(async () => {
    const date = a.date;
    if (a.withProfit && inv.due > 0)
      await move(bid, { investment_id: inv.id, kind: "profit_reinvested", amount: inv.due, date, account_id: null, period_from: inv.start_date, period_to: min(inv.end_date, date), share_pct: inv.share_pct, note: "Due profit rolled into the new term" }, by);
    const carried = r2(inv.principal + (a.withProfit ? inv.due : 0));
    await move(bid, { investment_id: inv.id, kind: "rollover_out", amount: carried, date, account_id: null, note: "Rolled over into a new term" }, by);
    await run("UPDATE investments SET status='rolled', closed_at=? WHERE id=? AND business_id=?", [date, inv.id, bid]);
    // new term starts the day after the old one ends (or on the rollover date if that is later)
    const start = max(date, addDays(inv.end_date, 1));
    const end = a.endDate && a.endDate > start ? a.endDate : addMonths(start, a.months || 12);
    const id = uid(), number = await nextNumber(bid);
    await run(`INSERT INTO investments (id, business_id, investor_id, number, amount, start_date, end_date, share_pct, status, rolled_from_id, note, created_by, created_at)
               VALUES (?,?,?,?,?,?,?,?, 'active', ?,?,?,?)`, [id, bid, inv.investor_id, number, r2(carried + (a.extra || 0)), start, end, a.sharePct, inv.id, a.note || null, by || null, nowIso()]);
    await move(bid, { investment_id: id, kind: "rollover_in", amount: carried, date: start, account_id: null, note: `Rolled over from #${inv.number}${a.withProfit && inv.due > 0 ? " (with profit)" : ""}` }, by);
    if (a.extra > 0) await move(bid, { investment_id: id, kind: "capital_in", amount: a.extra, date: start, account_id: a.extraAccountId, note: "Additional investment" }, by);
    return { id, number, amount: r2(carried + (a.extra || 0)), start, end };
  });
}

export function addDays(iso: string, n: number) {
  const t = new Date(iso + "T00:00:00Z"); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10);
}

export const MOVE_LABEL: Record<string, string> = {
  capital_in: "Investment received", rollover_in: "Rolled over in", profit_paid: "Profit paid", profit_reinvested: "Profit reinvested",
  principal_return: "Principal returned", rollover_out: "Rolled over out",
};
/** Cash effect on the business account (+ in, − out); 0 for book-only moves. */
export const moveDelta = (m: { kind: string; amount: number; account_id: string | null }) =>
  !m.account_id ? 0 : m.kind === "capital_in" ? m.amount : m.kind === "profit_paid" || m.kind === "principal_return" ? -m.amount : 0;
