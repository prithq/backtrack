import { pages, site } from "@/library";

export default function sitemap() {
  return [{ url: site }, ...pages.map(({ href }) => ({ url: site + href }))];
}
