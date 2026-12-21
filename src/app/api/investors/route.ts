// Investors (Owner/Admin write; Partner read-only via pages).
import { NextResponse } from "next/server";
import { requireCtx, belongs } from "@/lib/auth";
import { get, run, all, tx } from "@/lib/db";
import { uid, nowIso, todayIso } from "@/lib/util";
import { logAudit } from "@/lib/audit";
import { tk } from "@/lib/format";
import { createInvestment, recordProfit, closeInvestment, rollOver, addCapital, withdraw, loadInvestments, loadContext, shareOf, addMonths } from "@/lib/investors";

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
  // undefined = not found; null = no scheme (fixed %)
  const schemeOf = async (id: unknown) => (id ? (await get<{ id: string; name: string; pool_pct: number; start_date: string; end_date: string }>(
    "SELECT id, name, pool_pct, start_date, end_date FROM investment_schemes WHERE id=? AND business_id=?", [String(id), bid])) ?? undefined : null);

  switch (b.op) {
    case "save_scheme": {
      const name = txt(b.name, 120), poolPct = Number(b.poolPct), start = iso(b.startDate), end = iso(b.endDate);
      if (!name) return bad("Give the scheme a name");
      if (!(poolPct > 0 && poolPct <= 100)) return bad("Investors' share must be between 0 and 100%");
      if (!start || !end || end <= start) return bad("Scheme end must be after its start");
      const f = [name, poolPct, start, end, Math.max(0, Math.min(24, Math.round(Number(b.noticeMonths) || 0))), txt(b.note, 1000)];
      if (b.id) {
        const r = await run("UPDATE investment_schemes SET name=?, pool_pct=?, start_date=?, end_date=?, notice_months=?, note=? WHERE id=? AND business_id=?", [...f, String(b.id), bid]);
        if (!r.changes) return bad("Not found", 404);
        await audit("update", "investment_scheme", String(b.id), `Scheme ${name}: investors get ${poolPct}% of net profit, ${start} → ${end}`);
        return NextResponse.json({ ok: true, id: b.id });
      }
      const id = uid();
      await run("INSERT INTO investment_schemes (id, business_id, name, pool_pct, start_date, end_date, notice_months, note, created_at) VALUES (?,?,?,?,?,?,?,?,?)", [id, bid, ...f, nowIso()]);
      await audit("create", "investment_scheme", id, `New scheme ${name}: investors get ${poolPct}% of net profit, ${start} → ${end}`);
      return NextResponse.json({ ok: true, id });
    }
    case "delete_scheme": {
      const n = await get<{ n: number }>("SELECT COUNT(*) n FROM investments WHERE scheme_id=? AND business_id=?", [String(b.id || ""), bid]);
      if (n && n.n > 0) return bad("This scheme has investments. Move or delete them first.", 409);
      await run("DELETE FROM investment_schemes WHERE id=? AND business_id=?", [String(b.id || ""), bid]);
      await audit("delete", "investment_scheme", String(b.id), "Deleted scheme");
      return NextResponse.json({ ok: true });
    }
    case "add_capital": {
      const inv = await invOf(b.id);
      if (!inv || inv.status !== "active") return bad("Not found or already closed", 404);
      const amount = pos(b.amount), date = iso(b.date) || todayIso();
      if (!amount) return bad("Enter the amount");
      if (date < inv.start_date || date > inv.end_date) return bad("The date must be inside this investment's term");
      const accountId = await acct(b.accountId);
      if (accountId === undefined) return bad("Account not found");
      await addCapital(bid, inv, { amount, date, accountId, note: txt(b.note) }, ctx.user.id);
      await audit("update", "investment", inv.id, `Investment #${inv.number} (${inv.investor}): ${tk(amount)} more added on ${date}`);
      return NextResponse.json({ ok: true });
    }
    case "withdraw": {
      const inv = await invOf(b.id);
      if (!inv || inv.status !== "active") return bad("Not found or already closed", 404);
      const amount = pos(b.amount), date = iso(b.date) || todayIso();
      if (!amount) return bad("টাকার পরিমাণ লিখুন");
      if (amount >= inv.principal - 0.005) return bad(`পুরো ${tk(inv.principal)} তুলতে চাইলে "সব টাকা ফেরত দিন" ব্যবহার করুন। এখানে এর চেয়ে কম তোলা যায়।`);
      if (date < inv.start_date || date > inv.end_date) return bad(`তারিখ এই মেয়াদের ভেতরে হতে হবে (${inv.start_date} → ${inv.end_date})`);
      const later = await get<{ n: number }>("SELECT COUNT(*) n FROM investment_moves WHERE investment_id=? AND kind='withdrawal' AND date>?", [inv.id, date]);
      if (later && later.n) return bad("এর পরের তারিখে আরেকবার টাকা তোলা আছে। তারিখ ঠিক করুন।");
      const accountId = await acct(b.accountId);
      if (accountId === undefined) return bad("Account not found");
      if (!accountId) return bad("কোন account থেকে টাকা দিলেন, বেছে নিন");
      let newPct: number | null = null;
      if (!inv.scheme_id) {
        newPct = b.newPct === undefined || b.newPct === null || b.newPct === "" ? Math.round((inv.share_pct * (inv.principal - amount) / inv.principal) * 1e4) / 1e4 : Number(b.newPct);
        if (!(newPct >= 0 && newPct <= 100)) return bad("লাভের ভাগ ০ থেকে ১০০%-এর মধ্যে দিন");
      }
      await withdraw(bid, inv, { amount, date, accountId, newPct, note: txt(b.note) }, ctx.user.id);
      await audit("update", "investment", inv.id, `Investment #${inv.number} (${inv.investor}): ${tk(amount)} taken out on ${date}${newPct !== null ? `, share ${inv.share_pct}% → ${newPct}%` : ""}`);
      return NextResponse.json({ ok: true, newPct });
    }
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
      const sc = await schemeOf(b.schemeId);
      if (sc === undefined) return bad("Scheme not found");
      const amount = pos(b.amount), sharePct = sc ? sc.pool_pct : Number(b.sharePct);
      const startDate = iso(b.startDate) || (sc ? sc.start_date : todayIso());
      const endDate = iso(b.endDate) || (sc ? sc.end_date : Number(b.months) > 0 ? addMonths(startDate, Number(b.months)) : null);
      if (!amount) return bad("Enter the amount");
      if (!(sharePct > 0 && sharePct <= 100)) return bad("Profit share must be between 0 and 100%");
      if (sc && (startDate < sc.start_date || startDate > sc.end_date)) return bad(`The start date must be inside the scheme (${sc.start_date} → ${sc.end_date})`);
      if (!endDate || endDate <= startDate) return bad("Tenure end must be after the start date");
      const accountId = await acct(b.accountId);
      if (accountId === undefined) return bad("Account not found");
      const r = await createInvestment(bid, { investorId: String(b.investorId), amount, startDate, endDate, sharePct, schemeId: sc ? sc.id : null, accountId, note: txt(b.note) }, ctx.user.id);
      await audit("create", "investment", r.id, `Investment #${r.number}: ${v.name} ${tk(amount)} ${sc ? `in scheme ${sc.name}` : `at ${sharePct}% of net profit`}, ${startDate} → ${endDate}`);
      return NextResponse.json({ ok: true, ...r });
    }
    case "update_investment": {
      const inv = await invOf(b.id);
      if (!inv) return bad("Not found", 404);
      const sc = await schemeOf(b.schemeId);
      if (sc === undefined) return bad("Scheme not found");
      const sharePct = sc ? sc.pool_pct : Number(b.sharePct), endDate = iso(b.endDate);
      // start date can be fixed for a term that did not come from a roll-over (its first money entry moves with it)
      const startDate = !inv.rolled_from_id && iso(b.startDate) ? iso(b.startDate)! : inv.start_date;
      if (!(sharePct > 0 && sharePct <= 100)) return bad("Profit share must be between 0 and 100%");
      if (!endDate || endDate <= startDate) return bad("Tenure end must be after the start date");
      const mv = await all<{ id: string; kind: string; date: string }>("SELECT id, kind, date FROM investment_moves WHERE investment_id=? AND business_id=? ORDER BY date, created_at", [inv.id, bid]);
      // every check first …
      const first = startDate !== inv.start_date ? mv.find((x) => x.kind === "capital_in" && x.date === inv.start_date) : undefined;
      if (startDate !== inv.start_date) {
        const others = mv.filter((x) => x !== first);
        if (others.some((x) => x.date < startDate)) return bad("এই শুরুর তারিখের আগের কিছু লেনদেন আছে। আগে সেগুলো ঠিক করুন।");
        if (sc && (startDate < sc.start_date || startDate > sc.end_date)) return bad(`শুরুর তারিখ scheme-এর ভেতরে হতে হবে (${sc.start_date} → ${sc.end_date})`);
      }
      if (mv.some((x) => x !== first && x.date > endDate && x.kind !== "rollover_out" && x.kind !== "principal_return" && x.kind !== "withdrawal" && x.kind !== "profit_paid" && x.kind !== "profit_reinvested")) return bad("মেয়াদ শেষের তারিখের পরে টাকা যোগ হয়েছে। শেষের তারিখ আরও পরে দিন।");
      // … then all writes together
      await tx(async () => {
        if (startDate !== inv.start_date) {
          await run("UPDATE investments SET start_date=? WHERE id=? AND business_id=?", [startDate, inv.id, bid]);
          if (first) await run("UPDATE investment_moves SET date=? WHERE id=? AND business_id=?", [startDate, first.id, bid]);
        }
        await run("UPDATE investments SET share_pct=?, end_date=?, scheme_id=?, note=? WHERE id=? AND business_id=?", [sharePct, endDate, sc ? sc.id : null, txt(b.note), inv.id, bid]);
      });
      await audit("update", "investment", inv.id, `Investment #${inv.number}: ${sc ? `scheme ${sc.name}` : `${sharePct}%`} until ${endDate}`);
      return NextResponse.json({ ok: true });
    }
    case "delete_investment": {
      const inv = await invOf(b.id);
      if (!inv) return bad("Not found", 404);
      const later = await get<{ n: number }>("SELECT COUNT(*) n FROM investments WHERE rolled_from_id=? AND business_id=?", [inv.id, bid]);
      if (later && later.n) return bad("This term was rolled into a newer one. Delete the newer term first.", 409);
      const moves = await get<{ n: number }>("SELECT COUNT(*) n FROM investment_moves WHERE investment_id=? AND kind NOT IN ('capital_in','rollover_in')", [inv.id]);
      if (moves && moves.n) return bad("Profit or principal has been recorded for this investment. Delete those entries first.", 409);
      await tx(async () => {
        // its own entries first — don't rely on ON DELETE CASCADE (PRAGMA foreign_keys isn't kept over Turso HTTP)
        await run("DELETE FROM investment_moves WHERE investment_id=? AND business_id=?", [inv.id, bid]);
        await run("DELETE FROM investments WHERE id=? AND business_id=?", [inv.id, bid]);
        if (inv.rolled_from_id) {
          // undo the rollover on the previous term
          await run("DELETE FROM investment_moves WHERE investment_id=? AND business_id=? AND kind='rollover_out'", [inv.rolled_from_id, bid]);
          await run("DELETE FROM investment_moves WHERE investment_id=? AND business_id=? AND kind='profit_reinvested' AND note='Due profit rolled into the new term'", [inv.rolled_from_id, bid]);
          await run("UPDATE investments SET status='active', closed_at=NULL WHERE id=? AND business_id=?", [inv.rolled_from_id, bid]);
        }
      });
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
      const { ctx: c } = await loadContext(bid);
      let n = 0;
      for (const it of items) {
        const inv = await invOf(it.investmentId);
        if (!inv || inv.status !== "active") continue;
        const amount = pos(it.amount);
        if (!amount) continue;
        const mode = it.mode === "reinvest" ? "reinvest" : "pay";
        if (mode === "pay" && !accountId) return bad("Choose the account the profit is paid from");
        const s = await shareOf(bid, inv, from, to, c);
        // the same days' profit already recorded? refuse unless this line says it is meant
        const already = await get<{ n: number; s: number }>(
          `SELECT COUNT(*) n, COALESCE(SUM(amount),0) s FROM investment_moves WHERE investment_id=? AND business_id=?
             AND kind IN ('profit_paid','profit_reinvested') AND period_from IS NOT NULL AND period_to IS NOT NULL AND period_from<=? AND period_to>=?`,
          [inv.id, bid, s.to, s.from]);
        if (already && already.n > 0 && it.allowOverlap !== true)
          return bad(`${inv.investor} (#${inv.number})-কে ${s.from} → ${s.to} সময়ের লাভ আগেই ${tk(already.s)} দেওয়া/যোগ করা হয়েছে। আবার দিতে চাইলে সেই লাইনে টিক দিয়ে নিশ্চিত করুন।`, 409);
        await recordProfit(bid, { investmentId: inv.id, amount, date, mode, accountId, from: s.from, to: s.to, netProfit: s.netProfit, sharePct: s.pct }, ctx.user.id);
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
      const sc = await schemeOf(b.schemeId);
      if (sc === undefined) return bad("Scheme not found");
      const sharePct = sc ? sc.pool_pct : Number(b.sharePct) || inv.share_pct;
      if (!(sharePct > 0 && sharePct <= 100)) return bad("Profit share must be between 0 and 100%");
      const startDate = iso(b.startDate) || (sc ? sc.start_date : null);
      if (startDate && startDate <= inv.start_date) return bad("The new term must start after the old one started");
      const extra = pos(b.extra);
      const extraAccountId = extra ? await acct(b.extraAccountId) : null;
      if (extraAccountId === undefined) return bad("Account not found");
      const r = await rollOver(bid, inv, {
        date: iso(b.date) || todayIso(), months: Number(b.months) || 12, endDate: iso(b.endDate) || (sc ? sc.end_date : null), startDate,
        sharePct, schemeId: sc ? sc.id : null, withProfit: !!b.withProfit, extra, extraDate: iso(b.extraDate), extraAccountId, note: txt(b.note),
      }, ctx.user.id);
      await audit("create", "investment", r.id, `Investment #${inv.number} (${inv.investor}) rolled over into #${r.number}: ${tk(r.carried)} carried + ${tk(extra)} new cash = ${tk(r.amount)}, ${sc ? `scheme ${sc.name}` : `${sharePct}%`} ${r.start} → ${r.end}`);
      return NextResponse.json({ ok: true, ...r });
    }
    case "update_move": {
      // Fix a money-in entry (wrong amount, date or account). Only cash put in can be edited here;
      // profit / pay-back entries are deleted and recorded again, roll-overs follow the earlier term.
      const m = await get<{ id: string; kind: string; investment_id: string; amount: number; date: string }>(
        "SELECT id, kind, investment_id, amount, date FROM investment_moves WHERE id=? AND business_id=?", [String(b.id || ""), bid]);
      if (!m) return bad("Not found", 404);
      if (m.kind !== "capital_in") return bad("Only money received can be edited. Delete this entry and record it again.", 409);
      const inv = await invOf(m.investment_id);
      if (!inv) return bad("Not found", 404);
      if (inv.status !== "active") return bad("এই মেয়াদ শেষ হয়ে গেছে (টাকা ফেরত বা নতুন মেয়াদে গেছে), তাই এর টাকার পরিমাণ আর বদলানো যাবে না।", 409);
      const amount = pos(b.amount), date = iso(b.date) || m.date;
      if (!amount) return bad("Enter the amount");
      if (date < inv.start_date || date > inv.end_date) return bad(`The date must be inside this investment's term (${inv.start_date} → ${inv.end_date})`);
      const accountId = await acct(b.accountId);
      if (accountId === undefined) return bad("Account not found");
      const delta = Math.round((amount - m.amount) * 100) / 100;
      await tx(async () => {
        await run("UPDATE investment_moves SET amount=?, date=?, account_id=?, note=COALESCE(?, note) WHERE id=? AND business_id=?", [amount, date, accountId, txt(b.note), m.id, bid]);
        if (delta) await run("UPDATE investments SET amount = amount + ? WHERE id=? AND business_id=?", [delta, inv.id, bid]);
      });
      await audit("update", "investment", inv.id, `Investment #${inv.number} (${inv.investor}): money received ${tk(m.amount)} on ${m.date} → ${tk(amount)} on ${date}`);
      return NextResponse.json({ ok: true });
    }
    case "delete_move": {
      const m = await get<{ id: string; kind: string; investment_id: string; amount: number }>(
        "SELECT id, kind, investment_id, amount FROM investment_moves WHERE id=? AND business_id=?", [String(b.id || ""), bid]);
      if (!m) return bad("Not found", 404);
      if (!["profit_paid", "profit_reinvested", "principal_return", "withdrawal"].includes(m.kind)) return bad("This entry is part of the investment itself; delete the investment instead.", 409);
      if (m.kind === "withdrawal") {
        const w = await get<{ date: string; share_pct: number | null }>("SELECT date, share_pct FROM investment_moves WHERE id=?", [m.id]);
        const later = await get<{ n: number }>("SELECT COUNT(*) n FROM investment_moves WHERE investment_id=? AND kind='withdrawal' AND id<>? AND (date>? OR (date=? AND created_at>(SELECT created_at FROM investment_moves WHERE id=?)))", [m.investment_id, m.id, w?.date, w?.date, m.id]);
        if (later && later.n) return bad("এর পরে আরেকবার টাকা তোলা আছে। আগে সেটা মুছুন।", 409);
        await tx(async () => {
          await run("DELETE FROM investment_moves WHERE id=?", [m.id]);
          if (w && w.share_pct !== null) await run("UPDATE investments SET share_pct=? WHERE id=? AND business_id=?", [w.share_pct, m.investment_id, bid]);
        });
        await audit("delete", "investment", m.investment_id, `Deleted withdrawal ${tk(m.amount)}`);
        return NextResponse.json({ ok: true });
      }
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
  const [{ list, moves }, { ctx: c }] = await Promise.all([loadInvestments(bid), loadContext(bid)]);
  const rows = [];
  for (const inv of list.filter((i) => i.status === "active" && i.start_date <= to && i.end_date >= from)) {
    const s = await shareOf(bid, inv, from, to, c);
    // profit already recorded for an overlapping period
    const already = moves.filter((m) => m.investment_id === inv.id && (m.kind === "profit_paid" || m.kind === "profit_reinvested") && m.period_from && m.period_to && m.period_from <= s.to && m.period_to >= s.from)
      .reduce((a, m) => a + m.amount, 0);
    rows.push({ id: inv.id, number: inv.number, investor: inv.investor, investorId: inv.investor_id, principal: inv.principal, sharePct: s.pct, scheme: inv.scheme, poolPct: inv.poolPct, ...s, already: Math.round(already * 100) / 100 });
  }
  const accounts = await all<{ id: string; name: string }>("SELECT id, name FROM accounts WHERE business_id=? ORDER BY created_at", [bid]);
  return NextResponse.json({ ok: true, from, to, rows, accounts, total: Math.round(rows.reduce((a, r) => a + r.share, 0) * 100) / 100 });
}
