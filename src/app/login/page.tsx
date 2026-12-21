import AuthCard from "@/components/auth/AuthCard";
import { authPageProps } from "@/lib/authPage";
import { authText } from "@/lib/authText";
import LoginForm from "./LoginForm";

export const dynamic = "force-dynamic";

export default async function LoginPage() {
  const { locale, google } = await authPageProps();
  const tx = authText(locale);
  return <AuthCard locale={locale} sub={tx.login_sub} width={380}><LoginForm tx={tx} google={google} /></AuthCard>;
}
