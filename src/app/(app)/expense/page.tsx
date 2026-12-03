import { Suspense } from "react";
import { requireCtx } from "@/lib/auth";
import { redirect } from "next/navigation";
import { cashbookData } from "@/lib/cashbook";
import CashbookClient from "@/components/CashbookClient";

export const dynamic = "force-dynamic";

export default async function Page() {
  const ctx = await requireCtx();
  if (!ctx) redirect("/login");
  const d = await cashbookData(ctx.business.id, "expense");
  return <Suspense><CashbookClient kind="expense" {...d} /></Suspense>;
}
