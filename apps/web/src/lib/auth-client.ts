"use client";

import { organizationClient } from "better-auth/client/plugins";
import { createAuthClient } from "better-auth/react";

/**
 * Better Auth browser client.
 *
 * GitHub OAuth and email/password sign-in are handled by the server at
 * /api/auth/*. The organization plugin mirrors the server's workspace model:
 * every authenticated session can carry an active organization.
 */
export const authClient = createAuthClient({
  baseURL: process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000",
  plugins: [organizationClient()],
  fetchOptions: {
    credentials: "include"
  }
});

export const { signIn, signUp, signOut, useSession } = authClient;
