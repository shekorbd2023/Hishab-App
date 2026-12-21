// Investors — server only. Two ways an investment earns profit (all derived, nothing cached):
//
//  1. Fixed %  (no scheme): the investment earns  share_pct × net profit  for the days it is active
//     (its tenure ∩ the period being shared).
//  2. Scheme / pool (scheme_id set, e.g. mudaraba 50-50): ALL investors of the scheme together earn
//     pool_pct × net profit of the scheme period, split between them by CAPITAL × DAYS. Money that
//     came in later (top-up, new cash on a later date) or left earlier earns only for its own days.
//
//  Net profit is the Profit & Loss figure (FIFO cost). A loss period gives 0 profit share (the
//  investor's principal is not reduced).
//  "Earned" = profit share from the start of the term to min(today, end). "Due" = earned − profit
//  already paid or reinvested. Principal = money in (+ reinvested profit) − money paid back.
//  At the end of a term the owner pays the principal back, or rolls it into a new term (with or
//  without the due profit), optionally adding fresh money — on the rollover day or a later date.
//  Part of the money can be taken out during a term ("withdrawal", e.g. last term's profit that was
//  rolled in): capital drops the day after, and for a fixed-% term the % drops from that day too
//  (the move keeps the % that applied before it, so earlier days still earn at the old %).
//  Cash really moving goes through an account (investment_moves.account_id) and counts in that
//  account's balance; rollovers and reinvested profit are book entries only.
import { all, get, run, tx, par } from "./db";
import { uid, nowIso, todayIso } from "./util";
import { buildReport } from "./reports";

export type Scheme = {
  id: string; name: string; pool_pct: number; start_date: string; end_date: string; notice_months: number; note: string | null; created_at: string;
};
export type Investment = {
  id: string; investor_id: string; investor: string; number: number; amount: number; start_date: string; end_date: string;
  share_pct: number; status: string; rolled_from_id: string | null; scheme_id: string | null; note: string | null; created_at: string; closed_at: string | null;
};
export type Move = {
  id: string; investment_id: string; kind: string; amount: number; date: string; account_id: string | null; account: string | null;
  period_from: string | null; period_to: string | null; net_profit: number | null; share_pct: number | null; note: string | null; created_at: string;
};
export type InvSummary = Investment & {
  principal: number; cashIn: number; profitPaid: number; profitReinvested: number; earned: number; due: number;
  /** % of net profit this investment is earning now (fixed %, or its current slice of the scheme pool). */
  effPct: number; scheme: string | null; poolPct: number | null;
  /** How the term ended: money paid back and/or carried into the next term. */
  paidBack: number; rolledOut: number; withdrawn: number;
  daysLeft: number; matured: boolean; phase: "active" | "matured" | "closed" | "rolled";
};
export type ShareRow = { from: string; to: string; netProfit: number; share: number; pct: number; capitalDays?: number; poolCapitalDays?: number };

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
export function addDays(iso: string, n: number) {
  const t = new Date(iso + "T00:00:00Z"); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10);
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

/* ----------------------------- Capital × days ----------------------------- */
const CAP_SIGN: Record<string, number> = { capital_in: 1, rollover_in: 1, profit_reinvested: 1, principal_return: -1, rollover_out: -1, withdrawal: -1 };

/** Taka-days of capital an investment had working in [a, b] (both inclusive), from its moves. */
export function capitalDays(inv: Pick<Investment, "start_date" | "end_date">, moves: Move[], a: string, b: string): number {
  const from = max(a, inv.start_date), to = min(b, inv.end_date);
  if (from > to) return 0;
  // capital changes take effect on their date; money leaving (pay back / roll out) on the last day stops the day after
  const ev = moves.filter((m) => CAP_SIGN[m.kind]).map((m) => ({ d: CAP_SIGN[m.kind] < 0 ? addDays(m.date, 1) : max(m.date, inv.start_date), x: CAP_SIGN[m.kind] * m.amount }))
    .sort((p, q) => (p.d < q.d ? -1 : p.d > q.d ? 1 : 0));
  let bal = 0, total = 0, cur = from;
  for (const e of ev) {
    if (e.d <= from) { bal += e.x; continue; }
    if (e.d > to) break;
    total += bal * dayDiff(cur, e.d);
    bal += e.x; cur = e.d;
  }
  total += bal * (dayDiff(cur, to) + 1);
  return Math.max(0, total);
}

type Ctx = { schemes: Map<string, Scheme>; invs: Investment[]; movesBy: Map<string, Move[]>; memo: Map<string, number> };

