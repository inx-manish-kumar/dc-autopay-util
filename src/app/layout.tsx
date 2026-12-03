import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Dearcows Autopay QA Console | Non-Prod Auto-Recharge Runner",
  description:
    "Internal non-production QA dashboard for testing Dearcows Autopay wallet balance adjustments, AUTO_RECHARGE log cleanup, and manual cron triggers.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className="min-h-screen antialiased">{children}</body>
    </html>
  );
}
