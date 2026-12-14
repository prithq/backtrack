import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";

import { body, display, mono } from "@/lib/fonts";

import "./globals.css";

export const metadata: Metadata = {
  title: {
    default: "Backtrack — maintenance intelligence for open source",
    template: "%s · Backtrack"
  },
  description:
    "Backtrack helps maintainers see repository health, triage load, and the work that needs a decision.",
  applicationName: "Backtrack",
  icons: {
    icon: "/icon.svg"
  }
};

export const viewport: Viewport = {
  themeColor: "#ffffff",
  colorScheme: "light",
  width: "device-width",
  initialScale: 1
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html
      lang="en"
      className={`${body.variable} ${display.variable} ${mono.variable}`}
    >
      <body>{children}</body>
    </html>
  );
}
