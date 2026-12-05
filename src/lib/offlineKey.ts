// Server side of offline sync: an entry replayed from a device's outbox carries `x-offline-key`.
// The first successful reply is stored under that key; a repeat of the same key gets the stored
// reply instead of creating the record again (e.g. when the reply was lost on a bad connection).
import { requireCtx } from "./auth";
import { get, run } from "./db";
import { nowIso } from "./util";

type Handler = (req: Request) => Promise<Response>;

export function withOfflineKey(handler: Handler): Handler {
  return async (req: Request) => {
    const key = req.headers.get("x-offline-key");
    if (!key || !/^[A-Za-z0-9-]{8,64}$/.test(key)) return handler(req);
    const ctx = await requireCtx();
    if (!ctx) return handler(req);
    const bid = ctx.business.id;
    const prev = await get<{ response: string }>("SELECT response FROM offline_ops WHERE business_id=? AND key=?", [bid, key]);
    if (prev) return new Response(prev.response, { status: 200, headers: { "content-type": "application/json", "x-offline-replay": "1" } });
    const res = await handler(req);
    if (res.ok) {
      const text = await res.clone().text();
      await run("INSERT OR IGNORE INTO offline_ops (business_id, key, response, created_at) VALUES (?,?,?,?)", [bid, key, text.slice(0, 4000), nowIso()]).catch(() => {});
      // every online save now sends a key too: forget keys older than 30 days now and then
      if (Math.random() < 0.02) {
        const cutoff = new Date(Date.now() - 30 * 864e5).toISOString();
        await run("DELETE FROM offline_ops WHERE business_id=? AND created_at < ?", [bid, cutoff]).catch(() => {});
      }
    }
    return res;
  };
}
