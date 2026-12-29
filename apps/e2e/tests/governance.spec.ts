import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { request, type Page } from "@playwright/test";
import {
  DEMO_PERSONAS,
  HEADERS,
  twoStepRoutes,
  type AuditEventView,
  type CopyRoleBody,
} from "@orderpilot/shared";
import {
  BASE_URL,
  apiUrl,
  callAs,
  checkPage,
  expect,
  expectNoButton,
  expectRefused,
  holdButton,
  signInAs,
  test,
} from "../src/index.js";
import { ORIGIN, SESSION_DIR } from "../src/env.js";
import { csrfToken, demoSignIn, sessionFor } from "../src/session.js";
import { codeAt, stepOf } from "../src/totp.js";

// The pattern every CRUD spec follows (CONTRIBUTING.md, "End-to-end tests"):
// an allowed role sees the action, and a role without the permission sees no
// button and is refused by the server. The matrix is the first screen with an
// action one role holds and another can read without.

const copy = {
  fromRole: "SUPPORT",
  toRole: "LOGISTICS",
} satisfies CopyRoleBody;

/**
 * How far apart the marks of the System admin's column stand, in pixels: the
 * first `mark` of each of its cells that has one.
 */
async function spreadOf(page: Page, mark: string): Promise<number> {
  const cells = page.locator("main tbody td:nth-child(2)");
  // One lock of each kind: what is always held, and what never is.
  for (const kind of [/^Cannot be revoked/, /^Cannot be granted/]) {
    await expect(cells.getByRole("img", { name: kind }).first()).toBeVisible();
  }
  const middles = await cells.evaluateAll(
    (all, wanted) =>
      all.flatMap((cell) => {
        const box = cell.querySelector(wanted)?.getBoundingClientRect();
        return box ? [box.x + box.width / 2] : [];
      }),
    mark,
  );
  expect(middles.length).toBeGreaterThan(2);
  return Math.max(...middles) - Math.min(...middles);
}

test.describe("Governance: the role and permission matrix", () => {
  test("the system admin can copy a role", async ({ page }) => {
    await signInAs(page, "SYSTEM_ADMIN", { by: "password" });
    await page.goto("/governance");
    await expect(
      page.getByRole("button", { name: "Copy a role" }),
    ).toBeVisible();
  });

  test("an auditor reads the matrix, sees no copy button, and is refused", async ({
    page,
  }) => {
    await signInAs(page, "AUDITOR");
    await page.goto("/governance");
    await expect(
      page.getByRole("heading", { name: "Role and permission matrix" }),
    ).toBeVisible();
    await expectNoButton(page, "Copy a role");
    await expectRefused("AUDITOR", "POST", "/governance/matrix/copy", copy);
  });

  // Anybody may take a demo sign-in, so it sees the roles and changes nothing.
  test("a demo sign-in as the system admin sees the matrix, is told why it changes nothing, and is refused", async ({
    page,
  }) => {
    await signInAs(page, "SYSTEM_ADMIN");
    await page.goto("/governance");
    await expect(
      page.getByText(
        "View only: a demo sign-in cannot change roles and permissions.",
      ),
    ).toBeVisible();
    await expectNoButton(page, "Copy a role");
    const cells = page.locator("main tbody").getByRole("cell");
    expect(await cells.filter({ hasText: "Yes" }).count()).toBeGreaterThan(0);
    await expect(page.locator("main").getByRole("switch")).toHaveCount(0);
    await checkPage(page);
    await expectRefused(
      "SYSTEM_ADMIN",
      "POST",
      "/governance/matrix/copy",
      copy,
    );

    // The same call twice, for a cell that holds this value already, so that
    // nothing changes for the specs beside this one: only the sign-in differs.
    const cell = "/governance/matrix/LOGISTICS/permissions/orders.read";
    const body = { granted: true };
    const traceId = await expectRefused("SYSTEM_ADMIN", "PUT", cell, body);
    const byPassword = await sessionFor("SYSTEM_ADMIN", "password");
    const allowed = await callAs("SYSTEM_ADMIN", "PUT", cell, body, byPassword);
    expect(allowed.status).toBe(200);

    await signInAs(page, "AUDITOR");
    await page.goto(`/audit?q=${traceId}`);
    await page.getByRole("button", { name: /^Details of event/ }).click();
    const details = page.getByRole("dialog");
    await expect(details).toContainText("auth.permission.refused");
    await expect(details).toContainText(
      "a demo sign-in never holds this permission",
    );
  });

  test("a padlock leaves the marks of its column in one line, for whoever reads and for whoever changes", async ({
    page,
  }) => {
    await signInAs(page, "SYSTEM_ADMIN");
    await page.goto("/governance");
    // A tick with a lock beside it, a tick alone, and a lock alone.
    expect(await spreadOf(page, "svg")).toBeLessThan(1);

    await signInAs(page, "SYSTEM_ADMIN", { by: "password" });
    await page.goto("/governance");
    expect(await spreadOf(page, '[role="switch"]')).toBeLessThan(1);
  });
});

