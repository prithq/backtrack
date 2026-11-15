import { fileURLToPath } from "node:url";

import { config as loadDotenv } from "dotenv";
import { defineConfig } from "prisma/config";

loadDotenv({
  path: fileURLToPath(new URL("../../.env", import.meta.url)),
  quiet: true
});

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations"
  },
  datasource: {
    // Migrations and introspection must use the direct (non-pooled) URL.
    // Read straight from process.env so `prisma generate` and `prisma validate`
    // keep working without database credentials; migrate commands still fail
    // loudly when DIRECT_URL is missing.
    url: process.env.DIRECT_URL
  }
});
