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
