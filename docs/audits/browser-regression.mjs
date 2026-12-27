import assert from "node:assert/strict";

// Run with Playwright pages from the disposable browser fixture in the audit.
// The caller supplies the browser and session. Never persist cookies in Git.
const origin = "http://127.0.0.1:3395";

export async function verifyPublicPage(page) {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(origin);
  const menu = page.getByRole("button", { name: "Navigation menu" });
  await menu.click();
  assert.equal(await menu.getAttribute("aria-expanded"), "true");
  await page.keyboard.press("Escape");
  assert.equal(await menu.getAttribute("aria-expanded"), "false");
  assert.ok(await menu.evaluate((node) => node === node.ownerDocument.activeElement));
  const step = page.getByRole("button", { name: /See what needs attention/ });
  await step.focus();
  await step.press("Enter");
  await page.getByText("Example / Inbox · orchard/core", { exact: true }).waitFor();
  await page.locator("#faq summary").last().click();
  assert.ok(await page.locator("#faq details").last().evaluate((node) => node.open));
}

export async function verifyWorkspace(page) {
  const workspace = origin + "/audit-lab";
  await page.setViewportSize({ width: 1440, height: 940 });
  await page.goto(workspace + "/repositories/core/policy");
  const active = page.locator("nav.overflow-x-auto a[aria-current=page]");
  await active.waitFor();
  for (const width of [1920, 1440, 1280, 1024, 768, 390, 320]) {
    await page.setViewportSize({ width, height: 844 });
    await page.waitForFunction(() => {
      const link = globalThis.document.querySelector("nav.overflow-x-auto a[aria-current=page]");
      const bounds = link?.closest("nav")?.getBoundingClientRect();
      const tab = link?.getBoundingClientRect();
      return bounds && tab && tab.left >= bounds.left && tab.right <= bounds.right;
    });
    assert.equal(await page.evaluate(() => globalThis.document.documentElement.scrollWidth), width);
  }
  for (const path of ["/actions/missing", "/repositories/missing"]) {
    await page.goto(workspace + path);
    await page.getByRole("heading", { name: "Page not found", exact: true }).waitFor();
  }
  await page.goto(workspace + "/notifications");
  const mark = page.getByRole("button", { name: "Mark as read: Audit regression probe", exact: true });
  await mark.click();
  await mark.waitFor({ state: "detached" });
  await page.reload();
  await page.getByText("Audit regression probe", { exact: true }).waitFor();
  assert.equal(await mark.count(), 0);
}
