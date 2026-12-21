// Vercel Cron (vercel.json) — once a day: email each owner who turned on the daily summary.
import { NextResponse } from "next/server";
import { sendDailySummaries } from "@/lib/notify";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  // Vercel Cron sends "Authorization: Bearer $CRON_SECRET" when CRON_SECRET is set on the project.
  // No secret → refuse (a User-Agent can be faked by anyone).
  const secret = process.env.CRON_SECRET;
  if (!secret) return NextResponse.json({ error: "CRON_SECRET is not set" }, { status: 503 });
  if (req.headers.get("authorization") !== `Bearer ${secret}`) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const sent = await sendDailySummaries();
  return NextResponse.json({ ok: true, sent });
}
