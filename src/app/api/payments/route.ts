import { withOfflineKey } from "@/lib/offlineKey";
import { NextResponse, after } from "next/server";
import { notifyPayment } from "@/lib/notify";
import { requireCtx, allowed, belongs } from "@/lib/auth";
import { get, run } from "@/lib/db";
import { recordPayment, refreshDocStatus, round2 } from "@/lib/actions";
import { logAudit } from "@/lib/audit";
import { money } from "@/lib/util";

async function handlePost(req: Request) {
  const ctx = await requireCtx();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const body = await req.json();
  const bid = ctx.business.id;
  let kind: "in" | "out" = body.kind === "out" ? "out" : "in";
  // For edits/deletes the stored kind decides which module's permission applies.
  if (body.op === "update" || body.op === "delete") {
    const cur = (await get<{ kind: string }>("SELECT kind FROM payments WHERE id=? AND business_id=?", [body.id, bid]));
    if (!cur) return NextResponse.json({ error: "Not found" }, { status: 404 });
    kind = cur.kind === "out" ? "out" : "in";
  }
  const mod = kind === "in" ? "sales" : "purchase";
  const action = body.op === "update" ? "edit" : body.op === "delete" ? "delete" : "create";
  if (!(await allowed(ctx, mod, action))) return NextResponse.json({ error: "You don't have permission for this." }, { status: 403 });
  if ((body.op === "create" || body.op === "update") &&
      (!(await belongs("parties", body.party_id, bid)) || !(await belongs("accounts", body.account_id, bid)) || !(await belongs("documents", body.document_id, bid))))
    return NextResponse.json({ error: "Party, account or invoice not found." }, { status: 404 });

  if (body.op === "create") {
    const amount = round2(Number(body.amount) || 0);
    if (amount <= 0) return NextResponse.json({ error: "Enter an amount." }, { status: 400 });
    const res = (await recordPayment({
          businessId: bid, kind, partyId: body.party_id || null, accountId: body.account_id || null,
          documentId: body.document_id || null, amount, date: body.date, mode: body.mode ?? undefined,
          note: body.note ?? undefined, number: Number(body.number) > 0 ? Number(body.number) : null,
          images: Array.isArray(body.images) ? body.images : undefined, createdBy: ctx.user.name,
        }));
    (await logAudit({ businessId: bid, userId: ctx.user.id, userName: ctx.user.name, action: "create", entity: "payment", entityId: res.id, summary: `${kind === "out" ? "Payment Out" : "Payment In"} #${res.number} ${money(amount)}`, after: body }));
    if (kind === "in") after(() => notifyPayment(bid, res.id));
    return NextResponse.json({ ok: true, ...res });
  }

  if (body.op === "update") {
    const before = (await get<{ document_id: string | null }>("SELECT * FROM payments WHERE id=? AND business_id=?", [body.id, bid]));
    if (!before) return NextResponse.json({ error: "Not found" }, { status: 404 });
    const newAmount = round2(Number(body.amount) || 0);
    if (newAmount <= 0) return NextResponse.json({ error: "Enter an amount." }, { status: 400 });
    const acc = body.account_id ? (await get<{ name: string }>("SELECT name FROM accounts WHERE id=? AND business_id=?", [body.account_id, bid])) : null;
    (await run("UPDATE payments SET party_id=?, account_id=?, amount=?, date=?, mode=?, note=?, number=COALESCE(?, number) WHERE id=? AND business_id=?",
            [body.party_id || null, body.account_id || null, newAmount, body.date || (before as { date?: string }).date, acc?.name ?? body.mode ?? null, body.note ?? null,
             Number(body.number) > 0 ? Number(body.number) : null, body.id, bid]));
    if (before.document_id) {
      const d = (await get<{ total: number; kind: string }>("SELECT total, kind FROM documents WHERE id=?", [before.document_id]));
      if (d) (await refreshDocStatus(before.document_id, d.total, d.kind));
    }
    (await logAudit({ businessId: bid, userId: ctx.user.id, userName: ctx.user.name, action: "update", entity: "payment", entityId: body.id, summary: "Edited payment", before, after: body }));
    return NextResponse.json({ ok: true });
  }

  if (body.op === "delete") {
    const before = (await get<{ document_id: string | null }>("SELECT * FROM payments WHERE id=? AND business_id=?", [body.id, bid]));
    if (!before) return NextResponse.json({ error: "Not found" }, { status: 404 });
    (await run("DELETE FROM payments WHERE id=? AND business_id=?", [body.id, bid]));
    if (before.document_id) {
      const d = (await get<{ total: number; kind: string }>("SELECT total, kind FROM documents WHERE id=?", [before.document_id]));
      if (d) (await refreshDocStatus(before.document_id, d.total, d.kind));
    }
    (await logAudit({ businessId: bid, userId: ctx.user.id, userName: ctx.user.name, action: "delete", entity: "payment", entityId: body.id, summary: "Deleted payment", before }));
    return NextResponse.json({ ok: true });
  }
  return NextResponse.json({ error: "Unknown op" }, { status: 400 });
}


export const POST = withOfflineKey(handlePost);
