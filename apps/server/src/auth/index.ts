import { betterAuth } from "better-auth";
import { prismaAdapter } from "better-auth/adapters/prisma";
import { organization } from "better-auth/plugins";

import { env } from "@backtrack/config";
import { prisma } from "@backtrack/database";

// GitHub OAuth identifies Backtrack users. It is intentionally separate from
// the GitHub App, which grants repository access to a workspace.
const socialProviders =
  env.GITHUB_CLIENT_ID && env.GITHUB_CLIENT_SECRET
    ? {
        github: {
          clientId: env.GITHUB_CLIENT_ID,
          clientSecret: env.GITHUB_CLIENT_SECRET
        }
      }
    : {};

export const auth = betterAuth({
  appName: "Backtrack",

  baseURL: env.BETTER_AUTH_URL,
  secret: env.BETTER_AUTH_SECRET,

  database: prismaAdapter(prisma, {
    provider: "postgresql"
  }),

  emailAndPassword: {
    enabled: true
  },

  socialProviders,

  trustedOrigins: [env.FRONTEND_URL],

  plugins: [organization()]
});
