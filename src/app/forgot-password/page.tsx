import Link from "next/link";
import AuthCard from "@/components/auth/AuthCard";
import GoogleButton from "@/components/GoogleButton";
import { authPageProps } from "@/lib/authPage";
import { authText } from "@/lib/authText";
import LocalReset from "./LocalReset";

export const dynamic = "force-dynamic";

// Online (web / Android / Windows app on the hosted database) the one-time code is written to a file
// on the SERVER, which nobody can open — so that flow is only offered for a local database.
export default async function ForgotPasswordPage() {
  const { locale, google, remote } = await authPageProps();
  if (!remote) return <LocalReset />;
  const tx = authText(locale);
  return (
    <AuthCard locale={locale} sub={tx.reset_title}>
      <p style={{ fontSize: ".95rem", lineHeight: 1.6 }}>{tx.reset_web}</p>
      {google && <p className="text-muted" style={{ fontSize: ".82rem", marginTop: ".5rem" }}>{tx.reset_web_hint}</p>}
      <GoogleButton enabled={google} label={tx.google} or={tx.or} />
      <p className="text-muted" style={{ fontSize: ".85rem", marginTop: "1rem", textAlign: "center" }}>
        <Link href="/login" className="link">{tx.back_login}</Link>
      </p>
    </AuthCard>
  );
}