/** Profit share of one investment for [from, to]. */
export async function shareOf(bid: string, inv: Investment, from: string, to: string, c: Ctx): Promise<ShareRow> {
  const sc = inv.scheme_id ? c.schemes.get(inv.scheme_id) : undefined;
  if (!sc) {
    const f = max(from, inv.start_date), t = min(to, inv.end_date);
    if (f > t) return { from: f, to: t, netProfit: 0, share: 0, pct: inv.share_pct };
    // withdrawals lower the % from the day after; each keeps the % that applied before it
    const wd = (c.movesBy.get(inv.id) || []).filter((m) => m.kind === "withdrawal" && m.share_pct !== null).sort((p, q) => (p.date < q.date ? -1 : 1));
    const segs: { a: string; b: string; pct: number }[] = [];
    let cur = f;
    for (let k = 0; k <= wd.length; k++) {
      const end = k < wd.length ? min(wd[k].date, t) : t;
      const pct = k < wd.length ? Number(wd[k].share_pct) : inv.share_pct;
      if (cur <= end) { segs.push({ a: cur, b: end, pct }); cur = addDays(end, 1); }
      if (cur > t) break;
    }
    if (segs.length <= 1) {
      const pct = segs[0]?.pct ?? inv.share_pct;
      const np = await netProfit(bid, f, t, c.memo);
      return { from: f, to: t, netProfit: r2(np), share: np > 0 ? r2((np * pct) / 100) : 0, pct };
    }
    // a loss in the whole window still gives 0; otherwise each slice earns at its own %
    const [npAll, ...parts] = await Promise.all([netProfit(bid, f, t, c.memo), ...segs.map((s) => netProfit(bid, s.a, s.b, c.memo))]);
    const share = npAll > 0 ? Math.max(0, segs.reduce((acc, s, k) => acc + (parts[k] * s.pct) / 100, 0)) : 0;
    return { from: f, to: t, netProfit: r2(npAll), share: r2(Math.min(share, npAll)), pct: npAll > 0 ? Math.round((share / npAll) * 1e6) / 1e4 : inv.share_pct };
  }
  // pooled: net profit of the whole scheme window, split by capital × days of every investment in it
  const wf = max(from, sc.start_date), wt = min(to, sc.end_date);
  const own = { from: max(wf, inv.start_date), to: min(wt, inv.end_date) };
  if (wf > wt || own.from > own.to) return { ...own, netProfit: 0, share: 0, pct: 0 };
  const members = c.invs.filter((i) => i.scheme_id === sc.id);
  const mine = capitalDays(inv, c.movesBy.get(inv.id) || [], wf, wt);
  const pool = members.reduce((a, i) => a + capitalDays(i, c.movesBy.get(i.id) || [], wf, wt), 0);
  const np = await netProfit(bid, wf, wt, c.memo);
  const pct = pool > 0 ? (sc.pool_pct * mine) / pool : 0;
  return { from: wf, to: wt, netProfit: r2(np), share: np > 0 ? r2((np * pct) / 100) : 0, pct: Math.round(pct * 1000) / 1000, capitalDays: Math.round(mine), poolCapitalDays: Math.round(pool) };
}

export async function loadContext(bid: string) {
  const [invs, moves, schemes] = await par(
    () => all<Investment>(`SELECT i.*, v.name investor FROM investments i JOIN investors v ON v.id=i.investor_id WHERE i.business_id=? ORDER BY i.start_date DESC, i.number DESC`, [bid]),
    () => all<Move>(`SELECT m.*, a.name account FROM investment_moves m LEFT JOIN accounts a ON a.id=m.account_id WHERE m.business_id=? ORDER BY m.date, m.created_at`, [bid]),
    () => all<Scheme>("SELECT * FROM investment_schemes WHERE business_id=? ORDER BY start_date DESC, created_at DESC", [bid]),
  );
  const movesBy = new Map<string, Move[]>();
  for (const m of moves) { if (!movesBy.has(m.investment_id)) movesBy.set(m.investment_id, []); movesBy.get(m.investment_id)!.push(m); }
  const ctx: Ctx = { schemes: new Map(schemes.map((s) => [s.id, s])), invs, movesBy, memo: new Map() };
  return { invs, moves, schemes, ctx };
}

