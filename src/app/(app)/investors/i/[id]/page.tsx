import { redirect } from "next/navigation";
import { requireCtx } from "@/lib/auth";
import { get } from "@/lib/db";

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const ctx = await requireCtx();
  if (!ctx) redirect("/login");
  const r = await get<{ investor_id: string }>("SELECT investor_id FROM investments WHERE id=? AND business_id=?", [id, ctx.business.id]);
  redirect(r ? `/investors/${r.investor_id}` : "/investors");
}