test.describe("E2E #3: a direct call without the right", () => {
  test("a script is refused with a trace id, and the refusal shows in the audit viewer", async ({
    page,
  }) => {
    const traceId = await expectRefused(
      "WAREHOUSE",
      "POST",
      "/workflows/sprs/SPR-20261101-0001/approve",
      { comment: "Sent by a script, not through the app." },
    );
    expect(traceId).toMatch(/^e2e-/);

    await signInAs(page, "AUDITOR");
    // A refusal's record is its route pattern, so a filter finds the route,
    // and the trace id proves the row is this call's.
    const view = new URLSearchParams({
      entity: "ApiRoute",
      id: "POST /api/v1/workflows/sprs/:recordNo/approve",
      role: "WAREHOUSE",
      refusals: "1",
    });
    await page.goto(`/audit?${view.toString()}`);
    await checkPage(page);

    // Newest first, so the first row is the refusal just made.
    await page
      .getByRole("button", { name: /^Details of event/ })
      .first()
      .click();
    const details = page.getByRole("dialog");
    await expect(details).toContainText(traceId);
    await expect(details).toContainText("auth.permission.refused");
  });
});

test.describe("F-9: a refusal read in the audit viewer", () => {
  // The criterion asks for an auditor who sees a masked value. Every masking
  // rule for audit events once showed its field to the auditor only (ADR
  // 0064). ADR 0058 step 4 shows it to the system admin as well (decision 2),
  // so both roles that sign in here read the reason in full, and its step 5
  // stops signing in as the auditor. The masked side is checked in the API
  // integration tests instead (apps/api/test/http/audit-viewer.test.ts, "a
  // role that may read the trail but is not an unmasked reader"): they give
  // Warehouse audit.read for that block only, and those files run one after
  // another. A grant made here could reach the specs that run beside it.
  // Warehouse never holds approvals.decide, so this call can never reject a
  // real SPR. The reject route keeps it apart from E2E #3's approve route,
  // which runs at the same time.
  const route = "POST /api/v1/workflows/sprs/:recordNo/reject";
  const isOneEvent = (url: string) =>
    /\/api\/v1\/audit\/events\/[0-9a-f-]{36}$/.test(new URL(url).pathname);

  test("filtered to refusals, the reason is shown in full to the system admin and to the auditor", async ({
    page,
  }) => {
    const traceId = await expectRefused(
      "WAREHOUSE",
      "POST",
      "/workflows/sprs/SPR-20261101-0001/reject",
      { comment: "Sent by a script, not through the app." },
    );
    const api = await request.newContext({
      baseURL: BASE_URL,
      storageState: await sessionFor("WAREHOUSE"),
    });
    const me = (await (await api.get(apiUrl("/auth/me"))).json()) as {
      data: { user: { displayName: string } };
    };
    await api.dispose();
    const warehouse = me.data.user.displayName;

    // The system admin filters with the pickers, by name and by action.
    await signInAs(page, "SYSTEM_ADMIN");
    await page.goto(
      `/audit?${new URLSearchParams({ entity: "ApiRoute", id: route }).toString()}`,
    );
    await page.getByRole("switch", { name: "Refusals only" }).click();
    await page.getByRole("combobox", { name: "Action" }).click();
    await page
      .getByRole("option", { name: "auth.permission.refused", exact: true })
      .click();
    await page.getByRole("combobox", { name: "Person" }).click();
    await page.getByRole("option", { name: warehouse, exact: true }).click();
    await expect(page).toHaveURL(/refusals=1/);

    const adminRead = page.waitForResponse((res) => isOneEvent(res.url()));
    await page
      .getByRole("button", { name: /^Details of event/ })
      .first()
      .click();
    const details = page.getByRole("dialog");
    await expect(details).toContainText(traceId);
    const admin = (await (await adminRead).json()) as { data: AuditEventView };
    expect(admin.data.traceId).toBe(traceId);
    const adminReason = admin.data.changes.find((c) => c.field === "reason");
    expect(adminReason).toMatchObject({ masked: false });
    const shown = adminReason?.after ?? "";
    expect(shown.length).toBeGreaterThan(0);
    await expect(details).toContainText(shown);
    await checkPage(page);
    const view = page.url();

    // The auditor opens the same view and the same event, and reads the
    // same reason.
    await page.context().clearCookies();
    await signInAs(page, "AUDITOR");
    const auditorRead = page.waitForResponse((res) => isOneEvent(res.url()));
    await page.goto(view);
    const auditor = (await (await auditorRead).json()) as {
      data: AuditEventView;
    };
    expect(
      auditor.data.changes.find((c) => c.field === "reason"),
    ).toMatchObject({ masked: false, after: shown });
    await expect(page.getByRole("dialog")).toContainText(shown);
  });
});

