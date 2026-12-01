// Standalone read-only visual preview. Never run on the production Worker or use real credentials.
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { renderManagementPage } from "../dist/manage.mjs";
import { renderGuanlanHomePage } from "../dist/brand.mjs";

const base = {
  registered: true,
  lastStatus: "succeeded", lastError: null, lastCheckedAt: "2026-11-30T01:30:00Z",
  retryCount: 0, newsIngested24h: 25, accountIntervalHours: null, consumerIntervalHours: null,
  effectiveOrigin: null, effectiveIntervalHours: null, effectiveIntervalSource: null,
};
export const previewSnapshot = {
  accountId: "preview-account", consumerId: "preview-account",
  sources: [
    { ...base, sourceId: "preview-cf", label: "Cloudflare changelog RSS", url: "https://developers.cloudflare.com/changelog/rss/index.xml",
      accountIntervalHours: 2, effectiveOrigin: "account", effectiveIntervalHours: 2, effectiveIntervalSource: "account" },
    { ...base, sourceId: "preview-hn", label: "Hacker News RSS (5 items)", url: "https://hnrss.org/newest?count=5",
      accountIntervalHours: 4, consumerIntervalHours: 8, effectiveOrigin: "both", effectiveIntervalHours: 8, effectiveIntervalSource: "consumer",
      lastStatus: "failed", lastError: "feed_http_503", retryCount: 2, newsIngested24h: 0 },
    { ...base, sourceId: null, label: "Cloudflare status Atom", url: "https://www.cloudflarestatus.com/history.atom",
      registered: false,  lastStatus: null, lastCheckedAt: null, retryCount: null, newsIngested24h: null },
  ],
  interests: [{ kind: "keyword", value: "AI", origin: "account" }, { kind: "topic", value: "开源软件", origin: "account" }],
};

export function createPreviewServer() {
  return createServer(async (req, res) => {
    const path = new URL(req.url, "http://127.0.0.1").pathname;
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("X-Robots-Tag", "noindex, nofollow");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Content-Security-Policy", "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; connect-src 'self'; img-src 'self'; form-action 'none'; base-uri 'none'; frame-ancestors 'none'");
    if (req.method !== "GET") {
      res.writeHead(405, { "Content-Type": "application/json" }); res.end(JSON.stringify({error:"readonly_preview", message:"预览不允许写入。"})); return;
    }
    if (path === "/manage" || path === "/owner/login") {
      res.setHeader("Content-Type", "text/html; charset=utf-8"); res.end(renderManagementPage()); return;
    }
    if (path === "/owner/session") {
      res.setHeader("Content-Type", "application/json; charset=utf-8");
      res.setHeader("X-Guanlan-Preview", "readonly");
      res.end(JSON.stringify({mustChange:false})); return;
    }
    if (path === "/owner/application") {
      res.setHeader("Content-Type","application/json");res.end(JSON.stringify({name:"观澜 Guanlan",appId:"guanlan.tomz.io",origin:"https://guanlan.tomz.io",secret:{kind:"bootstrap",version:0,rotatedAt:null}}));return;
    }
    if (path === "/manage/data") {
      res.setHeader("Content-Type", "application/json; charset=utf-8");
      res.setHeader("X-Guanlan-Preview", "readonly");
      res.end(JSON.stringify({...previewSnapshot,role:"owner"})); return;
    }
    if (path === "/") {
      res.setHeader("Content-Type", "text/html; charset=utf-8");
      res.end(renderGuanlanHomePage().replace('href="/auth/start"', 'href="/manage"').replace("通过 Mira ID 连接观澜", "查看管理界面预览")); return;
    }
    // Preview only the real built public assets, never docs or source material.
    const brandAsset = /^(?:\/brand\/(?:icon\/icon-\d+\.(?:png|webp)|logo\/lockup-(?:light|dark)-\d+\.(?:png|webp)|social\/og-1200x630\.(?:png|webp)|tokens\.json)|\/favicon\.(?:ico|png)|\/apple-touch-icon\.png)$/.test(path);
    if (brandAsset || path === "/guanlan-assets/management.js" || path === "/guanlan-assets/management.css") {
      try {
        const bytes = await readFile(resolve("dist/web", path.slice(1)));
        const extension = path.split(".").at(-1);
        const types = {png:"image/png",webp:"image/webp",ico:"image/x-icon",json:"application/json; charset=utf-8",js:"text/javascript; charset=utf-8",css:"text/css; charset=utf-8"};
        res.setHeader("Content-Type", types[extension]); res.end(bytes); return;
      } catch {}
    }
    res.writeHead(404); res.end("Preview route not found");
  });
}
if (process.argv[1] && resolve(process.argv[1]) === resolve(new URL(import.meta.url).pathname)) {
  createPreviewServer().listen(Number(process.env.PORT ?? 18736), "127.0.0.1", () => console.log("Guanlan read-only preview listening"));
}
