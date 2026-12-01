import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

import { SYSTEM_FIELD, withSystem } from "../../site/js/report-link.js";

const page = await readFile(
  new URL("../../site/index.html", import.meta.url),
  "utf8",
);

const bugForm = await readFile(
  new URL("../../.github/ISSUE_TEMPLATE/bug_report.yml", import.meta.url),
  "utf8",
);

// The shared form's ids (bench-setup's report shortcut): the link fills them.
const SHARED_FIELD_IDS = [
  "what-happened",
  "expected",
  "steps",
  "version",
  "system",
];

function reportHref() {
  const match = page.match(/<a id="report-bug-link" href="([^"]+)"/);
  assert.ok(match, "the footer has the Report a bug link");
  return match[1].replaceAll("&amp;", "&");
}

function formIds() {
  return [...bugForm.matchAll(/^\s*id:\s*([\w-]+)/gm)].map((m) => m[1]);
}

test("the Report a bug link opens this repository's bug form with the title prefix", () => {
  const url = new URL(reportHref());

  assert.equal(url.origin, "https://github.com");
  assert.equal(url.pathname, "/martonpaulo/country-badge/issues/new");
  assert.equal(url.searchParams.get("template"), "bug_report.yml");
  assert.equal(url.searchParams.get("title"), "Country Badge: ");
});

test("the bug form declares every shared field id", () => {
  const ids = formIds();

  for (const id of SHARED_FIELD_IDS) {
    assert.ok(ids.includes(id), `bug_report.yml declares ${id}`);
  }
});

test("withSystem fills the system field and keeps the rest", () => {
  const system = "Mozilla/5.0 (Macintosh) Firefox/141.0";
  const url = new URL(withSystem(reportHref(), system));

  assert.equal(url.searchParams.get(SYSTEM_FIELD), system);
  assert.equal(url.searchParams.get("template"), "bug_report.yml");
  assert.equal(url.searchParams.get("title"), "Country Badge: ");
  assert.ok(formIds().includes(SYSTEM_FIELD));
});

test("withSystem leaves the link unchanged without a system", () => {
  const href = reportHref();

  assert.equal(withSystem(href, ""), new URL(href).href);
  assert.equal(withSystem(href, undefined), new URL(href).href);
});
