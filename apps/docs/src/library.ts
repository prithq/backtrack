import { articles } from "./source";

export const sections = [
  ["start", "Getting started"],
  ["concepts", "Core concepts"],
  ["intelligence", "Maintenance intelligence"],
  ["policies", "Policies and automation"],
  ["security", "Security and privacy"],
  ["hosting", "Self-hosting"],
  ["developers", "Developer documentation"],
  ["project", "Project"]
];

export const groups = sections.map(([key, title]) => ({
  key,
  title,
  links: articles.entries
    .filter((page) => page.info.path.startsWith(key + "/"))
    .sort((a, b) => a.order - b.order)
    .map((page) => ({
      title: page.title,
      section: title,
      href: "/" + page.info.path.replace(/\.mdx$/, "")
    }))
}));

export const pages = groups.flatMap((group) => group.links);
if (pages.length !== articles.entries.length)
  throw Error("Unmapped MDX section");
export const repo = "https://github.com/prithq/backtrack";
export const site = "https://docs.backtracks.in";