test.describe("The audit log at the demo's screen width", () => {
  // Refusals carry the longest records (a route pattern), so they are the
  // widest view. At 1440 px the table must fit its card, so Details is in
  // view without scrolling sideways.
  test("fits its card at 1440 px, with Details in view", async ({ page }) => {
    await signInAs(page, "AUDITOR");
    await page.goto("/audit?refusals=1");
    // #276 asks for this with the side panel open, as it is by default.
    await expect(page.locator("[data-collapsed]")).toHaveAttribute(
      "data-collapsed",
      "false",
    );
    const details = page
      .getByRole("button", { name: /^Details of event/ })
      .first();
    await expect(details).toBeVisible();
    const fit = await page.locator("main table").evaluate((table) => ({
      scroll: table.parentElement?.scrollWidth ?? Infinity,
      client: table.parentElement?.clientWidth ?? 0,
    }));
    expect(fit.scroll).toBeLessThanOrEqual(fit.client);
    const button = await details.boundingBox();
    const card = await page
      .locator("main table")
      .evaluate((table) => table.parentElement?.getBoundingClientRect().right);
    expect((button?.x ?? 0) + (button?.width ?? 0)).toBeLessThanOrEqual(
      card ?? 0,
    );
  });
});

test.describe("The Refusals tab on a phone (#276)", () => {
  test("fits 390 px: its main panel does not scroll sideways", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await signInAs(page, "SYSTEM_ADMIN");
    await page.goto("/governance?tab=refusals");
    await expect(page.getByText(/"code": "FORBIDDEN"/)).toBeVisible();
    // The shell scrolls inside its main panel, so the document's own width
    // says nothing here: checkPage measures only the document. Measure the
    // panel itself.
    const fit = await page.locator("main").evaluate((main) => ({
      scroll: main.scrollWidth,
      client: main.clientWidth,
    }));
    expect(fit.scroll).toBeLessThanOrEqual(fit.client);
  });
});

