import localFont from "next/font/local";

// Geist 1.10.0, distributed with its SIL Open Font License in app/fonts.
export const body = localFont({
  src: "../app/fonts/Geist-Variable.woff2",
  weight: "100 900",
  variable: "--font-geist",
  display: "swap",
  fallback: ["Arial", "sans-serif"]
});
