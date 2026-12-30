// #705: breaks for the browser tests and the walks of the help guide whose role changed. Three builds, so that no break hides another.
import { readFileSync, writeFileSync } from "node:fs";
const variant = process.argv[2] ?? "";
const WORDS = "apps/web/src/locales/en/";
function rename(file, key, was, now) {
  const at = WORDS + file;
  const all = JSON.parse(readFileSync(at, "utf8"));
  const steps = key.split(".");
  const last = steps.pop();
  const part = steps.reduce((one, step) => one[step], all);
  if (part[last] !== was)
    throw new Error(`${file} ${key} is ${JSON.stringify(part[last])}`);
  part[last] = now;
  writeFileSync(at, `${JSON.stringify(all, null, 2)}\n`);
  console.log("renamed", file, key);
}
function edit(file, was, now) {
  const text = readFileSync(file, "utf8");
  if (text.split(was).length !== 2)
    throw new Error(
      `${file}: ${text.split(was).length - 1} times: ${was.slice(0, 80)}`,
    );
  writeFileSync(file, text.split(was).join(now));
  console.log("broken", file);
}
if (variant === "broken-words") {
  rename("audit.json", "filters.actor", "Person", "Somebody"); // audit-log
  rename("audit.json", "filters.refusals", "Refusals only", "Only refusals"); // refusals
  rename("audit.json", "chain.check", "Check the chain", "Check the trail"); // audit-chain
  rename(
    "monitoring.json",
    "aiUsage.byFeature.title",
    "Cost per feature",
    "Cost of each feature",
  ); // ai-cost
  rename("governance.json", "tabs.ai", "Data sent to AI", "What the AI gets"); // ai-data
  rename("governance.json", "ai.title", "Data sent to AI", "What the AI gets");
  rename("settings.json", "account.access.all", "The full list", "All of it"); // my-access
  rename("settings.json", "account.twoStep.turnOn", "Turn on", "Switch on"); // two-step-on
  rename("common.json", "shell.search", "Search or jump to", "Find or jump to"); // find-record
  rename("directions-orders.json", "columns.heldAt", "Held at", "Waiting at"); // order-progress
  rename("directions-orders.json", "columns.stage", "Stage", "Step");
  rename("directions-orders.json", "filters.overdue", "Past due", "Late"); // late-orders
  rename("directions-orders.json", "peek.open", "Open order", "Open it"); // order-panel
  rename("insights.json", "kpi.tableToggle", "Show as a table", "As a table"); // kpis
  rename("directions-spark.json", "recent.title", "Recent", "Earlier"); // spark-conversations
  rename(
    "directions-spark.json",
    "answer.guide",
    "From the help guide",
    "Out of the help guide",
  ); // spark-sources
  rename(
    "directions-orders.json",
    "order.versions.view",
    "View lines",
    "See lines",
  ); // po-versions
}
if (variant === "broken-rules") {
  edit(
    "apps/web/src/app/gallery/useDocumentActions.ts",
    `      kind: "approve",\n      permission: "approvals.decide",`,
    `      kind: "approve",\n      permission: "orders.read",`,
  ); // document-form
  edit(
    "apps/web/src/features/audit/AuditPage.tsx",
    `        meta={<DemoBadge kind="synthetic" />}\n`,
    "",
  ); // list-anatomy: the pill
  edit(
    "apps/web/src/features/audit/AuditPage.tsx",
    `import { DemoBadge, PageHeader } from`,
    `import { PageHeader } from`,
  );
  edit(
    "apps/web/src/features/audit/AuditPage.tsx",
    "      <ChainCheckCard />\n",
    "      <div style={{ marginTop: 40 }}>\n        <ChainCheckCard />\n      </div>\n",
  ); // page-rhythm
  edit(
    "apps/web/src/features/audit/AuditFilters.tsx",
    `          className="lp-more"\n`,
    `          className="lp-more"\n          style={{ height: 50 }}\n`,
  ); // list-anatomy: the tools
  edit(
    "apps/web/src/app/shell/useScrollerStop.ts",
    `overflows && !holdsTabStop(element) ? "0" : "-1"`,
    `overflows && holdsTabStop(element) ? "0" : "-1"`,
  ); // page-scroller
  edit(
    "apps/api/src/auth/two-step-sign-in.service.ts",
    `    if (state?.status !== "ACTIVE") return null;`,
    `    if (state?.status !== "ACTIVE" || req.method !== "GET") return null;`,
  ); // two-step
}
if (variant === "broken-fill") {
  edit(
    "apps/web/src/features/audit/AuditPage.tsx",
    `        waiting={total === "waiting" ? "total" : undefined}\n`,
    "",
  ); // page-fills
  rename("common.json", "shell.spark", "Spark", "Assistant"); // ask-spark, dictate
}
