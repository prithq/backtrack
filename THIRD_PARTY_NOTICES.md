# Third-party inventory

These terms cover third-party work only. Backtrack has no project license yet.
This source inventory is a starting point for release review.

## Assets

The [font directory](apps/web/src/app/fonts) contains seven WOFF2 files.
The production UI uses [Geist Variable](apps/web/src/app/fonts/Geist-Variable.woff2)
(1.10.0 per the [font configuration](apps/web/src/lib/fonts.ts)).
Copyright (c) 2023 Vercel, in collaboration with basement.studio.
Include its [SIL Open Font License 1.1 and copyright notice](apps/web/src/app/fonts/Geist-LICENSE.txt).

The six earlier font files share the
[SIL Open Font License 1.1 and copyright notices](apps/web/src/app/fonts/OFL.txt).
See the upstream notices for [IBM Plex Mono](https://github.com/google/fonts/blob/main/ofl/ibmplexmono/OFL.txt),
[Instrument Sans](https://github.com/google/fonts/blob/main/ofl/instrumentsans/OFL.txt)
and [Newsreader](https://github.com/google/fonts/blob/main/ofl/newsreader/OFL.txt).
Keep the notices and license with redistributed fonts, including web builds.
Check the [OFL conditions](https://openfontlicense.org/open-font-license-official-text/)
before modifying them, especially the reserved name “Plex”. Confirm the origin
and any subsetting of the exact binaries before release. A source-side text
file alone does not ensure inclusion in Next.js output.

[The app icon](apps/web/src/app/icon.svg) has no embedded credit. Confirm its
authorship and that of inline artwork before licensing the project. The
[skills lock](skills-lock.json) references optional development tools. Their
source is outside the application inventory.

## Packages

Direct external dependencies across root, apps and packages, grouped by the
license field of installed manifests from the [lockfile](pnpm-lock.yaml)
on Linux x64, including dev dependencies.

| License | Packages |
| --- | --- |
| MIT | @eslint/js, @neondatabase/serverless, @octokit/app, @octokit/rest, @tailwindcss/postcss, @types/cors, @types/express, @types/node, @types/react, @types/react-dom, better-auth, bullmq, cors, eslint, eslint-plugin-react-hooks, express, globals, helmet, ioredis, next, pg, pino, pino-pretty, react, react-dom, tailwindcss, tsx, turbo, typescript-eslint, zod |
| Apache-2.0 | @prisma/adapter-neon, @prisma/adapter-pg, @prisma/client, prisma, typescript |
| BSD-2-Clause | dotenv |
| ISC | yaml |

Before distributing a build or image, inventory the actual shipped versions
and platforms, including bundled code, native libraries and base images.
Collect copyright, license and disclaimer texts and retain applicable
[Apache notices and change statements](https://www.apache.org/licenses/LICENSE-2.0#redistribution).
The table alone is insufficient for redistribution.

Review transitive components separately. Installed examples include
caniuse-lite (CC-BY-4.0, check data attribution), lightningcss (MPL-2.0),
elkjs (EPL-2.0) and @img/sharp-libvips-linux-x64 (LGPL-3.0-or-later).
Check source availability, modification and relinking obligations for the
components actually shipped. Development installs can contain tools absent
from runtime artifacts. Repeat this review when dependencies change.
