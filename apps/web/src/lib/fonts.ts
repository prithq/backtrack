import localFont from "next/font/local";

/**
 * Self-hosted variable fonts. Keeping the files in the repository avoids a
 * build-time request to Google and keeps the app usable offline.
 */
export const display = localFont({
  src: [
    {
      path: "../app/fonts/Newsreader-Variable.woff2",
      weight: "200 800",
      style: "normal"
    },
    {
      path: "../app/fonts/Newsreader-Italic-Variable.woff2",
      weight: "200 800",
      style: "italic"
    }
  ],
  variable: "--font-newsreader",
  display: "swap",
  fallback: ["Iowan Old Style", "Georgia", "serif"]
});

export const body = localFont({
  src: [
    {
      path: "../app/fonts/InstrumentSans-Variable.woff2",
      weight: "400 700",
      style: "normal"
    },
    {
      path: "../app/fonts/InstrumentSans-Italic-Variable.woff2",
      weight: "400 700",
      style: "italic"
    }
  ],
  variable: "--font-instrument",
  display: "swap",
  fallback: ["Helvetica Neue", "Arial", "sans-serif"]
});

export const mono = localFont({
  src: [
    {
      path: "../app/fonts/IBMPlexMono-Regular.woff2",
      weight: "400",
      style: "normal"
    },
    {
      path: "../app/fonts/IBMPlexMono-Medium.woff2",
      weight: "500",
      style: "normal"
    }
  ],
  variable: "--font-plex-mono",
  display: "swap",
  fallback: ["SFMono-Regular", "Menlo", "monospace"]
});
