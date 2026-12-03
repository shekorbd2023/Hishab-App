import { withOfflineKey } from "@/lib/offlineKey";
import { NextResponse, after } from "next/server";
import { notifyInvoice } from "@/lib/notify";
import { requireCtx, can, getMember, belongs } from "@/lib/auth";
import { all, get, par, run, tx } from "@/lib/db";
import { createDocument, updateDocument, cloneDocument, type LineInput, type Charge, type DocKind } from "@/lib/actions";
import { logAudit } from "@/lib/audit";

const KIND_MODULE: Record<string, string> = {
  sales_invoice: "sales", quotation: "sales", sales_return: "sales",
  purchase_bill: "purchase", purchase_return: "purchase",
};
const KINDS = ["sales_invoice", "purchase_bill", "quotation", "sales_return", "purchase_return"];

function parseLines(raw: unknown): LineInput[] {
  return ((raw as LineInput[]) || [])
    .filter((l) => l && l.name && Number(l.qty) > 0)
    .map((l) => ({
      itemId: l.itemId || null, name: String(l.name), qty: Number(l.qty) || 0, rate: Number(l.rate) || 0,
      discountType: l.discountType === "percent" ? "percent" : "flat", discountValue: Number(l.discountValue) || 0,
      taxRate: Number(l.taxRate) || 0, unit: l.unit ?? null,
    }));
}
function parseCharges(raw: unknown): Charge[] {
  return ((raw as Charge[]) || [])
    .map((c) => ({ title: String(c?.title || "").trim(), amount: Number(c?.amount) || 0 }))
    .filter((c) => c.title && c.amount);
}

async function handlePost(req: Request) {
  const ctx = await requireCtx();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const bid = ctx.business.id;
  const body = await req.json();
  const op = body.op as string;
  const isWrite = op === "create" || op === "update";
  const manualNo = Number(body.number) > 0 ? Math.floor(Number(body.number)) : null;
  // Independent checks in one go (each was a separate round trip to the database).
  const [m, cur, partyOk, accOk] = await par(
    () => getMember(bid, ctx.user.id),
    () => (op === "update" ? get<{ kind: string }>("SELECT kind FROM documents WHERE id=? AND business_id=?", [body.id, bid]) : Promise.resolve(undefined)),
    () => (isWrite ? belongs("parties", body.party_id, bid) : Promise.resolve(true)),
    () => (isWrite ? belongs("accounts", body.account_id, bid) : Promise.resolve(true)),
  );
  const allow = (kind: string, action: string) => can(ctx.role, m?.permissions ?? null, KIND_MODULE[kind] || "sales", action);

  if (op === "create" || op === "update") {
    let kind = body.kind as string;
    if (op === "update") {
      if (!cur) return NextResponse.json({ error: "Not found" }, { status: 404 });
      kind = cur.kind;
    }
    if (!KINDS.includes(kind)) return NextResponse.json({ error: "Bad kind" }, { status: 400 });
    if (!allow(kind, op === "create" ? "create" : "edit")) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    if (!partyOk || !accOk)
      return NextResponse.json({ error: "Party or account not found." }, { status: 404 });
    if (!body.date || !/^\d{4}-\d{2}-\d{2}$/.test(String(body.date))) return NextResponse.json({ error: "Pick a valid date." }, { status: 400 });
    const lines = parseLines(body.lines);
    if (lines.length === 0) return NextResponse.json({ error: "Add at least one item." }, { status: 400 });
    const manual = manualNo;
    const [clash, itemOk] = await par(
      () => (manual ? get<{ id: string }>("SELECT id FROM documents WHERE business_id=? AND kind=? AND number=?", [bid, kind, manual]) : Promise.resolve(undefined)),
      async () => {
        // one query for every item on the bill (was one query per line)
        const ids = [...new Set(lines.map((l) => l.itemId).filter((x): x is string => !!x))];
        if (!ids.length) return true;
        const found = await all<{ id: string }>(`SELECT id FROM items WHERE business_id=? AND id IN (${ids.map(() => "?").join(",")})`, [bid, ...ids]);
        return found.length === ids.length;
      },
    );
    if (clash && clash.id !== body.id) return NextResponse.json({ error: `Number ${manual} is already used.` }, { status: 400 });
    const input = {
      businessId: bid, kind: kind as DocKind, partyId: body.party_id || null, date: body.date,
      number: manual, notes: body.notes ?? null, images: Array.isArray(body.images) ? body.images : undefined,
      lines, charges: parseCharges(body.charges), docDiscount: Number(body.doc_discount) || 0, roundOff: Number(body.round_off) || 0,
      dueDate: body.due_date || null, paidAmount: Number(body.paid_amount) || 0, accountId: body.account_id || null,
      createdBy: ctx.user.name,
    };
    const okItems = itemOk;
    if (!okItems) return NextResponse.json({ error: "An item in this bill was not found." }, { status: 404 });
    const res = op === "create" ? (await createDocument(input)) : (await updateDocument(body.id, input));
    (await logAudit({ businessId: bid, userId: ctx.user.id, userName: ctx.user.name, action: op, entity: kind, entityId: res.id, summary: `${op === "create" ? "Created" : "Edited"} ${kind} #${res.number} — ${res.total}` }));
    if (op === "create" && kind === "sales_invoice") after(() => notifyInvoice(bid, res.id));
    return NextResponse.json({ ok: true, ...res });
  }

  if (op === "duplicate" || op === "convert") {
    const src = (await get<{ kind: string; number: number }>("SELECT kind, number FROM documents WHERE id=? AND business_id=?", [body.id, bid]));
    if (!src) return NextResponse.json({ error: "Not found" }, { status: 404 });
    const target = (op === "duplicate" ? src.kind : body.to) as DocKind;
    if (!KINDS.includes(target)) return NextResponse.json({ error: "Bad target" }, { status: 400 });
    if (!allow(target, "create")) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    const res = (await cloneDocument(bid, body.id, target, ctx.user.name));
    (await logAudit({ businessId: bid, userId: ctx.user.id, userName: ctx.user.name, action: "create", entity: target, entityId: res.id, summary: `${op === "duplicate" ? "Duplicated" : "Converted"} ${src.kind} #${src.number} → ${target} #${res.number}` }));
    return NextResponse.json({ ok: true, ...res });
  }

  if (op === "delete") {
    const before = (await get<{ kind: string; number: number }>("SELECT kind, number FROM documents WHERE id=? AND business_id=?", [body.id, bid]));
    if (!before) return NextResponse.json({ error: "Not found" }, { status: 404 });
    if (!allow(before.kind, "delete")) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    (await tx(async () => {
            (await run("DELETE FROM payments WHERE document_id=? AND is_auto=1", [body.id]));
            (await run("DELETE FROM documents WHERE id=? AND business_id=?", [body.id, bid]));
          }));
    (await logAudit({ businessId: bid, userId: ctx.user.id, userName: ctx.user.name, action: "delete", entity: before.kind, entityId: body.id, summary: `Deleted ${before.kind} #${before.number}`, before }));
    return NextResponse.json({ ok: true });
  }

  return NextResponse.json({ error: "Unknown op" }, { status: 400 });
}


export const POST = withOfflineKey(handlePost);
