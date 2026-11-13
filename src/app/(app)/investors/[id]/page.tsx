import { redirect, notFound } from "next/navigation";
import { requireCtx } from "@/lib/auth";
import { all, get, par } from "@/lib/db";
import { loadInvestments } from "@/lib/investors";
import { todayIso } from "@/lib/util";
import InvestorDetail from "./InvestorDetail";

export const dynamic = "force-dynamic";

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const ctx = await requireCtx();
  if (!ctx) redirect("/login");
  if (!["Owner", "Admin", "Partner"].includes(ctx.role)) redirect("/dashboard");
  const bid = ctx.business.id;
  const [investor, data, accounts, investors, biz] = await par(
    () => get<{ id: string; name: string; phone: string | null; email: string | null; address: string | null; notes: string | null; created_at: string }>(
      "SELECT id, name, phone, email, address, notes, created_at FROM investors WHERE id=? AND business_id=?", [id, bid]),
    () => loadInvestments(bid, id),
    () => all<{ id: string; name: string }>("SELECT id, name FROM accounts WHERE business_id=? ORDER BY created_at", [bid]),
    () => all<{ id: string; name: string }>("SELECT id, name FROM investors WHERE business_id=? ORDER BY name COLLATE NOCASE", [bid]),
    () => get<{ name: string; phone: string | null; address: string | null }>("SELECT name, phone, address FROM businesses WHERE id=?", [bid]),
  );
  if (!investor) notFound();
  return <InvestorDetail canEdit={ctx.role === "Owner" || ctx.role === "Admin"} investor={investor} list={data.list} moves={data.moves}
    accounts={accounts} investors={investors} schemes={data.schemes} business={biz || { name: ctx.business.name, phone: null, address: null }} today={todayIso()} />;
}
