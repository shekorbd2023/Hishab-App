// TEMPORARY (preview branch only, never merged): read-only export for the owner's profit summary.
// Needs a secret key whose sha256 is below; without it the route answers 404. Reads only.
import { NextResponse } from "next/server";
import { createHash } from "node:crypto";
import { all } from "@/lib/db";
import { buildReport } from "@/lib/reports";
import { loadInvestments, loadContext, shareOf } from "@/lib/investors";

export const dynamic = "force-dynamic";
const HASH = "909861d847447fd89d2eec8be77f560d4a66927a2cb2bedfd87483d42e70d9ee";
const TABLES = ["parties", "items", "accounts", "documents", "doc_items", "payments", "expenses", "incomes", "transfers",
  "account_adjustments", "stock_adjustments", "investors", "investment_schemes", "investments", "investment_moves", "categories"];

export async function GET(req: Request) {
  const u = new URL(req.url);
  const key = u.searchParams.get("key") || "";
  if (createHash("sha256").update(key).digest("hex") !== HASH) return new NextResponse("Not found", { status: 404 });
  const bid = u.searchParams.get("bid");
  if (!bid) return NextResponse.json({ businesses: await all("SELECT b.id, b.name, (SELECT COUNT(*) FROM documents d WHERE d.business_id=b.id) docs FROM businesses b") });
  const data: Record<string, unknown[]> = {};
  for (const t of TABLES) {
    data[t] = t === "doc_items"
      ? await all("SELECT di.* FROM doc_items di JOIN documents d ON d.id = di.document_id WHERE d.business_id = ?", [bid])
      : await all(`SELECT * FROM ${t} WHERE business_id = ?`, [bid]);
  }
  const periods = (u.searchParams.get("periods") || "").split(",").filter((p) => /^\d{4}-\d{2}-\d{2}\.\.\d{4}-\d{2}-\d{2}$/.test(p));
  const reports: Record<string, unknown> = {};
  for (const p of periods) {
    const [from, to] = p.split("..");
    reports[p] = {
      pnl: await buildReport(bid, "profit-and-loss", { range: "custom", from, to }),
      itemProfit: await buildReport(bid, "item-profit", { range: "custom", from, to }),
    };
  }
  const stock = await buildReport(bid, "stock-quantity", { range: "custom", from: "2000-01-01", to: u.searchParams.get("asof") || "2026-11-30" }).catch((e) => ({ error: String(e) }));
  const inv = await loadInvestments(bid);
  const { ctx } = await loadContext(bid);
  const shares: unknown[] = [];
  for (const p of periods) {
    const [from, to] = p.split("..");
    for (const i of inv.list) { const s = await shareOf(bid, i, from, to, ctx); if (s.share || s.netProfit) shares.push({ period: p, investment: i.number, investor: i.investor, ...s }); }
  }
  return NextResponse.json({ exported_at: new Date().toISOString(), data, reports, stock, investments: inv, shares });
}
