import { test } from "node:test";
import assert from "node:assert/strict";
import { chromium } from "@playwright/test";
import { createPreviewServer, previewSnapshot } from "../scripts/management-preview.mjs";
import { once } from "node:events";

test("real browser: independent tabs, client modal, keyboard, narrow screen, safe rendering and mutation feedback", async () => {
  const server = createPreviewServer().listen(0, "127.0.0.1");
  await once(server, "listening");
  const url = "http://127.0.0.1:" + server.address().port + "/manage";
  let browser;
  try {
    browser = await chromium.launch(process.env.GUANLAN_BROWSER_CHANNEL ? {channel:process.env.GUANLAN_BROWSER_CHANNEL} : {});
    const page = await browser.newPage({viewport:{width:390,height:844}});
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    page.on("console", message => { if (message.type() === "error" && /Content Security Policy/.test(message.text())) errors.push(message.text()); });
    let navigations = 0;
    page.on("framenavigated", frame => { if (frame === page.mainFrame()) navigations++; });
    await page.goto(url + "?tab=subscriptions&utm_source=chatgpt.com");
    await page.getByRole("button",{name:"编辑订阅"}).first().waitFor();
    const nav = page.getByRole("navigation",{name:"我的观澜"});
    assert.equal(await nav.evaluate(el=>getComputedStyle(el).flexDirection),"row");
    assert.ok((await nav.boundingBox()).y < (await page.locator(".workspace").boundingBox()).y);
    const sourceCards = page.locator(".source-list > article");
    assert.equal(await sourceCards.count(),2);
    assert.equal(await sourceCards.first().evaluate(el=>getComputedStyle(el).borderRadius),"8px");
    assert.equal(await sourceCards.first().evaluate(el=>getComputedStyle(el).borderTopWidth),"1px");
    assert.equal(await page.locator(".source-list").evaluate(el=>getComputedStyle(el).borderTopWidth),"0px");
    assert.equal(await page.locator(".manage-hero").count(),0);
    await page.evaluate(() => { window.__guanlanDocument = "original"; });
    const firstUrl = page.url();
    await page.getByRole("button",{name:"编辑订阅"}).first().click();
    const dialog = page.getByRole("dialog");
    await dialog.waitFor();
    assert.equal(await dialog.evaluate(el => getComputedStyle(el).borderRadius), "8px");
    assert.equal(await dialog.getByLabel("账户共享订阅偏好周期（小时）").evaluate(el => getComputedStyle(el).borderRadius), "4px");
    assert.equal(page.url(), firstUrl);
    assert.equal(await dialog.getByRole("button",{name:"保存"}).first().isDisabled(), true);
    assert.equal(await page.evaluate(() => window.__guanlanDocument), "original");
    const box = await dialog.boundingBox();
    assert.ok(box.x >= 0 && box.x+box.width <= 390 && box.y >= 0 && box.y+box.height <= 844);
    await page.keyboard.press("Escape");
    await dialog.waitFor({state:"hidden"});
    await page.waitForFunction(() => document.querySelector(".source-card .action-primary") === document.activeElement);
    await page.getByRole("navigation",{name:"我的观澜"}).getByRole("button",{name:"关注",exact:true}).click();
    await page.getByRole("region",{name:"关注",exact:true}).waitFor();
    assert.equal(await page.locator(".manage-hero").count(),0);
    assert.equal(await page.getByText("MY GUANLAN",{exact:true}).count(),0);
    assert.equal(await page.locator("article").count(),0);
    await page.getByRole("navigation",{name:"我的观澜"}).getByRole("button",{name:"发现",exact:true}).click();
    await page.getByText("Cloudflare status Atom",{exact:true}).waitFor();
    assert.equal(await page.getByText("Hacker News RSS (5 items)",{exact:true}).count(),0);
    assert.equal(await page.evaluate(() => window.__guanlanDocument), "original");
    await page.getByRole("navigation",{name:"我的观澜"}).getByRole("button",{name:"订阅",exact:true}).click();
    await page.getByRole("button",{name:"采集详情"}).last().click();
    await dialog.getByText("feed_http_503",{exact:true}).waitFor();
    await dialog.getByRole("button",{name:"关闭",exact:true}).click();
    await dialog.waitFor({state:"hidden"});
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth),true);

    // Mock only the HTTP boundary for mutation UI; the real workerd/D1 suite proves backend behavior.
    const data = structuredClone(previewSnapshot);
    data.sources[0].label = '<img src=x onerror="alert(1)">';
    let fail = true;
    await page.route("**/manage/data", route => route.fulfill({json:data}));
    await page.route("**/manage/subscriptions", async route => {
      const payload = new URLSearchParams(route.request().postData());
      assert.equal(payload.get("level"),"account");
      assert.equal(payload.get("sourceId"),"preview-cf");
      assert.equal(payload.has("accountId"),false);
      if (fail) return route.fulfill({status:503,json:{error:"storage_failure",message:"写入失败"}});
      data.sources[0].accountIntervalHours=6;
      data.sources[0].effectiveIntervalHours=6;
      return route.fulfill({json:{notice:"updated"}});
    });
    await page.reload();
    await page.getByText(data.sources[0].label,{exact:true}).waitFor();
    assert.equal(await page.locator('img[src=x]').count(),0);
    await page.getByRole("button",{name:"编辑订阅"}).first().click();
    await dialog.getByLabel("账户共享订阅偏好周期（小时）").fill("6");
    await dialog.getByRole("button",{name:"保存",exact:true}).first().click();
    await dialog.getByRole("alert").getByText("写入失败").waitFor();
    fail=false;
    await dialog.getByRole("button",{name:"保存",exact:true}).first().click();
    await dialog.waitFor({state:"hidden"});
    await page.getByText("订阅已保存。",{exact:true}).waitFor();
    await page.getByText("账户 · 偏好 6 小时",{exact:false}).waitFor();
    assert.deepEqual(errors,[]);
    await page.setViewportSize({width:1280,height:800});
    assert.equal(await nav.evaluate(el=>getComputedStyle(el).flexDirection),"column");
    const navBox=await nav.boundingBox(), workspaceBox=await page.locator(".workspace").boundingBox();
    assert.ok(navBox.x+navBox.width<=workspaceBox.x);
    assert.ok(Math.abs(navBox.y-workspaceBox.y)<=1);
    const headerBox=await page.locator(".manage-top").boundingBox();
    assert.ok(Math.abs(headerBox.x+headerBox.width-workspaceBox.x-workspaceBox.width)<=1);
    const navLabels=["发现","关注","账号","订阅"];
    for(const label of navLabels){
      await nav.getByRole("button",{name:label,exact:true}).click();
      const panel=page.getByRole("region",{name:label,exact:true});
      await panel.waitFor();
      const bounds=await panel.boundingBox();
      assert.ok(Math.abs(bounds.x-workspaceBox.x)<=1);
      assert.ok(Math.abs(bounds.width-workspaceBox.width)<=1);
    }
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth),true);
    await page.getByRole("button",{name:"编辑订阅"}).first().click();
    await dialog.waitFor();
    const desktop = await dialog.boundingBox();
    assert.ok(desktop.width<=520 && desktop.x>0);
  } finally {
    await browser?.close();
    server.close();
  }
});


