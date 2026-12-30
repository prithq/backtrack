// Run from apps/docs against a running production build.
import assert from "node:assert/strict";
import { readdir } from "node:fs/promises";

const origin = process.argv[2] ?? "http://localhost:3001";
async function read(path) {
  const response = await fetch(new URL(path, origin), { redirect: "error" });
  assert.equal(response.status, 200, path);
  return response.text();
}
const files = (await readdir("content", { recursive: true })).filter((path) =>
  path.endsWith(".mdx")
);
const paths = files.map(
  (file) => "/" + file.slice(0, -4).replaceAll("\\", "/")
);
const entries = JSON.parse(await read("/search.json"));
assert.deepEqual(entries.map((entry) => entry.href).sort(), paths.sort());
const sitemap = await read("/sitemap.xml");
const ids = new Map();
const links = [];
const external = new Set();
for (const path of ["/", ...paths]) {
  const html = await read(path);
  assert.ok(
    sitemap.includes(
      "<loc>https://docs.backtracks.in" + (path === "/" ? "" : path) + "</loc>"
    ),
    path
  );
  assert.equal(html.match(/<h1[ >]/g)?.length, 1, path);
  if (path !== "/") {
    assert.ok(
      html.includes(
        "https://github.com/prithq/backtrack/edit/main/apps/docs/content" +
          path +
          ".mdx"
      ),
      path
    );
    assert.ok(html.includes("<h2 id="), path);
  }
  ids.set(
    path,
    new Set(Array.from(html.matchAll(/ id="([^"]+)"/g), (match) => match[1]))
  );
  for (const [, href] of html.matchAll(/<a\s[^>]*?href="([^"]+)"/g)) {
    const url = new URL(href, new URL(path, origin));
    if (url.origin === new URL(origin).origin) links.push({ path, url });
    else if (!href.includes("/edit/main/")) external.add(href);
  }
}
for (const { path, url } of links) {
  const target = ids.get(url.pathname);
  assert.ok(
    target && (!url.hash || target.has(decodeURIComponent(url.hash.slice(1)))),
    path + " -> " + url.href
  );
}
assert.equal(
  (await fetch(new URL("/start/no-such-guide", origin))).status,
  404
);
console.log(
  paths.length,
  "articles indexed,",
  links.length,
  "internal links checked. External destinations to review",
  [...external]
);