// Reset two-step on the Users tab (#388). The person is Logistics, turned on
// through its own demo session. A demo sign-in never asks for a code and
// turning two-step on ends no demo session, so specs running beside this one
// are not touched. It stops at Cancel: a real reset would end every session of
// Logistics, the demo ones other specs hold included, so the reset itself is
// left to the API and component tests. What it needs to undo its work is
// written to a git-ignored file at once, so a killed run is undone next time.
test.describe("Reset two-step on the Users tab (#388)", () => {
  const stateFile = path.join(SESSION_DIR, "reset-two-step-state.json");
  interface ResetState {
    setupKey: string;
    recoveryCodes?: string[];
  }
  type Call = (
    route: string,
    method: "GET" | "POST",
    data?: unknown,
  ) => Promise<{ status: number; body: unknown }>;

  async function asLogistics<T>(use: (call: Call) => Promise<T>): Promise<T> {
    const api = await request.newContext({ baseURL: BASE_URL });
    try {
      await demoSignIn(api, "LOGISTICS");
      const token = csrfToken(await api.storageState());
      return await use(async (route, method, data) => {
        const res = await api.fetch(apiUrl(route), {
          method,
          ...(data === undefined ? {} : { data }),
          headers: { Origin: ORIGIN, [HEADERS.csrf]: token },
        });
        return { status: res.status(), body: await res.json() };
      });
    } finally {
      await api.dispose();
    }
  }

  async function saveState(state: ResetState): Promise<void> {
    await mkdir(SESSION_DIR, { recursive: true });
    const partial = `${stateFile}.${String(process.pid)}.tmp`;
    await writeFile(partial, JSON.stringify(state));
    await rename(partial, stateFile);
  }

  /** Turns Logistics' two-step off from what the file holds, if it is on. */
  async function undo(): Promise<void> {
    let state: ResetState;
    try {
      state = JSON.parse(await readFile(stateFile, "utf8")) as ResetState;
    } catch {
      return;
    }
    await asLogistics(async (call) => {
      const status = await call(twoStepRoutes.status.path, "GET");
      const data = (status.body as { data?: { state?: string } }).data;
      if (data?.state === "on") {
        const [recovery] = state.recoveryCodes ?? [];
        const tries =
          recovery === undefined
            ? [0, 1, -1].map((offset) => ({
                code: codeAt(state.setupKey, stepOf(new Date()) + offset),
              }))
            : [{ recoveryCode: recovery }];
        let off = false;
        for (const proof of tries) {
          const done = await call(twoStepRoutes.disable.path, "POST", proof);
          if (done.status === 200) {
            off = true;
            break;
          }
        }
        if (!off) {
          throw new Error(
            "Two-step is still on for Logistics: reset the database, or reset it as the System admin.",
          );
        }
      }
    });
    await rm(stateFile, { force: true });
  }

  test.beforeAll(undo);

  test("the System admin sees Reset two-step on Logistics' row, reads what it does, and cancels", async ({
    page,
  }) => {
    try {
      await asLogistics(async (call) => {
        const setup = await call(twoStepRoutes.setup.path, "POST", {});
        expect(setup.status).toBe(200);
        const { setupKey } = (setup.body as { data: { setupKey: string } })
          .data;
        await saveState({ setupKey });
        const enabled = await call(twoStepRoutes.enable.path, "POST", {
          code: codeAt(setupKey, stepOf(new Date())),
        });
        expect(enabled.status).toBe(200);
        const { recoveryCodes } = (
          enabled.body as { data: { recoveryCodes: string[] } }
        ).data;
        await saveState({ setupKey, recoveryCodes });
      });

      const name = DEMO_PERSONAS.LOGISTICS;
      await signInAs(page, "SYSTEM_ADMIN");
      await page.goto("/governance?tab=users");
      const open = page.getByRole("button", {
        name: `Reset two-step for ${name}`,
      });
      await expect(open).toBeVisible();
      // Not on the admin's own row: only someone else can be reset.
      await expect(
        page.getByRole("button", {
          name: `Reset two-step for ${DEMO_PERSONAS.SYSTEM_ADMIN}`,
        }),
      ).toHaveCount(0);
      await checkPage(page);

      await open.click();
      const dialog = page.getByRole("dialog");
      await expect(dialog).toContainText(
        `${name} will sign in with their password alone until they turn two-step on again.`,
      );
      await expect(dialog).toContainText("Every session of theirs ends now.");
      const cancel = dialog.getByRole("button", { name: "Cancel" });
      await expect(cancel).toBeFocused();
      // One press resets nothing: it asks for another.
      const confirm = await holdButton(dialog, "Hold to reset two-step");
      await confirm.click();
      await expect(confirm).toHaveAccessibleName("Press again to confirm");
      await cancel.click();
      await expect(dialog).toHaveCount(0);

      // Cancel sent nothing: Logistics still has two-step on.
      await asLogistics(async (call) => {
        const status = await call(twoStepRoutes.status.path, "GET");
        expect((status.body as { data: { state: string } }).data.state).toBe(
          "on",
        );
      });
    } finally {
      await undo();
    }
  });
});
