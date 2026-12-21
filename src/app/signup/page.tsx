import AuthCard from "@/components/auth/AuthCard";
import { authPageProps } from "@/lib/authPage";
import { authText } from "@/lib/authText";
import SignupForm from "./SignupForm";

export const dynamic = "force-dynamic";

export default async function SignupPage() {
  const { locale, google } = await authPageProps();
  const tx = authText(locale);
  return <AuthCard locale={locale} sub={tx.signup_sub}><SignupForm tx={tx} google={google} /></AuthCard>;
}
