import localFont from "next/font/local";
export const sans = localFont({
  src: "../fonts/InstrumentSans-Variable.woff2",
  weight: "400 700",
});
export const mono = localFont({
  src: "../fonts/IBMPlexMono-Regular.woff2",
  variable: "--plex",
});
