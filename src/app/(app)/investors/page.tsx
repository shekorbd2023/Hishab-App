import { redirect } from "next/navigation";
import { requireCtx } from "@/lib/auth";
import { all, par } from "@/lib/db";
import { loadInvestments } from "@/lib/investors";
import { todayIso } from "@/lib/util";
import InvestorsClient from "./InvestorsClient";

export const dynamic = "force-dynamic";

export default async function Page() {
  const ctx = await requireCtx();
  if (!ctx) redirect("/login");
  if (!["Owner", "Admin", "Partner"].includes(ctx.role)) redirect("/dashboard");
  const bid = ctx.business.id;
  const [{ list, moves, schemes }, investors, accounts] = await par(
    () => loadInvestments(bid),
    () => all<{ id: string; name: string; phone: string | null; email: string | null; address: string | null; notes: string | null }>(
      "SELECT id, name, phone, email, address, notes FROM investors WHERE business_id=? ORDER BY name COLLATE NOCASE", [bid]),
    () => all<{ id: string; name: string }>("SELECT id, name FROM accounts WHERE business_id=? ORDER BY created_at", [bid]),
  );
  const year = todayIso().slice(0, 4);
  const paidThisYear = moves.filter((m) => (m.kind === "profit_paid" || m.kind === "profit_reinvested") && m.date.startsWith(year)).reduce((a, m) => a + m.amount, 0);
  return <InvestorsClient schemes={schemes} canEdit={ctx.role === "Owner" || ctx.role === "Admin"} list={list} investors={investors} accounts={accounts} paidThisYear={paidThisYear} today={todayIso()} />;
}
