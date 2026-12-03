"use client";
// Registers the service worker, shows the offline / sync status, and sends queued entries
// as soon as the connection is back.
import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Modal } from "./ui";
import { listOutbox, flushOutbox, onOutboxChange, removeEntry, retryEntry, type OutboxEntry } from "@/lib/offline";

const WARM = ["/dashboard", "/pos", "/sales-invoices", "/purchase", "/documents/new?kind=sales_invoice", "/documents/new?kind=purchase_bill",
  "/documents/new?kind=sales_return", "/documents/new?kind=purchase_return", "/payment-in", "/payment-out", "/expense", "/income",
  "/parties", "/inventory", "/accounts", "/investors", "/quotations", "/sales-return", "/purchase-return", "/reports"];

export default function OfflineBar({ businessId }: { businessId: string }) {
  const router = useRouter();
  const [online, setOnline] = useState(true);
  const [items, setItems] = useState<OutboxEntry[]>([]);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [stale, setStale] = useState<string | null>(null); // this page is a saved copy (slow / no network)

  const reload = useCallback(async () => setItems((await listOutbox()).filter((e) => !e.bid || e.bid === businessId)), [businessId]);
  const sync = useCallback(async () => {
    setBusy(true);
    const n = await flushOutbox();
    setBusy(false);
    if (n > 0) router.refresh();
  }, [router]);

  useEffect(() => {
    document.documentElement.dataset.bid = businessId;
    setOnline(navigator.onLine);
    reload();
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js").then((reg) => {
        // save the main screens for offline use, at most every 30 minutes
        let last = 0;
        try { last = Number(localStorage.getItem("hishab_warm_" + businessId) || 0); } catch { /* ignore */ }
        if (navigator.onLine && Date.now() - last > 30 * 60 * 1000) {
          const sw = reg.active || reg.waiting || reg.installing;
          const go = () => { (reg.active || navigator.serviceWorker.controller)?.postMessage({ type: "warm", urls: WARM }); try { localStorage.setItem("hishab_warm_" + businessId, String(Date.now())); } catch { /* ignore */ } };
          if (reg.active) setTimeout(go, 4000); else sw?.addEventListener("statechange", () => { if (sw.state === "activated") setTimeout(go, 4000); });
        }
      }).catch(() => {});
    }
    const up = () => { setOnline(true); sync(); };
    const down = () => setOnline(false);
    window.addEventListener("online", up);
    window.addEventListener("offline", down);
    const off = onOutboxChange(reload);
    sync();
    // Was this page answered from the saved copy because the network was too slow?
    try {
      const ctl = navigator.serviceWorker?.controller;
      if (ctl) {
        const ch = new MessageChannel();
        ch.port1.onmessage = (ev) => { const h = ev.data as { saved?: string } | null; if (h) setStale(h.saved || ""); };
        ctl.postMessage({ type: "stale?", url: location.href.split("#")[0] }, [ch.port2]);
      }
    } catch { /* ignore */ }
    const t = setInterval(() => { if (navigator.onLine) sync(); }, 60_000);
    return () => { window.removeEventListener("online", up); window.removeEventListener("offline", down); off(); clearInterval(t); };
  }, [businessId, reload, sync]);

  const pending = items.filter((e) => e.status === "pending").length;
  const failed = items.filter((e) => e.status === "failed").length;
  if (online && !items.length && stale === null) return null;
  if (online && !items.length && stale !== null) {
    const at = stale ? new Date(stale).toLocaleString("en-GB", { timeZone: "Asia/Dhaka", day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" }) : "";
    return (
      <div className="no-print" style={{ display: "flex", gap: ".6rem", alignItems: "center", flexWrap: "wrap", padding: ".5rem .9rem", marginBottom: ".8rem", borderRadius: 8, fontSize: 13, background: "var(--amber-soft)", color: "var(--amber)" }}>
        <span style={{ fontWeight: 600, flex: 1 }}>🐢 নেট খুব ধীর — {at ? `${at}-এ ` : ""}সেভ করা কপি দেখাচ্ছে। হিসাব মিলিয়ে নিতে রিলোড দিন।</span>
        <button className="btn" style={{ padding: ".15rem .6rem" }} onClick={() => location.reload()}>Reload</button>
      </div>
    );
  }

  return (
    <>
      <div className="no-print" style={{
        display: "flex", gap: ".6rem", alignItems: "center", flexWrap: "wrap", padding: ".5rem .9rem", marginBottom: ".8rem", borderRadius: 8, fontSize: 13,
        background: online ? (failed ? "var(--red-soft)" : "var(--green-soft)") : "var(--amber-soft)", color: online ? (failed ? "var(--red)" : "var(--brand-dark)") : "var(--amber)",
      }}>
        <span style={{ fontWeight: 600 }}>
          {!online ? "📴 অফলাইন — আগে সেভ করা তথ্য দেখাচ্ছে। নতুন বিক্রি, ক্রয়, পেমেন্ট আর খরচ অফলাইনে সেভ হবে।" : busy ? "⏳ সিঙ্ক হচ্ছে…" : failed ? `⚠ ${failed}টা অফলাইন এন্ট্রি সেভ হয়নি` : `⏳ ${pending}টা এন্ট্রি সিঙ্কের অপেক্ষায়`}
        </span>
        {pending > 0 && !online && <span>{pending}টা এন্ট্রি নেট এলে সিঙ্ক হবে</span>}
        <span style={{ flex: 1 }} />
        {items.length > 0 && <button className="btn" style={{ padding: ".15rem .6rem" }} onClick={() => setOpen(true)}>দেখুন ({items.length})</button>}
        {online && pending > 0 && <button className="btn btn-primary" style={{ padding: ".15rem .6rem" }} disabled={busy} onClick={sync}>Sync now</button>}
      </div>
      {open && (
        <Modal title="Offline entries · অফলাইন এন্ট্রি" onClose={() => setOpen(false)} width={560}>
          <div style={{ display: "grid", gap: ".5rem" }}>
            {items.length === 0 && <div className="sub">সব সিঙ্ক হয়ে গেছে।</div>}
            {items.map((e) => (
              <div key={e.key} className="card" style={{ padding: ".55rem .7rem", display: "flex", gap: ".5rem", alignItems: "center", flexWrap: "wrap" }}>
                <div style={{ flex: 1, minWidth: 180 }}>
                  <div style={{ fontWeight: 600 }}>{e.label}</div>
                  <div className="sub" style={{ fontSize: ".75rem" }}>Saved {new Date(e.createdAt).toLocaleString("en-GB", { timeZone: "Asia/Dhaka" })}</div>
                  {e.error && <div style={{ color: "var(--red)", fontSize: ".8rem" }}>{e.error}</div>}
                </div>
                {e.status === "failed" && <button className="btn" onClick={() => retryEntry(e.key).then(() => router.refresh())}>Retry</button>}
                <button className="btn btn-danger" onClick={() => { if (confirm("এই এন্ট্রিটা মুছে ফেলবেন? এটা আর সেভ হবে না।")) removeEntry(e.key); }}>Delete</button>
              </div>
            ))}
            <div className="sub" style={{ fontSize: ".76rem" }}>এগুলো এই ডিভাইসে রাখা আছে। নেট এলে ক্রমানুসারে সেভ হয়; ইনভয়েস নম্বর সিঙ্কের সময় বসে। একই এন্ট্রি কখনো দুইবার সেভ হবে না।</div>
          </div>
        </Modal>
      )}
    </>
  );
}
