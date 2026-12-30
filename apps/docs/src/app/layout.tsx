import type { Metadata } from "next";
import localFont from "next/font/local";
import { site } from "@/library";
import "./style.css";

const sans = localFont({
  src: "../../../web/src/app/fonts/InstrumentSans-Variable.woff2",
  weight: "400 700",
  variable: "--sans"
});
const serif = localFont({
  src: "../../../web/src/app/fonts/Newsreader-Variable.woff2",
  weight: "400 700",
  variable: "--serif"
});
const mono = localFont({
  src: "../../../web/src/app/fonts/IBMPlexMono-Regular.woff2",
  variable: "--mono"
});

export const metadata: Metadata = {
  metadataBase: new URL(site),
  title: {
    default: "Backtrack documentation",
    template: "%s · Backtrack Docs"
  },
  description:
    "Connect GitHub, review your maintenance inbox, preview policies and run Backtrack on your own infrastructure."
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html
      lang="en"
      className={sans.variable + " " + serif.variable + " " + mono.variable}
    >
      <body>
        <a className="skip" href="#main">
          Skip to content
        </a>
        {children}
      </body>
    </html>
  );
}
