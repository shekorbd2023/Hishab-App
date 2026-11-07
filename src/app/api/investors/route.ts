// Investors (Owner/Admin write; Partner read-only via pages).
import { NextResponse } from "next/server";
import { requireCtx, belongs } from "@/lib/auth";
import { get, run, all } from "@/lib/db";
import { uid, nowIso, todayIso } from "@/lib/util";
import { logAudit } from "@/lib/audit";
import { tk } from "@/lib/format";
import { createInvestment, recordProfit, closeInvestment, rollOver, loadInvestments, shareFor, addMonths } from "@/lib/investors";

const iso = (v: unknown) => (typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null);
const pos = (v: unknown) => { const n = Number(v); return Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : 0; };
const txt = (v: unknown, n = 300) => (typeof v === "string" ? v.trim().slice(0, n) : "") || null;
const bad = (error: string, status = 400) => NextResponse.json({ error }, { status });

export async function POST(req: Request) {
  const ctx = await requireCtx();
  if (!ctx) return bad("Unauthorized", 401);
  if (ctx.role !== "Owner" && ctx.role !== "Admin") return bad("Only the Owner or an Admin can change investments.", 403);
  const bid = ctx.business.id;
  const b = await req.json().catch(() => ({}));
  const audit = (action: "create" | "update" | "delete", entity: string, entityId: string, summary: string) =>
    logAudit({ businessId: bid, userId: ctx.user.id, userName: ctx.user.name, action, entity, entityId, summary });
  const invOf = async (id: unknown) => {
    const row = await get<{ investor_id: string }>("SELECT investor_id FROM investments WHERE id=? AND business_id=?", [String(id || ""), bid]);
    if (!row) return null;
    return (await loadInvestments(bid, row.investor_id)).list.find((i) => i.id === id) || null;
  };
  const acct = async (id: unknown) => (id ? ((await belongs("accounts", id, bid)) ? String(id) : undefined) : null);

  switch (b.op) {
    case "save_investor": {
      const name = txt(b.name, 120);
      if (!name) return bad("Name is required");
      const f = [name, txt(b.phone, 30), txt(b.email, 120), txt(b.address, 300), txt(b.notes, 1000)];
      if (b.id) {
        const r = await run("UPDATE investors SET name=?, phone=?, email=?, address=?, notes=? WHERE id=? AND business_id=?", [...f, String(b.id), bid]);
        if (!r.changes) return bad("Not found", 404);
        await audit("update", "investor", String(b.id), `Edited investor ${name}`);
        return NextResponse.json({ ok: true, id: b.id });
      }
      const id = uid();
      await run("INSERT INTO investors (id, business_id, name, phone, email, address, notes, created_at) VALUES (?,?,?,?,?,?,?,?)", [id, bid, ...f, nowIso()]);
      await audit("create", "investor", id, `Added investor ${name}`);
      return NextResponse.json({ ok: true, id });
    }
    case "delete_investor": {
      const n = await get<{ n: number }>("SELECT COUNT(*) n FROM investments WHERE investor_id=? AND business_id=?", [String(b.id), bid]);
      if (n && n.n > 0) return bad("This investor has investments. Delete those first.", 409);
      await run("DELETE FROM investors WHERE id=? AND business_id=?", [String(b.id), bid]);
      await audit("delete", "investor", String(b.id), "Deleted investor");
      return NextResponse.json({ ok: true });
    }
    case "create_investment": {
      const v = await get<{ name: string }>("SELECT name FROM investors WHERE id=? AND business_id=?", [String(b.investorId || ""), bid]);
      if (!v) return bad("Choose an investor");
      const amount = pos(b.amount), sharePct = Number(b.sharePct);
      const startDate = iso(b.startDate) || todayIso();
      const endDate = iso(b.endDate) || (Number(b.months) > 0 ? addMonths(startDate, Number(b.months)) : null);
      if (!amount) return bad("Enter the amount");
      if (!(sharePct > 0 && sharePct <= 100)) return bad("Profit share must be between 0 and 100%");
      if (!endDate || endDate <= startDate) return bad("Tenure end must be after the start date");
      const accountId = await acct(b.accountId);
      if (accountId === undefined) return bad("Account not found");
      const r = await createInvestment(bid, { investorId: String(b.investorId), amount, startDate, endDate, sharePct, accountId, note: txt(b.note) }, ctx.user.id);
      await audit("create", "investment", r.id, `Investment #${r.number}: ${v.name} ${tk(amount)} at ${sharePct}% of net profit, ${startDate} → ${endDate}`);
      return NextResponse.json({ ok: true, ...r });
    }
    case "update_investment": {
      const inv = await invOf(b.id);
      if (!inv) return bad("Not found", 404);
      const sharePct = Number(b.sharePct), endDate = iso(b.endDate);
      if (!(sharePct > 0 && sharePct <= 100)) return bad("Profit share must be between 0 and 100%");
      if (!endDate || endDate <= inv.start_date) return bad("Tenure end must be after the start date");
      await run("UPDATE investments SET share_pct=?, end_date=?, note=? WHERE id=? AND business_id=?", [sharePct, endDate, txt(b.note), inv.id, bid]);
      await audit("update", "investment", inv.id, `Investment #${inv.number}: ${sharePct}% until ${endDate}`);
      return NextResponse.json({ ok: true });
    }
    case "delete_investment": {
      const inv = await invOf(b.id);
      if (!inv) return bad("Not found", 404);
      const later = await get<{ n: number }>("SELECT COUNT(*) n FROM investments WHERE rolled_from_id=? AND business_id=?", [inv.id, bid]);
      if (later && later.n) return bad("This term was rolled into a newer one. Delete the newer term first.", 409);
      const moves = await get<{ n: number }>("SELECT COUNT(*) n FROM investment_moves WHERE investment_id=? AND kind NOT IN ('capital_in','rollover_in')", [inv.id]);
      if (moves && moves.n) return bad("Profit or principal has been recorded for this investment. Delete those entries first.", 409);
      await run("DELETE FROM investments WHERE id=? AND business_id=?", [inv.id, bid]);
      if (inv.rolled_from_id) {
        // undo the rollover on the previous term
        await run("DELETE FROM investment_moves WHERE investment_id=? AND kind='rollover_out'", [inv.rolled_from_id]);
        await run("DELETE FROM investment_moves WHERE investment_id=? AND kind='profit_reinvested' AND note='Due profit rolled into the new term'", [inv.rolled_from_id]);
        await run("UPDATE investments SET status='active', closed_at=NULL WHERE id=? AND business_id=?", [inv.rolled_from_id, bid]);
      }
      await audit("delete", "investment", inv.id, `Deleted investment #${inv.number} (${inv.investor})`);
      return NextResponse.json({ ok: true });
    }
    case "record_profit": {
      // b.items: [{ investmentId, amount, mode: "pay"|"reinvest" }], b.from, b.to, b.date, b.accountId
      const from = iso(b.from), to = iso(b.to), date = iso(b.date) || todayIso();
      if (!from || !to || from > to) return bad("Choose the profit period");
      const accountId = await acct(b.accountId);
      if (accountId === undefined) return bad("Account not found");
      const items = Array.isArray(b.items) ? b.items.slice(0, 200) : [];
      if (!items.length) return bad("Nothing to record");
      const memo = new Map<string, number>();
      let n = 0;
      for (const it of items) {
        const inv = await invOf(it.investmentId);
        if (!inv || inv.status !== "active") continue;
        const amount = pos(it.amount);
        if (!amount) continue;
        const mode = it.mode === "reinvest" ? "reinvest" : "pay";
        if (mode === "pay" && !accountId) return bad("Choose the account the profit is paid from");
        const s = await shareFor(bid, inv, from, to, memo);
        await recordProfit(bid, { investmentId: inv.id, amount, date, mode, accountId, from: s.from, to: s.to, netProfit: s.netProfit, sharePct: inv.share_pct }, ctx.user.id);
        await audit("create", "investment", inv.id, `Investment #${inv.number} (${inv.investor}): profit ${tk(amount)} ${mode === "pay" ? "paid" : "reinvested"} for ${s.from} → ${s.to}`);
        n++;
      }
      return NextResponse.json({ ok: true, recorded: n });
    }
    case "close": {
      const inv = await invOf(b.id);
      if (!inv || inv.status !== "active") return bad("Not found or already closed", 404);
      const accountId = await acct(b.accountId);
      if (!accountId) return bad("Choose the account the principal is paid from");
      await closeInvestment(bid, inv, { date: iso(b.date) || todayIso(), accountId, note: txt(b.note) }, ctx.user.id);
      await audit("update", "investment", inv.id, `Investment #${inv.number} (${inv.investor}) closed — principal ${tk(inv.principal)} paid back`);
      return NextResponse.json({ ok: true, unpaidProfit: inv.due });
    }
    case "rollover": {
      const inv = await invOf(b.id);
      if (!inv || inv.status !== "active") return bad("Not found or already closed", 404);
      const sharePct = Number(b.sharePct) || inv.share_pct;
      if (!(sharePct > 0 && sharePct <= 100)) return bad("Profit share must be between 0 and 100%");
      const extra = pos(b.extra);
      const extraAccountId = extra ? await acct(b.extraAccountId) : null;
      if (extraAccountId === undefined) return bad("Account not found");
      const r = await rollOver(bid, inv, { date: iso(b.date) || todayIso(), months: Number(b.months) || 12, endDate: iso(b.endDate), sharePct, withProfit: !!b.withProfit, extra, extraAccountId, note: txt(b.note) }, ctx.user.id);
      await audit("create", "investment", r.id, `Investment #${inv.number} (${inv.investor}) rolled over into #${r.number}: ${tk(r.amount)} at ${sharePct}% ${r.start} → ${r.end}${b.withProfit ? " (with profit)" : ""}`);
      return NextResponse.json({ ok: true, ...r });
    }
    case "delete_move": {
      const m = await get<{ id: string; kind: string; investment_id: string; amount: number }>(
        "SELECT id, kind, investment_id, amount FROM investment_moves WHERE id=? AND business_id=?", [String(b.id || ""), bid]);
      if (!m) return bad("Not found", 404);
      if (!["profit_paid", "profit_reinvested", "principal_return"].includes(m.kind)) return bad("This entry is part of the investment itself; delete the investment instead.", 409);
      await run("DELETE FROM investment_moves WHERE id=?", [m.id]);
      if (m.kind === "principal_return") await run("UPDATE investments SET status='active', closed_at=NULL WHERE id=? AND business_id=?", [m.investment_id, bid]);
      await audit("delete", "investment", m.investment_id, `Deleted ${m.kind.replace("_", " ")} entry ${tk(m.amount)}`);
      return NextResponse.json({ ok: true });
    }
  }
  return bad("Unknown op");
}

