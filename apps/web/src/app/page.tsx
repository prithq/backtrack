import { Landing } from "./landing/home";
import path from "./landing/path.webp";
import { redirect } from "next/navigation";

import { listWorkspaces } from "@/lib/api/queries";
import { getSession } from "@/lib/auth";

/**
 * Resolves the landing workspace from the session and the caller's real
 * memberships. It never guesses a slug.
 */
export default async function HomePage() {
  const session = await getSession();

  if (!session) {
    return <Landing />;
  }

  const workspaces = await listWorkspaces();

  if (workspaces.length === 0) {
    redirect("/onboarding");
  }

  const preferred =
    workspaces.find(
      (workspace) => workspace.id === session.session.activeOrganizationId,
    ) ?? workspaces[0];

  redirect(`/${preferred.slug}`);
}

const title = "Backtrack — Maintenance inbox for open source";
const description =
  "Prioritize GitHub issues and pull requests, inspect the evidence and preview repository rules in Shadow Mode.";
export const metadata = {
  title: { absolute: title },
  description,
  metadataBase: new URL(process.env.FRONTEND_URL || "http://localhost:3000"),
  openGraph: {
    title,
    description,
    images: [
      {
        url: path.src,
        width: path.width,
        height: path.height,
        alt: "Scattered paper forms a staircase across a blue sky",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title,
    description,
    images: [path.src],
  },
};
