// Words for the login / signup / forgot-password pages. These pages are Bangla unless the visitor
// chose English (hishab_locale cookie) — most people who open them read Bangla first.
import type { Locale } from "./i18n";

const bn = {
  login_sub: "আপনার ব্যবসার অ্যাকাউন্টে লগইন করুন।",
  email: "ইমেইল",
  password: "পাসওয়ার্ড",
  forgot: "পাসওয়ার্ড ভুলে গেছেন?",
  login: "লগইন",
  login_failed: "লগইন হয়নি",
  no_account: "অ্যাকাউন্ট নেই?",
  signup: "নতুন অ্যাকাউন্ট খুলুন",
  reset_done: "পাসওয়ার্ড বদলানো হয়েছে। নতুন পাসওয়ার্ড দিয়ে লগইন করুন।",
  signup_sub: "আপনার অ্যাকাউন্ট আর ব্যবসা তৈরি করুন।",
  your_name: "আপনার নাম",
  business_name: "ব্যবসার নাম",
  demo: "নমুনা ডেটা দিন (আইটেম, পার্টি, কয়েকটা ইনভয়েস) — শুধু দেখার জন্য",
  create: "অ্যাকাউন্ট খুলুন",
  signup_failed: "অ্যাকাউন্ট খোলা যায়নি",
  have_account: "অ্যাকাউন্ট আছে?",
  login_link: "লগইন করুন",
  or: "অথবা",
  google: "Google দিয়ে চালিয়ে যান",
  reset_title: "পাসওয়ার্ড ভুলে গেছেন",
  reset_web: "Google দিয়ে লগইন করুন, অথবা ব্যবসার Owner-কে বলুন নতুন পাসওয়ার্ড দিতে।",
  reset_web_hint: "আপনার অ্যাকাউন্টের ইমেইল যদি Gmail হয়, সেই Gmail বেছে নিলেই পাসওয়ার্ড ছাড়া ঢুকে যাবেন।",
  back_login: "লগইনে ফিরে যান",
};
type Dict = typeof bn;
const en: Dict = {
  login_sub: "Log in to your business account.",
  email: "Email",
  password: "Password",
  forgot: "Forgot password?",
  login: "Log In",
  login_failed: "Login failed",
  no_account: "No account?",
  signup: "Sign up",
  reset_done: "Password changed. Log in with your new password.",
  signup_sub: "Create your account and business.",
  your_name: "Your Name",
  business_name: "Business Name",
  demo: "Load demo data (items, parties, sample invoices) — just to look around",
  create: "Create Account",
  signup_failed: "Sign up failed",
  have_account: "Have an account?",
  login_link: "Log in",
  or: "or",
  google: "Continue with Google",
  reset_title: "Forgot password",
  reset_web: "Log in with Google, or ask the business Owner to set a new password for you.",
  reset_web_hint: "If your account email is a Gmail address, choose that Gmail and you are in — no password needed.",
  back_login: "Back to login",
};
export type AuthText = Dict;
export const authText = (l: Locale): AuthText => (l === "en" ? en : bn);
