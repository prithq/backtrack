import assert from "node:assert/strict";

// Pass an authenticated Playwright page on a workspace Inbox. No writes.
export async function checkPageSearch(page) {
  const opener = page.getByRole("button", { name: "Search pages", exact: true });
  const dialog = page.getByRole("dialog", { name: "Search pages" });
  const field = dialog.getByRole("textbox", { name: "Page name" });
  await opener.click();
  await field.fill("no such workspace page");
  await field.press("Enter");
  assert.ok(await dialog.isVisible());
  await field.fill("Projects");
  const target = await dialog.getByRole("link", { name: "Projects" }).getAttribute("href");
  assert.ok(target);
  await field.press("Enter");
  await page.waitForURL(new URL(target, page.url()).href);
  assert.equal(await dialog.isVisible(), false, "Enter reopened the search dialog");
  await opener.click();
  await field.press("Escape");
  await dialog.waitFor({ state: "hidden" });
  assert.ok(await opener.evaluate(button => button === button.ownerDocument.activeElement));
}
