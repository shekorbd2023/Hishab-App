"use client";
// Offline support (client side).
//
//  • Pages and data you have opened are kept by the service worker (public/sw.js), so the app opens
//    and shows the last saved copy without internet.
//  • New sales / purchases / returns / quotations, Payment In/Out and Expense/Income entries made
//    offline go into an outbox in IndexedDB and are sent, in order, as soon as the connection is back.
//    Each entry carries an `x-offline-key`; the server stores the reply under that key, so an entry
//    can never be saved twice even if a reply was lost.
//  • Anything else (new party/item, edits, deletes, settings…) needs internet and says so.

export type OutboxEntry = {
  key: string; url: string; body: Record<string, unknown>; bid: string; createdAt: number;
  status: "pending" | "failed"; error?: string; label: string;
};

export const OFFLINE_MSG = "ইন্টারনেট নেই — এই কাজটা অনলাইনে করতে হবে। (No internet: this needs a connection.)";
const EVT = "hishab-outbox";
const DB = "hishab-offline", STORE = "outbox";

/** Requests that may be saved offline and synced later. */
export function queueable(url: string, body: Record<string, unknown>): boolean {
  if (body.op !== "create") return false;
  if (url === "/api/documents" || url === "/api/payments") return true;
  if (url === "/api/cashbook") return body.kind === "expense" || body.kind === "income";
  return false;
}

function idb(): Promise<IDBDatabase> {
  return new Promise((res, rej) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => { r.result.createObjectStore(STORE, { keyPath: "key" }); };
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}
async function tx<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await idb();
  return new Promise((res, rej) => {
    const t = db.transaction(STORE, mode);
    const q = fn(t.objectStore(STORE));
    q.onsuccess = () => res(q.result);
    q.onerror = () => rej(q.error);
  });
}
export async function listOutbox(): Promise<OutboxEntry[]> {
  try { return ((await tx<OutboxEntry[]>("readonly", (s) => s.getAll())) || []).sort((a, b) => a.createdAt - b.createdAt); } catch { return []; }
}
export async function removeEntry(key: string) { try { await tx("readwrite", (s) => s.delete(key)); } catch { /* ignore */ } notify(); }
const put = (e: OutboxEntry) => tx("readwrite", (s) => s.put(e));
const notify = () => { try { window.dispatchEvent(new Event(EVT)); } catch { /* ssr */ } };
export const onOutboxChange = (fn: () => void) => { window.addEventListener(EVT, fn); return () => window.removeEventListener(EVT, fn); };

export const activeBusiness = () => (typeof document !== "undefined" ? document.documentElement.dataset.bid || "" : "");

const KIND_LABEL: Record<string, string> = {
  sales_invoice: "Sales Invoice", purchase_bill: "Purchase Bill", quotation: "Quotation", sales_return: "Sales Return", purchase_return: "Purchase Return",
  in: "Payment In", out: "Payment Out", expense: "Expense", income: "Other Income",
};
function labelOf(url: string, b: Record<string, unknown>): string {
  const kind = String(b.kind || "");
  let amount = Number(b.amount) || 0;
  if (!amount && Array.isArray(b.lines)) amount = (b.lines as { qty?: number; rate?: number }[]).reduce((a, l) => a + (Number(l.qty) || 0) * (Number(l.rate) || 0), 0);
  return `${KIND_LABEL[kind] || url.replace("/api/", "")}${amount ? ` · Tk. ${Math.round(amount).toLocaleString("en-US")}` : ""}${b.date ? ` · ${b.date}` : ""}`;
}

let writeSeq = 0;
/** Goes up by one after every successful save (AppShell uses it to refresh screens restored by Back). */
export const getWriteSeq = () => writeSeq;

export function isOffline() { return typeof navigator !== "undefined" && navigator.onLine === false; }

/**
 * POST JSON. Offline (or when the network fails) a queueable request is put in the outbox and
 * `{ ok: true, data: { queued: true } }` is returned; other requests return OFFLINE_MSG.
 */
