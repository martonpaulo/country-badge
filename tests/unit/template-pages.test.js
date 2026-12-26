import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const read = (path) =>
  readFile(new URL(`../../site/${path}`, import.meta.url), "utf8");

const product = JSON.parse(
  await readFile(new URL("../../product.json", import.meta.url), "utf8"),
);

test("security.txt has Contact, Policy and an Expires date still ahead", async () => {
  const text = await read(".well-known/security.txt");
  const field = (name) => text.match(new RegExp(`^${name}: (.+)$`, "m"))?.[1];

  assert.equal(field("Contact"), `mailto:${product.privacy.contact}`);
  assert.match(field("Policy"), /^https:\/\//);
  assert.ok(Date.parse(field("Expires")) > Date.now(), "security.txt expired");
});

test("the template pages carry the kit's title form and robots rule", async () => {
  const pages = [
    ["404.html", "Page not found | Country Badge", true],
    ["410.html", "This page was removed | Country Badge", true],
    ["privacy/index.html", "Privacy policy | Country Badge", false],
  ];
  for (const [path, title, noindex] of pages) {
    const html = await read(path);
    assert.match(
      html,
      new RegExp(`<title>${title.replace("|", "\\|")}</title>`),
    );
    assert.equal(
      html.includes('<meta name="robots" content="noindex">'),
      noindex,
      path,
    );
  }
});

test("the privacy page shows the contact product.json records", async () => {
  const html = await read("privacy/index.html");
  assert.ok(html.includes(`mailto:${product.privacy.contact}`));
  assert.ok(html.includes(product.privacy.summary));
});

test("every path product.json lists is in site/ or written at deploy", async () => {
  const atDeploy = new Set(["/build.txt"]);
  for (const path of product.paths.filter((p) => !atDeploy.has(p))) {
    const file = path.endsWith("/")
      ? `${path.slice(1)}index.html`
      : path.slice(1);
    await assert.doesNotReject(read(file), path);
  }
});
