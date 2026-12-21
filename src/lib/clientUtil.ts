"use client";
import { sendJson } from "./offline";

export function csvCell(v: unknown): string {
  const s = v === null || v === undefined ? "" : String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function buildCsv(headers: string[], rows: unknown[][]): string {
  const lines = [headers.map(csvCell).join(",")];
  for (const r of rows) lines.push(r.map(csvCell).join(","));
  return "﻿" + lines.join("\n");
}

type NativeSave = { saveFile?: (name: string, mime: string, base64: string) => string };

/**
 * Save a file to the device. In a browser this is a normal download. Inside the Android app (v4+) the
 * WebView can't download blob: links, so the file goes to HishabNative.saveFile → the phone's Downloads.
 * Returns false only when nothing could be saved.
 */
export async function saveBlob(blob: Blob, filename: string): Promise<boolean> {
  const native = (window as unknown as { HishabNative?: NativeSave }).HishabNative;
  if (native?.saveFile) {
    const buf = new Uint8Array(await blob.arrayBuffer());
    let bin = "";
    for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
    try { return native.saveFile(filename, blob.type || "application/octet-stream", btoa(bin)) === "ok"; } catch { return false; }
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url; a.download = filename;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
  return true;
}

/** Same for a data: URL (canvas.toDataURL). */
export async function saveDataUrl(dataUrl: string, filename: string): Promise<boolean> {
  return saveBlob(await (await fetch(dataUrl)).blob(), filename);
}

export function download(filename: string, content: string, type = "text/csv;charset=utf-8") {
  void saveBlob(new Blob([content], { type }), filename);
}

export function downloadCsv(filename: string, headers: string[], rows: unknown[][]) {
  download(filename, buildCsv(headers, rows));
}

export async function api(url: string, body: unknown): Promise<{ ok: boolean; data: Record<string, unknown> }> {
  const { ok, data } = await sendJson<Record<string, unknown>>(url, (body || {}) as Record<string, unknown>);
  return { ok, data };
}
