import { test, expect, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

const VIEWPORTS = [
  { name: "mobile", width: 375, height: 812 },
  { name: "desktop", width: 1280, height: 800 },
] as const;

const AUDITED_ROUTES = [
  { path: "/", label: "Maker Home" },
  { path: "/get-bent", label: "Flagship Drop (/get-bent)" },
  { path: "/forge-collective", label: "Brand Storefront (/forge-collective)" },
  { path: "/vendor", label: "Vendor Dashboard" },
  { path: "/vendor/inventory", label: "Vendor Inventory & NFC" },
  { path: "/vendor/schedule", label: "Vendor Drop Schedule" },
  { path: "/vendor/holds", label: "Vendor Cart Holds" },
  { path: "/vendor/pos", label: "Vendor POS Terminal" },
  { path: "/vendor/installations", label: "Vendor Booth Installations" },
] as const;

async function assertNoHorizontalOverflow(page: Page, contextLabel: string) {
  const metrics = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
  expect(
    metrics.scrollWidth,
    `Horizontal overflow on ${contextLabel}: scrollWidth=${metrics.scrollWidth} > innerWidth=${metrics.innerWidth}`,
  ).toBeLessThanOrEqual(metrics.innerWidth + 1);
}

async function assertAxeClean(page: Page, contextLabel: string) {
  const results = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
    .analyze();

  const blocking = results.violations.filter(
    (v) => v.impact === "critical" || v.impact === "serious",
  );

  if (blocking.length > 0) {
    const formatted = blocking
      .map(
        (v) =>
          `[${v.impact}] ${v.id}: ${v.help} (${v.nodes.length} nodes: ${v.nodes
            .slice(0, 2)
            .map((n) => n.target.join(" "))
            .join(", ")})`,
      )
      .join("\n");
    expect(
      blocking.length,
      `WCAG 2.1 AA violations on ${contextLabel}:\n${formatted}`,
    ).toBe(0);
  }
}

async function assertDialogContainedAndDismissible(page: Page, label: string) {
  const dialog = page.getByRole("dialog").first();
  await expect(dialog, `${label}: expected visible dialog`).toBeVisible();
  await expect(dialog, `${label}: expected aria-modal="true"`).toHaveAttribute(
    "aria-modal",
    "true",
  );

  const box = await dialog.boundingBox();
  const viewport = page.viewportSize();
  expect(box, `${label}: dialog boundingBox missing`).not.toBeNull();
  if (box && viewport) {
    expect(
      box.width,
      `${label}: dialog width ${box.width} exceeds viewport ${viewport.width}`,
    ).toBeLessThanOrEqual(viewport.width + 1);
    expect(
      box.height,
      `${label}: dialog height ${box.height} exceeds viewport ${viewport.height}`,
    ).toBeLessThanOrEqual(viewport.height + 1);
  }

  await page.waitForTimeout(300);
  await expect
    .poll(
      () =>
        dialog.evaluate(
          (el) => el === document.activeElement || el.contains(document.activeElement),
        ),
      { message: `${label}: focus must move inside open dialog` },
    )
    .toBe(true);
  await assertAxeClean(page, `${label} (open dialog)`);

  await page.keyboard.press("Escape");
  await expect(dialog, `${label}: Escape key must close dialog`).toBeHidden();
}

test.describe("Makerverse UI DoD Audit Suite (dod:ui)", () => {
  for (const vp of VIEWPORTS) {
    test.describe(`Viewport: ${vp.name} (${vp.width}x${vp.height})`, () => {
      test.use({ viewport: { width: vp.width, height: vp.height } });

      for (const route of AUDITED_ROUTES) {
        test(`${route.label} passes WCAG 2.1 AA & layout containment`, async ({ page }) => {
          const pageErrors: string[] = [];
          page.on("pageerror", (err) => pageErrors.push(err.message));

          const response = await page.goto(route.path, { waitUntil: "load" });
          expect(response?.status() ?? 200).toBeLessThan(500);

          await expect(page.locator("main").first()).toBeVisible();
          // Allow Framer Motion entrance transitions to reach full opacity before measuring contrast
          await page.waitForTimeout(450);
          await assertNoHorizontalOverflow(page, `${route.path} [${vp.name}]`);
          await assertAxeClean(page, `${route.path} [${vp.name}]`);
          expect(pageErrors, `Uncaught page errors on ${route.path}`).toEqual([]);
        });
      }
    });
  }

  for (const vp of VIEWPORTS) {
    test(`Canopy UI modals & drawers enforce dialog semantics, containment, and Escape dismissal (${vp.name})`, async ({
      page,
    }) => {
      await page.setViewportSize({ width: vp.width, height: vp.height });

      // 1. FoundingMakerModal on /
      await page.goto("/", { waitUntil: "load" });
      await page.waitForTimeout(250);
      await page.getByRole("button", { name: /Claim a Founding Maker Shop/i }).click();
      await assertDialogContainedAndDismissible(page, `FoundingMakerModal [${vp.name}]`);

      // 2. LedgerAuditModal, VersionReleaseBadge Modal & HardwareInspectionModal on /forge-collective
      await page.goto("/forge-collective", { waitUntil: "load" });
      await page.waitForTimeout(250);
      await page.getByRole("button", { name: /Audit Contract/i }).click();
      await assertDialogContainedAndDismissible(page, `LedgerAuditModal [${vp.name}]`);

      await page.getByRole("button", { name: /SDK v0\.1\.0/i }).first().click();
      await assertDialogContainedAndDismissible(page, `VersionReleaseBadgeModal [${vp.name}]`);

      const inspectBtn = page.getByRole("button", { name: /Inspect DNA/i }).first();
      if ((await inspectBtn.count()) > 0) {
        await inspectBtn.click();
        await assertDialogContainedAndDismissible(page, `HardwareInspectionModal [${vp.name}]`);
      }

      // 3. ProductRegistrationDrawer & DataTable on /vendor/inventory
      await page.goto("/vendor/inventory", { waitUntil: "load" });
      await page.waitForTimeout(250);
      await expect(page.getByTestId("sku-matrix-table")).toBeVisible();
      await page.getByRole("button", { name: /Register Product/i }).click();
      await assertDialogContainedAndDismissible(page, `ProductRegistrationDrawer [${vp.name}]`);

      // 4. QuickScheduleModal on /vendor/schedule
      await page.goto("/vendor/schedule", { waitUntil: "load" });
      await page.waitForTimeout(250);
      await page.getByRole("button", { name: /Schedule Drop/i }).click();
      await assertDialogContainedAndDismissible(page, `QuickScheduleModal [${vp.name}]`);
    });
  }
});
