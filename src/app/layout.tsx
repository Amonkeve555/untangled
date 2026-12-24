import type { Metadata } from "next";
import "@fontsource-variable/manrope";
import "./globals.css";
import "./wordmark.css";
import "./dashboard.css";
import "./inbox.css";
import "./cases.css";
import "./customers.css";
import "./inventory.css";
import "./purchases.css";
import "./deliveries.css";
import "./settings.css";
import "./orders.css";
import "./auth.css";
import "./landing.css";
import { CloudProvider } from "@/demo/cloud-provider";
import { cloudEnabled } from "@/server/supabase/config";
import { currentAccount } from "@/server/supabase/account";
export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "Untangle | Pracovní prostor",
  robots: { index: false, follow: false },
  description: "E-maily, nabídky, zakázky, sklad a rozvoz na jednom místě.",
};
export default async function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  const account = await currentAccount();
  return (
    <html lang="cs">
      <body>
        <CloudProvider enabled={cloudEnabled()} account={account}>
          {children}
        </CloudProvider>
      </body>
    </html>
  );
}
