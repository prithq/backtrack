# Backtrack documentation

Build from the monorepo root using Node 24 and pnpm 11.1.1. Keep the existing web font and landscape files in the build context. The docs app imports those files directly. It does not load the web application or require API credentials.

```sh
pnpm install --frozen-lockfile
pnpm --filter @backtrack/docs dev
```

Open http://localhost:3001. Edit MDX in `content/<section>/<slug>.mdx`. Set a unique section order, a title and a plain-text description. Register new sections in `src/library.ts`. Use second-level headings for the contents list. Treat MDX and Mermaid markup as trusted, reviewed source code. Never render user-supplied markup.

## Release checks

Stop the development process before building in the same checkout.

```sh
pnpm --filter @backtrack/docs lint
pnpm --filter @backtrack/docs typecheck
pnpm --filter @backtrack/docs build
pnpm --filter @backtrack/docs start
```

In another terminal run `pnpm --filter @backtrack/docs exec node scripts/check.mjs`. Supply an optional base URL to check a preview. This checks the search inventory, article routes, internal anchors, edit paths, sitemap and a missing route. Review external destinations separately. Test Ctrl or Cmd + K, arrow keys, Enter, Escape, the mobile drawer and copy buttons in a browser.

## Hosting

Build only the docs package and run its start command behind HTTPS on port 3001. Point the DNS record for docs.backtracks.in at the approved host. Allow image optimization, static assets and Next routes through the proxy. Check /search.json and /sitemap.xml after publishing. Canonical URLs use https://docs.backtracks.in. The website link expects https://backtracks.in and GitHub edit links expect the MDX files on main. Verify both before public launch.