/** Preview profit share for a period (used by the "Share profit" screen). */
export async function GET(req: Request) {
  const ctx = await requireCtx();
  if (!ctx) return bad("Unauthorized", 401);
  if (!["Owner", "Admin", "Partner"].includes(ctx.role)) return bad("Forbidden", 403);
  const bid = ctx.business.id;
  const u = new URL(req.url);
  const from = iso(u.searchParams.get("from")), to = iso(u.searchParams.get("to"));
  if (!from || !to || from > to) return bad("Choose the profit period");
  const { list, moves } = await loadInvestments(bid);
  const memo = new Map<string, number>();
  const rows = [];
  for (const inv of list.filter((i) => i.status === "active" && i.start_date <= to && i.end_date >= from)) {
    const s = await shareFor(bid, inv, from, to, memo);
    // profit already recorded for an overlapping period
    const already = moves.filter((m) => m.investment_id === inv.id && (m.kind === "profit_paid" || m.kind === "profit_reinvested") && m.period_from && m.period_to && m.period_from <= s.to && m.period_to >= s.from)
      .reduce((a, m) => a + m.amount, 0);
    rows.push({ id: inv.id, number: inv.number, investor: inv.investor, investorId: inv.investor_id, principal: inv.principal, sharePct: inv.share_pct, ...s, already: Math.round(already * 100) / 100 });
  }
  const accounts = await all<{ id: string; name: string }>("SELECT id, name FROM accounts WHERE business_id=? ORDER BY created_at", [bid]);
  return NextResponse.json({ ok: true, from, to, rows, accounts, total: Math.round(rows.reduce((a, r) => a + r.share, 0) * 100) / 100 });
}