type SendResult<T> = { ok: boolean; status: number; data: T & { error?: string; queued?: boolean } };
// The same request while the first is still on its way (double click / impatient taps) gets the same answer
// instead of being sent again — it used to save the same item / bill twice or three times.
const inFlight = new Map<string, Promise<SendResult<unknown>>>();

export function sendJson<T>(url: string, body: Record<string, unknown>): Promise<SendResult<T>> {
  const sig = url + "\n" + JSON.stringify(body);
  const running = inFlight.get(sig);
  if (running) return running as Promise<SendResult<T>>;
  const p = sendJsonOnce<T>(url, body).finally(() => inFlight.delete(sig));
  inFlight.set(sig, p as Promise<SendResult<unknown>>);
  return p;
}

async function sendJsonOnce<T>(url: string, body: Record<string, unknown>): Promise<SendResult<T>> {
  // One key per save: sent online too, and reused if the save has to wait in the outbox. If the network
  // drops after the server saved it, the later replay returns that saved entry instead of a second copy.
  const key = typeof crypto !== "undefined" && crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random().toString(36).slice(2);
  const canQueue = queueable(url, body);
  const offline = async () => {
    if (!canQueue) return { ok: false, status: 0, data: { error: OFFLINE_MSG } as T & { error?: string } };
    const e: OutboxEntry = { key, url, body, bid: activeBusiness(), createdAt: Date.now(), status: "pending", label: labelOf(url, body) };
    try { await put(e); } catch { return { ok: false, status: 0, data: { error: "Could not save offline on this device." } as T & { error?: string } }; }
    notify();
    return { ok: true, status: 0, data: { queued: true } as T & { queued?: boolean } };
  };
  if (isOffline()) return offline();
  let res: Response;
  try {
    const headers: Record<string, string> = { "Content-Type": "application/json" };
    if (canQueue) headers["x-offline-key"] = key;
    res = await fetch(url, { method: "POST", headers, body: JSON.stringify(body) });
  } catch {
    return offline(); // network failure: the request did not get a reply
  }
  let data = {} as T & { error?: string };
  try { data = await res.json(); } catch { /* ignore */ }
  const ok = res.ok && !data.error;
  if (ok) writeSeq++;
  return { ok, status: res.status, data };
}

let syncing = false;
/** Send queued entries in order. Returns how many were saved. */
export async function flushOutbox(): Promise<number> {
  if (syncing || isOffline()) return 0;
  syncing = true;
  let done = 0;
  const run = async () => {
    const bid = activeBusiness();
    for (const e of await listOutbox()) {
      if (e.status !== "pending" || (e.bid && bid && e.bid !== bid)) continue;
      let res: Response;
      try {
        res = await fetch(e.url, { method: "POST", headers: { "Content-Type": "application/json", "x-offline-key": e.key }, body: JSON.stringify(e.body) });
      } catch { break; } // still no network: try again later, keep order
      let data: { error?: string } = {};
      try { data = await res.json(); } catch { /* ignore */ }
      if (res.ok && !data.error) { await removeEntry(e.key); done++; writeSeq++; continue; }
      if (res.status === 401) break; // signed out: keep everything until they sign in
      await put({ ...e, status: "failed", error: data.error || `Server replied ${res.status}` });
    }
  };
  try {
    const locks = (navigator as Navigator & { locks?: { request: (n: string, f: () => Promise<void>) => Promise<void> } }).locks;
    if (locks) await locks.request("hishab-outbox", run); else await run();
  } finally { syncing = false; notify(); }
  return done;
}

export async function retryEntry(key: string) {
  const e = (await listOutbox()).find((x) => x.key === key);
  if (e) { await put({ ...e, status: "pending", error: undefined }); notify(); }
  return flushOutbox();
}

/** Ask the service worker to forget saved pages (sign out / switch business). */
export function clearOfflineCache() {
  try { navigator.serviceWorker?.controller?.postMessage({ type: "clear" }); } catch { /* ignore */ }
  try { for (const k of Object.keys(localStorage)) if (k.startsWith("hishab_warm_")) localStorage.removeItem(k); } catch { /* ignore */ }
}
