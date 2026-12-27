import localFont from "next/font/local";

export const body = localFont({
  src: "../app/fonts/InstrumentSans-Variable.woff2",
  weight: "400 700",
  variable: "--instrument",
  display: "swap"
});

export const mono = localFont({
  src: "../app/fonts/IBMPlexMono-Regular.woff2",
  variable: "--plex",
  display: "swap"
});

export const editorial = localFont({
  src: "../app/fonts/Newsreader-Variable.woff2",
  weight: "200 800",
  variable: "--newsreader",
  display: "swap"
});
