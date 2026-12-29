import { pages } from "@/library";
import { articles } from "@/source";

export const dynamic = "force-static";
export function GET() {
  return Response.json(
    pages.map((page) => {
      const entry = articles.get(page.href.slice(1) + ".mdx");
      if (!entry) throw Error("Missing search source for " + page.href);
      const data = entry.structuredData;
      const text = [
        page.title,
        page.section,
        entry.description,
        ...data.headings.map((h) => h.content),
        ...data.contents.map((c) => c.content)
      ]
        .join(" ")
        .toLowerCase();
      return { ...page, text };
    })
  );
}
