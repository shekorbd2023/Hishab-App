// Frame shared by the sign-in pages: logo, language switch, card.
import AuthLang from "./AuthLang";
import type { Locale } from "@/lib/i18n";

export default function AuthCard({ locale, sub, width = 400, children }: { locale: Locale; sub: string; width?: number; children: React.ReactNode }) {
  return (
    <div style={{ minHeight: "100vh", display: "grid", placeItems: "center", padding: "1rem" }}>
      <div className="card" style={{ padding: "2rem", width: "100%", maxWidth: width }}>
        <div style={{ display: "flex", alignItems: "center", gap: ".6rem", marginBottom: ".25rem" }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/logo.svg" alt="" width={42} height={42} style={{ borderRadius: 10 }} />
          <span style={{ fontSize: "1.6rem", fontWeight: 800, color: "var(--brand)", flex: 1 }}>Hishab</span>
          <AuthLang locale={locale} />
        </div>
        <p className="text-muted" style={{ marginBottom: "1.25rem", fontSize: ".9rem" }}>{sub}</p>
        {children}
      </div>
    </div>
  );
}