test("Owner application information uses an independent tab, flat credential fields and real dialog; ordinary users have no entry", async () => {
  const server = createPreviewServer().listen(0,"127.0.0.1");
  await once(server,"listening");
  let browser;
  try {
    browser=await chromium.launch(process.env.GUANLAN_BROWSER_CHANNEL ? {channel:process.env.GUANLAN_BROWSER_CHANNEL} : {});
    const page=await browser.newPage({viewport:{width:390,height:844}});
    const url="http://127.0.0.1:"+server.address().port+"/manage";
    await page.goto(url);
    await page.getByRole("navigation",{name:"我的观澜"}).getByRole("button",{name:"应用",exact:true}).click();
    const instance=page.getByRole("region",{name:"当前应用实例"});
    await instance.getByText("guanlan.tomz.io",{exact:true}).waitFor();
    assert.equal(await page.getByRole("region",{name:"当前应用实例"}).count(),1);
    assert.equal(await page.getByRole("button",{name:/观澜 Guanlan.*管理/}).count(),0);
    assert.equal(await instance.getByRole("button",{name:"复制",exact:true}).count(),1);
    assert.equal(await instance.locator("img").count(),0);
    const style=await instance.evaluate(el=>({background:getComputedStyle(el).backgroundColor,border:getComputedStyle(el).borderTopWidth,padding:getComputedStyle(el).paddingLeft}));
    assert.deepEqual(style,{background:"rgba(0, 0, 0, 0)",border:"0px",padding:"0px"});
    assert.equal(await instance.getByText("••••••••••••••••",{exact:true}).count(),1);
    assert.equal(await instance.locator("button.primary").count(),0);
    for(const width of [390,768,1127,1440]){
      await page.setViewportSize({width,height:844});
      const panel=await page.locator(".workspace").boundingBox(), fields=await instance.boundingBox();
      assert.ok(Math.abs(panel.x-fields.x)<=1);
      assert.ok(Math.abs(panel.width-fields.width)<=1);
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
    }
    await page.setViewportSize({width:390,height:844});
    assert.equal(await instance.getByText("观澜 Guanlan",{exact:true}).count(),0);
    assert.equal(await instance.getByText("Origin",{exact:true}).count(),1);
    assert.equal(await instance.getByText("https://guanlan.tomz.io",{exact:true}).count(),1);
    assert.equal(await page.getByRole("button",{name:"修改 Owner 密码",exact:true}).count(),0);
    assert.equal(await instance.getByRole("button",{name:"轮换 AppSecret",exact:true}).count(),1);
    await page.getByRole("button",{name:"轮换 AppSecret",exact:true}).click();
    await page.getByRole("dialog").waitFor();
    assert.equal(await page.getByRole("button",{name:"确认轮换"}).isDisabled(),true);
    assert.equal(new URL(page.url()).searchParams.get("tab"),"applications");
    await page.keyboard.press("Escape");
    await page.getByRole("dialog").waitFor({state:"hidden"});
    await page.getByRole("navigation",{name:"我的观澜"}).getByRole("button",{name:"账号",exact:true}).click();
    await page.getByRole("button",{name:"修改 Owner 密码",exact:true}).click();
    await page.getByRole("dialog",{name:"修改 Owner 密码"}).waitFor();
    assert.equal(await page.getByRole("button",{name:"保存密码",exact:true}).isDisabled(),true);
    await page.keyboard.press("Escape");
    await page.getByRole("dialog").waitFor({state:"hidden"});
    await page.route("**/manage/data",route=>route.fulfill({json:previewSnapshot}));
    await page.reload();
    await page.getByRole("navigation",{name:"我的观澜"}).getByRole("button",{name:"订阅",exact:true}).waitFor();
    assert.equal(await page.getByRole("navigation",{name:"我的观澜"}).getByRole("button",{name:"应用",exact:true}).count(),0);
    await page.getByRole("region",{name:"账号",exact:true}).waitFor();
    assert.equal(await page.getByRole("button",{name:"修改 Owner 密码",exact:true}).count(),0);
  } finally {await browser?.close();server.close();}
});
