// Stand-alone HTML pages for the browser side of the Google app sign-in.
export const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));

/** Small stand-alone page for the browser side of the app sign-in. `extra` is trusted HTML built here. */
export function page(title: string, text: string, status = 200, extra = ""): Response {
  const html = `<!doctype html><html lang="bn"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Hishab — ${esc(title)}</title><style>body{margin:0;font-family:system-ui,'Segoe UI',sans-serif;background:#f6f8f7;color:#0f172a;display:grid;place-items:center;min-height:100vh;padding:1.2rem}
.c{background:#fff;border:1px solid #e2e8f0;border-radius:14px;padding:1.6rem;max-width:400px;text-align:center;box-shadow:0 8px 30px rgba(0,0,0,.06)}
h1{font-size:20px;margin:.6rem 0}.t{color:#475569;line-height:1.6;font-size:15px}.code{font-size:38px;font-weight:800;letter-spacing:.3em;margin:.8rem 0;color:#1f9d6f}
button{margin-top:1rem;padding:.75rem 1.4rem;border:0;border-radius:9px;background:#1f9d6f;color:#fff;font-size:16px;font-weight:700;cursor:pointer;width:100%}</style></head>
<body><div class="c"><img src="/logo.svg" width="48" height="48" alt=""><h1>${esc(title)}</h1><div class="t">${esc(text)}</div>${extra}</div></body></html>`;
  return new Response(html, { status, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } });
}
