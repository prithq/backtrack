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
  assert(root.status === 200, `/ expected 200, got ${root.status}`);
  const landing = await root.text();
  assert(landing.includes("Less maintenance."), "/ did not render the landing page");
  assert(landing.includes('href="/sign-in"'), "/ has no sign-in link");

  for (const path of [
    "/harbor-labs",
    "/harbor-labs/inbox",
    "/harbor-labs/repositories/core/policy",
    "/does-not-exist"
  ]) {
    const response = await fetch(base + path, { redirect: "manual" });
    assert(response.status === 307, `${path} expected 307, got ${response.status}`);
    const location = response.headers.get("location");
    assert(
      location && new URL(location, base).href === new URL("/sign-in", base).href,
      `${path} did not redirect to sign-in (${location})`
    );
  }

  console.log("route smoke passed");
};

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
