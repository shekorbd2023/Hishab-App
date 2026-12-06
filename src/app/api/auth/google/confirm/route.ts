// Browser side of the app sign-in: the person confirms the code their app is showing.
import { get, run } from "@/lib/db";
import { HANDOFF_MINUTES } from "@/lib/google";
import { page } from "@/lib/googlePage";

export const dynamic = "force-dynamic";
export async function POST(req: Request) {
  const form = await req.formData().catch(() => null);
  const handle = String(form?.get("handle") || "");
  const h = handle ? await get<{ status: string; created_at: string }>("SELECT status, created_at FROM auth_handoffs WHERE handle = ?", [handle]) : undefined;
  if (!h || h.status !== "signed" || Date.parse(h.created_at) < Date.now() - HANDOFF_MINUTES * 60_000) {
    return page("সময় শেষ", "এই লগইনের সময় শেষ হয়ে গেছে। অ্যাপে ফিরে আবার “Google দিয়ে লগইন” চাপুন।", 410);
  }
  await run("UPDATE auth_handoffs SET status = 'confirmed' WHERE handle = ? AND status = 'signed'", [handle]);
  return page("লগইন সম্পন্ন ✓", "এখন Hishab অ্যাপে ফিরে যান — কয়েক সেকেন্ডে নিজে থেকেই খুলে যাবে। এই ট্যাবটা বন্ধ করতে পারেন।");
}
