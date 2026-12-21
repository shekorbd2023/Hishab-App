// Server-side bits every sign-in page needs: its language (Bangla unless English was chosen),
// whether "Continue with Google" is on (so its space is there from the first paint), and whether
// the data lives online (then the "code file on this computer" reset can't work).
import { cookies } from "next/headers";
import { isLocale, type Locale } from "./i18n";
import { googleEnabled } from "./google";
import { IS_REMOTE_DB } from "./db";

export async function authPageProps(): Promise<{ locale: Locale; google: boolean; remote: boolean }> {
  const lc = (await cookies()).get("hishab_locale")?.value;
  return { locale: isLocale(lc) ? lc : "bn", google: googleEnabled(), remote: IS_REMOTE_DB };
}
