import { setTimeout as delay } from "node:timers/promises";

/**
 * Route smoke check for the built frontend.
 *
 * This is intentionally dependency-free: it verifies the routes that do not
 * need a session, plus the redirect that protects the product. Authenticated
 * behaviour is covered by the API integration suite.
 */

const base = process.env.SMOKE_BASE_URL ?? "http://127.0.0.1:3000";

const waitFor = async (url, attempts = 40) => {
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    try {
      const response = await fetch(url, { redirect: "manual" });
      if (response.status < 500) return response;
    } catch {
      // Server still starting.
    }
    await delay(500);
  }
  throw new Error(`Timed out waiting for ${url}`);
};

const assert = (condition, message) => {
  if (!condition) throw new Error(message);
};

const main = async () => {
  const signIn = await waitFor(`${base}/sign-in`);
  assert(signIn.status === 200, `/sign-in returned ${signIn.status}`);
  const signInHtml = await signIn.text();
  assert(signInHtml.includes("Sign in to Backtrack"), "/sign-in did not render the form");

  const states = await fetch(`${base}/states`);
  assert(states.status === 200, `/states returned ${states.status}`);
  const statesHtml = await states.text();
  assert(statesHtml.includes("Interface states"), "/states did not render");

  const root = await fetch(`${base}/`, { redirect: "manual" });
  assert(root.status === 307, `/ expected 307, got ${root.status}`);
  assert(
    root.headers.get("location")?.endsWith("/sign-in"),
    `/ did not redirect to /sign-in (${root.headers.get("location")})`
  );

  const workspace = await fetch(`${base}/harbor-labs`, { redirect: "manual" });
  assert(
    workspace.status === 307,
    `/harbor-labs expected 307, got ${workspace.status}`
  );

  const inbox = await fetch(`${base}/harbor-labs/inbox`, { redirect: "manual" });
  assert(
    inbox.status === 307,
    `/harbor-labs/inbox should require a session (got ${inbox.status})`
  );

  const policy = await fetch(`${base}/harbor-labs/repositories/core/policy`, {
    redirect: "manual"
  });
  assert(
    policy.status === 307,
    `/harbor-labs/repositories/core/policy should require a session (got ${policy.status})`
  );

  const missing = await fetch(`${base}/does-not-exist`, { redirect: "manual" });
  assert(
    missing.status === 307,
    `/does-not-exist should require a session (got ${missing.status})`
  );

  console.log("route smoke passed");
};

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
