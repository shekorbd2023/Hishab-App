"use client";
// Small EN / বাংলা switch for the sign-in pages (same cookie as the app's language setting).
import { useRouter } from "next/navigation";
import type { Locale } from "@/lib/i18n";

export default function AuthLang({ locale }: { locale: Locale }) {
  const router = useRouter();
  const pick = (l: Locale) => {
    document.cookie = `hishab_locale=${l}; path=/; max-age=${60 * 60 * 24 * 365}`;
    router.refresh();
  };
  return (
    <div style={{ display: "flex", gap: ".25rem", fontSize: ".78rem" }} role="group" aria-label="Language">
      {(["bn", "en"] as Locale[]).map((l) => (
        <button key={l} type="button" onClick={() => pick(l)} aria-pressed={locale === l}
          className="btn" style={{ padding: ".15rem .5rem", minHeight: 0, fontWeight: locale === l ? 700 : 500, opacity: locale === l ? 1 : 0.65 }}>
          {l === "bn" ? "বাংলা" : "EN"}
        </button>
      ))}
    </div>
  );
}
