import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import {
  GUANLAN_BRAND,
  renderGuanlanHomePage,
  renderGuanlanResultPage,
} from "../dist/brand.mjs";

test("approved brand assets are the single public build source", async () => {
  assert.equal(GUANLAN_BRAND.name, "观澜 Guanlan");
  assert.equal(GUANLAN_BRAND.tagline, "观世界 · 识时势");
  assert.equal(GUANLAN_BRAND.radius.lg, "8px");
  const home = renderGuanlanHomePage("https://guanlan.example");
  assert.match(home, /观澜 Guanlan/);
  assert.match(home, /观世界 · 识时势/);
  assert.match(home, /href="\/auth\/start"/);
  assert.match(home, /src="\/brand\/logo\/lockup-light-640\.webp"/);
  assert.match(home, /srcset="\/brand\/logo\/lockup-dark-640\.webp"/);
  assert.match(home, /content="https:\/\/guanlan\.example\/brand\/social\/og-1200x630\.png"/);
  assert.match(home, /href="\/favicon\.ico"/);
  assert.doesNotMatch(home, /href="\/brand"|<script\b|<svg\b/);
  for (const path of [...Object.values(GUANLAN_BRAND.assets), "/favicon.png", "/apple-touch-icon.png"]) {
    const source = await readFile("public" + path);
    assert.deepEqual(await readFile("dist/web" + path), source, path);
  }
  const icon = await readFile("dist/web" + GUANLAN_BRAND.assets.icon);
  assert.equal(icon.subarray(0, 8).toString("hex"), "89504e470d0a1a0a");
  assert.equal(icon.readUInt32BE(16), 120);
  assert.equal(icon.readUInt32BE(20), 120);
  assert.deepEqual(JSON.parse(await readFile("dist/web/brand/tokens.json", "utf8")), GUANLAN_BRAND);
  assert.deepEqual((await readdir("dist/web/brand")).sort(), ["icon", "logo", "social", "tokens.json"]);
});

test("OAuth result renderer escapes untrusted text and keeps the branded recovery path", () => {
  const html = renderGuanlanResultPage({
    kind: "error",
    title: '<img src=x onerror="boom">',
    message: "<script>boom()</script>",
    detail: 'bad"><svg onload=boom()>',
    actionHref: "/auth/start",
    actionLabel: "<b>retry</b>",
  });

  assert.equal(html.includes("<script>"), false);
  assert.equal(html.includes("<img src=x"), false);
  assert.equal(html.includes("<svg onload"), false);
  assert.match(html, /&lt;script&gt;boom\(\)&lt;\/script&gt;/);
  assert.match(html, /&lt;img src=x onerror=&quot;boom&quot;&gt;/);
  assert.match(html, /bad&quot;&gt;&lt;svg onload=boom\(\)&gt;/);
  assert.match(html, /href="\/auth\/start"/);
  assert.match(html, /&lt;b&gt;retry&lt;\/b&gt;/);
  assert.doesNotMatch(html, /href="\/brand"|<svg\b/);
  assert.match(html, /src="\/brand\/icon\/icon-120\.png"/);
});