export async function loadInvestments(bid: string, investorId?: string): Promise<{ list: InvSummary[]; moves: Move[]; schemes: (Scheme & { capital: number; members: number })[] }> {
  const { invs, moves, schemes, ctx } = await loadContext(bid);
  const today = todayIso();
  // net profit for every distinct window, fetched together
  const windows = new Set<string>();
  for (const i of invs.filter((x) => x.status === "active")) {
    const sc = i.scheme_id ? ctx.schemes.get(i.scheme_id) : undefined;
    const f = sc ? sc.start_date : i.start_date, t = min(today, sc ? sc.end_date : i.end_date);
    if (f <= t) windows.add(f + "|" + t);
  }
  await Promise.all([...windows].map((w) => { const [f, t] = w.split("|"); return netProfit(bid, f, t, ctx.memo); }));

  const out: InvSummary[] = [];
  for (const i of invs) {
    if (investorId && i.investor_id !== investorId) continue;
    const mv = ctx.movesBy.get(i.id) || [];
    const sum = (k: string) => r2(mv.filter((m) => m.kind === k).reduce((a, m) => a + m.amount, 0));
    const profitPaid = sum("profit_paid"), profitReinvested = sum("profit_reinvested");
    const sc = i.scheme_id ? ctx.schemes.get(i.scheme_id) : undefined;
    let earned = profitPaid + profitReinvested, effPct = i.share_pct;
    if (i.status === "active") {
      const s = await shareOf(bid, i, sc ? sc.start_date : i.start_date, min(today, i.end_date), ctx);
      earned = Math.max(earned, s.share);
      if (sc) effPct = s.pct;
    } else if (sc) {
      effPct = (await shareOf(bid, i, sc.start_date, min(sc.end_date, i.closed_at || i.end_date), ctx)).pct;
    }
    const matured = today > i.end_date;
    const capIn = sum("capital_in"), rolledIn = sum("rollover_in"), paidBack = sum("principal_return"), rolledOut = sum("rollover_out"), withdrawn = sum("withdrawal");
    out.push({
      ...i, principal: r2(capIn + rolledIn + profitReinvested - withdrawn), withdrawn, cashIn: capIn, profitPaid, profitReinvested,
      earned: r2(earned), due: r2(Math.max(0, earned - profitPaid - profitReinvested)), effPct, scheme: sc?.name ?? null, poolPct: sc?.pool_pct ?? null,
      paidBack, rolledOut, daysLeft: dayDiff(today, i.end_date), matured,
      phase: i.status === "closed" ? "closed" : i.status === "rolled" ? "rolled" : matured ? "matured" : "active",
    });
  }
  const live = invs.filter((i) => i.status === "active");
  const schemeRows = schemes.map((s) => {
    const m = live.filter((i) => i.scheme_id === s.id);
    const capital = m.reduce((a, i) => {
      const mv = ctx.movesBy.get(i.id) || [];
      return a + mv.reduce((b, x) => b + (CAP_SIGN[x.kind] || 0) * x.amount, 0);
    }, 0);
    return { ...s, capital: r2(capital), members: m.length };
  });
  return { list: out, moves: investorId ? moves.filter((m) => out.some((i) => i.id === m.investment_id)) : moves, schemes: schemeRows };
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

export async function createInvestment(bid: string, a: { investorId: string; amount: number; startDate: string; endDate: string; sharePct: number; schemeId: string | null; accountId: string | null; note?: string | null }, by?: string) {
  return tx(async () => {
    const id = uid(), number = await nextNumber(bid);
    await run(`INSERT INTO investments (id, business_id, investor_id, number, amount, start_date, end_date, share_pct, status, scheme_id, note, created_by, created_at)
               VALUES (?,?,?,?,?,?,?,?, 'active', ?,?,?,?)`, [id, bid, a.investorId, number, r2(a.amount), a.startDate, a.endDate, a.sharePct, a.schemeId, a.note || null, by || null, nowIso()]);
    await move(bid, { investment_id: id, kind: "capital_in", amount: a.amount, date: a.startDate, account_id: a.accountId, note: a.accountId ? "Investment received" : "Investment (recorded, cash not through an account)" }, by);
    return { id, number };
  });
}

/** Extra money added to a running investment on its own date (earns only from that date in a scheme). */
export async function addCapital(bid: string, inv: InvSummary, a: { amount: number; date: string; accountId: string | null; note?: string | null }, by?: string) {
  return tx(async () => {
    await move(bid, { investment_id: inv.id, kind: "capital_in", amount: a.amount, date: a.date, account_id: a.accountId, note: a.note || "Additional investment" }, by);
    await run("UPDATE investments SET amount = amount + ? WHERE id=? AND business_id=?", [r2(a.amount), inv.id, bid]);
  });
}

export async function recordProfit(bid: string, a: { investmentId: string; amount: number; date: string; mode: "pay" | "reinvest"; accountId: string | null; from: string; to: string; netProfit: number; sharePct: number; note?: string | null }, by?: string) {
  await move(bid, {
    investment_id: a.investmentId, kind: a.mode === "pay" ? "profit_paid" : "profit_reinvested", amount: a.amount, date: a.date,
    account_id: a.mode === "pay" ? a.accountId : null, period_from: a.from, period_to: a.to, net_profit: a.netProfit, share_pct: a.sharePct,
    note: a.note || (a.mode === "pay" ? "Profit share paid" : "Profit share added to principal"),
  }, by);
}

/**
 * Take part of the money out of a running term (e.g. last term's profit that was rolled in).
 * Capital drops from the day after `date`. Fixed %: the term's % becomes `newPct` from then on; the
 * move remembers the old % so the days before still earn at it.
 */
export async function withdraw(bid: string, inv: InvSummary, a: { amount: number; date: string; accountId: string | null; newPct: number | null; note?: string | null }, by?: string) {
  return tx(async () => {
    await move(bid, {
      investment_id: inv.id, kind: "withdrawal", amount: a.amount, date: a.date, account_id: a.accountId,
      share_pct: inv.scheme_id ? null : inv.share_pct, note: a.note || "Money taken out",
    }, by);
    if (!inv.scheme_id && a.newPct !== null) await run("UPDATE investments SET share_pct=? WHERE id=? AND business_id=?", [a.newPct, inv.id, bid]);
  });
}

export async function closeInvestment(bid: string, inv: InvSummary, a: { date: string; accountId: string | null; note?: string | null }, by?: string) {
  return tx(async () => {
    await move(bid, { investment_id: inv.id, kind: "principal_return", amount: inv.principal, date: a.date, account_id: a.accountId, note: a.note || "Principal paid back" }, by);
    await run("UPDATE investments SET status='closed', closed_at=? WHERE id=? AND business_id=?", [a.date, inv.id, bid]);
  });
}

/**
 * Roll a (usually matured) investment into a new term — the money is not paid out, it stays in the
 * business. withProfit: the due profit is carried too. extra: fresh cash added (on extraDate, default
 * the new term's first day). The new term can join a scheme (pool) or use a fixed %.
 */
export async function rollOver(bid: string, inv: InvSummary, a: {
  date: string; months: number; endDate?: string | null; startDate?: string | null; sharePct: number; schemeId: string | null;
  withProfit: boolean; extra: number; extraDate?: string | null; extraAccountId: string | null; note?: string | null;
}, by?: string) {
  return tx(async () => {
    const date = a.date;
    if (a.withProfit && inv.due > 0)
      await move(bid, { investment_id: inv.id, kind: "profit_reinvested", amount: inv.due, date, account_id: null, period_from: inv.start_date, period_to: min(inv.end_date, date), share_pct: inv.effPct, note: "Due profit rolled into the new term" }, by);
    const carried = r2(inv.principal + (a.withProfit ? inv.due : 0));
    await move(bid, { investment_id: inv.id, kind: "rollover_out", amount: carried, date, account_id: null, note: "Rolled over into a new term" }, by);
    await run("UPDATE investments SET status='rolled', closed_at=? WHERE id=? AND business_id=?", [date, inv.id, bid]);
    // new term starts the day after the old one ends (or on the rollover date if that is later), unless given
    const start = a.startDate || max(date, addDays(inv.end_date, 1));
    const end = a.endDate && a.endDate > start ? a.endDate : addMonths(start, a.months || 12);
    const id = uid(), number = await nextNumber(bid);
    await run(`INSERT INTO investments (id, business_id, investor_id, number, amount, start_date, end_date, share_pct, status, rolled_from_id, scheme_id, note, created_by, created_at)
               VALUES (?,?,?,?,?,?,?,?, 'active', ?,?,?,?,?)`, [id, bid, inv.investor_id, number, r2(carried + (a.extra || 0)), start, end, a.sharePct, inv.id, a.schemeId, a.note || null, by || null, nowIso()]);
    await move(bid, { investment_id: id, kind: "rollover_in", amount: carried, date: start, account_id: null, note: `Rolled over from #${inv.number}${a.withProfit && inv.due > 0 ? " (principal + profit)" : ""}` }, by);
    if (a.extra > 0) await move(bid, { investment_id: id, kind: "capital_in", amount: a.extra, date: a.extraDate && a.extraDate > start ? a.extraDate : start, account_id: a.extraAccountId, note: "New cash added" }, by);
    return { id, number, amount: r2(carried + (a.extra || 0)), start, end, carried };
  });
}

export const MOVE_LABEL: Record<string, string> = {
  capital_in: "Investment received", rollover_in: "Rolled over in", profit_paid: "Profit paid", profit_reinvested: "Profit reinvested",
  principal_return: "Principal returned", rollover_out: "Rolled over out", withdrawal: "Money taken out",
};
/** Cash effect on the business account (+ in, − out); 0 for book-only moves. */
export const moveDelta = (m: { kind: string; amount: number; account_id: string | null }) =>
  !m.account_id ? 0 : m.kind === "capital_in" ? m.amount : m.kind === "profit_paid" || m.kind === "principal_return" || m.kind === "withdrawal" ? -m.amount : 0;
