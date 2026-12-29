import Link from "next/link";
import { notFound } from "next/navigation";
import { ChevronRight, Pencil, Link2 } from "lucide-react";
import { renderMermaidSVG } from "beautiful-mermaid";
import { Header, Footer } from "@/components/chrome";
import { CopyButton, MenuButton } from "@/components/controls";
import { pages, groups, repo } from "@/library";
import { articles } from "@/source";
import "./article.css";

type Params = { section: string; slug: string };
type Props = { params: Promise<Params> };
export const dynamicParams = false;
export function generateStaticParams() {
  return pages.map(({ href }) => {
    const [, section, slug] = href.split("/");
    return { section, slug };
  });
}
function resolve({ section, slug }: Params) {
  const file = section + "/" + slug + ".mdx";
  const article = articles.get(file);
  if (!article) notFound();
  return { article, href: "/" + section + "/" + slug, file };
}
export async function generateMetadata({ params }: Props) {
  const { article, href } = resolve(await params);
  return {
    title: article.title,
    description: article.description,
    alternates: { canonical: href }
  };
}
function anchor(Tag: "h2" | "h3") {
  return function Heading({ id, children }: React.ComponentProps<"h2">) {
    return (
      <Tag id={id}>
        <a href={"#" + id}>
          {children}
          <Link2 size={17} />
        </a>
      </Tag>
    );
  };
}
const components = {
  h2: anchor("h2"),
  h3: anchor("h3"),
  pre: (props: React.ComponentProps<"pre">) => (
    <div className="snippet">
      <pre {...props} />
      <CopyButton />
    </div>
  ),
  Warning: ({ children }: { children: React.ReactNode }) => (
    <aside className="warning">
      <strong>Caution</strong>
      {children}
    </aside>
  ),
  Diagram: ({ chart, label }: { chart: string; label: string }) => (
    <div
      className="diagram"
      role="img"
      aria-label={label}
      dangerouslySetInnerHTML={{
        __html: renderMermaidSVG(chart, {
          bg: "#fafaf8",
          fg: "#171717",
          accent: "#1256b6"
        })
      }}
    />
  )
};
export default async function Article({ params }: Props) {
  const input = await params;
  const { article, href, file } = resolve(input);
  const index = pages.findIndex((p) => p.href === href);
  const nav = (
    <nav aria-label="Guides">
      {groups.map((g) => (
        <details key={g.key} open={input.section === g.key}>
          <summary>
            <ChevronRight size={14} />
            {g.title}
          </summary>
          {g.links.map((p) => (
            <Link
              prefetch={false}
              key={p.href}
              href={p.href}
              aria-current={href === p.href ? "page" : undefined}
            >
              {p.title}
            </Link>
          ))}
        </details>
      ))}
    </nav>
  );
  const toc = (
    <nav aria-label="On this page">
      {article.toc.map((item) => (
        <a key={item.url} href={item.url}>
          {item.title}
        </a>
      ))}
    </nav>
  );
  return (
    <>
      <Header menu={<MenuButton>{nav}</MenuButton>} />
      <div className="reader">
        <aside className="sidebar">{nav}</aside>
        <main id="main">
          <nav className="crumb" aria-label="Breadcrumb">
            <Link href="/">Docs</Link>
            <ChevronRight size={14} />
            <Link href={"/#" + input.section}>{pages[index].section}</Link>
          </nav>
          <article>
            <h1>{article.title}</h1>
            <p className="lead">{article.description}</p>
            <details className="compact">
              <summary>On this page</summary>
              {toc}
            </details>
            <div className="body">
              <article.body components={components} />
            </div>
          </article>
          <a
            className="edit"
            href={repo + "/edit/main/apps/docs/content/" + file}
          >
            <Pencil size={14} /> Edit on GitHub
          </a>
          <nav className="siblings" aria-label="More guides">
            {[pages[index - 1], pages[index + 1]].map(
              (p, i) =>
                p && (
                  <Link
                    className={i ? "next" : "previous"}
                    key={p.href}
                    href={p.href}
                  >
                    <small>{i ? "Next →" : "← Previous"}</small>
                    {p.title}
                  </Link>
                )
            )}
          </nav>
        </main>
        <aside className="page-toc">
          <strong>On this page</strong>
          {toc}
        </aside>
      </div>
      <Footer />
    </>
  );
}
