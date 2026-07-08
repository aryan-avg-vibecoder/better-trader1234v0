import type { Metadata } from "next";
import { Fraunces, Geist, Geist_Mono } from "next/font/google";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

const fraunces = Fraunces({
  variable: "--font-fraunces",
  subsets: ["latin"],
  style: ["normal", "italic"],
  axes: ["SOFT", "WONK", "opsz"],
});

export const metadata: Metadata = {
  title: "Better Trader — The trading journal that texts back",
  description:
    "Message your trades in plain language on WhatsApp. Better Trader parses them, checks them against the live market, and turns the noise into a disciplined journal.",
  openGraph: {
    title: "Better Trader — The trading journal that texts back",
    description:
      "Text a trade on WhatsApp. It's parsed, checked against the live market, and journaled — win rate, best setups, plan adherence.",
    type: "website",
    siteName: "Better Trader",
  },
  twitter: {
    card: "summary",
    title: "Better Trader — The trading journal that texts back",
    description:
      "Text a trade on WhatsApp. It's parsed, checked against the live market, and journaled.",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      data-scroll-behavior="smooth"
      className={`${geistSans.variable} ${geistMono.variable} ${fraunces.variable} dark h-full antialiased`}
    >
      <body className="flex h-full min-h-full flex-col bg-background text-foreground">{children}</body>
    </html>
  );
}
