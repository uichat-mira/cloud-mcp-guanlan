import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { readFile } from "node:fs/promises";
import { Miniflare } from "miniflare";
import { issueManagementSessionCookie } from "../dist/manage.mjs";

const APP_SECRET = "gln016-app-secret";
const SESSION_SECRET = "M".repeat(43);
const ORIGIN = "https://guanlan.example";
const BINDINGS = {
  MCP_RESOURCE_URL: ORIGIN + "/mcp",
  CLOUD_AUTH_ISSUER: "https://auth.example.com",
  CLOUD_AUTH_JWKS_URL: "https://auth.example.com/.well-known/jwks.json",
  GUANLAN_APP_ID: "guanlan.manage.test",
  GUANLAN_APP_SECRET_SHA256: createHash("sha256").update(APP_SECRET).digest("hex"),
  GUANLAN_MANIFEST_REVISION: "1",
  GUANLAN_WEB_SESSION_SECRET: SESSION_SECRET,
};
const MIGRATIONS = [
  "migrations/0001_poc.sql",
  "migrations/0002_source_leases.sql",
  "migrations/0003_guanlan_accounts.sql",
  "migrations/0004_consumer_news_state.sql",
];
const CF = "https://developers.cloudflare.com/changelog/rss/index.xml";
const HN = "https://hnrss.org/newest?count=5";
const LEGACY = "https://example.com/legacy.xml";
const stamp = "2026-11-27T04:00:00.000Z";

// Isolated test issuer; production app uses the real configured HTTPS issuer.
const sessions=new Map();
async function fixtureIssuer(request){
  const url=new URL(request.url);
  assert.equal(url.origin,BINDINGS.CLOUD_AUTH_ISSUER);
  const token=request.headers.get("authorization")?.replace(/^Bearer /,"");
  if(!sessions.has(token)) return new Response(null,{status:401});
  if(url.pathname==="/v1/oauth/application-session/logout"){
    assert.equal(request.method,"POST");
    sessions.delete(token);
    return new Response(null,{status:204});
  }
  assert.equal(url.pathname,"/v1/oauth/application-session");
  return Response.json(sessions.get(token));
}

async function withWorker(run, outboundService) {
  const mf = new Miniflare({
    modules: true,
    scriptPath: "dist/worker.mjs",
    compatibilityDate: "2026-08-06",
    cf: false,
    bindings: BINDINGS,
    outboundService:outboundService??fixtureIssuer,
    d1Databases: { DB: "00000000-0000-4000-8000-000000000116" },
  });
  try {
    const db = await mf.getD1Database("DB");
    for (const path of MIGRATIONS) {
      const sql = await readFile(path, "utf8");
      for (const statement of sql.split(";").map(s => s.trim()).filter(Boolean)) {
        await db.prepare(statement).run();
      }
    }
    await run({ mf, db });
  } finally {
    await mf.dispose();
  }
}

const insert = (db, sql, ...values) => db.prepare(sql).bind(...values).run();
const rows = async (db, sql, ...values) => (await db.prepare(sql).bind(...values).all()).results;

async function seed(db) {
  await insert(db,
    "INSERT INTO poc_sources(id,url,interval_hours,due_at,last_status,last_checked_at,retry_count) VALUES(?,?,?,?,?,?,?)",
    "src-cf", CF, 1, "2026-11-27T06:00:00.000Z", "succeeded", "2026-11-27T05:00:00.000Z", 0);
  await insert(db,
    "INSERT INTO poc_sources(id,url,interval_hours,due_at,last_status,last_error,last_checked_at,retry_count) VALUES(?,?,?,?,?,?,?,?)",
    "src-hn", HN, 2, "2026-11-27T05:40:00.000Z", "failed", "feed_http_503", "2026-11-27T05:10:00.000Z", 2);
  await insert(db,
    "INSERT INTO poc_sources(id,url,interval_hours,due_at) VALUES(?,?,?,?)",
    "legacy", LEGACY, 1, stamp);

  for (const [url, sourceId, ageHours] of [
    ["https://example.com/recent", "src-cf", 1],
    ["https://example.com/old", "src-cf", 48],
    ["https://example.com/other", "legacy", 1],
  ]) {
    await insert(db, "INSERT INTO poc_news(url,source_id,title,ingested_at) VALUES(?,?,?,?)",
      url, sourceId, "test news", new Date(Date.now() - ageHours * 3600000).toISOString());
  }
  for (const account of ["account-a", "account-b"]) {
    await insert(db, "INSERT INTO guanlan_accounts(account_id,created_at) VALUES(?,?)", account, stamp);
    await insert(db, "INSERT INTO guanlan_consumers(account_id,consumer_id,created_at) VALUES(?,?,?)",
      account, account, stamp);
  }
  await insert(db,
    "INSERT INTO guanlan_account_subscriptions(account_id,source_id,interval_hours,created_at) VALUES(?,?,?,?)",
    "account-b", "src-hn", 3, stamp);
  await insert(db,
    "INSERT INTO guanlan_account_interests(account_id,kind,value,created_at) VALUES(?,?,?,?)",
    "account-a", "keyword", "AI", stamp);
}

async function sessionCookie(subject="account-a") {
  const headers = new Headers();
  const identity={
    issuer:"mira:cloud-auth",
    subject,
    audience:ORIGIN+"/oauth-client",
    appId:BINDINGS.GUANLAN_APP_ID,
    expiresAt:new Date(Date.now()+30*60_000).toISOString(),
  };
  const token="mas_v1."+randomBytes(16).toString("base64url")+"."+randomBytes(32).toString("base64url");
  sessions.set(token,identity);
  const issued=await issueManagementSessionCookie(headers,identity,BINDINGS,token);
  assert.equal(issued, true);
  return headers.get("set-cookie").split(";")[0];
}

async function post(mf, cookie, body, origin=ORIGIN) {
  return mf.dispatchFetch(ORIGIN + "/manage/subscriptions", {
    method: "POST",
    headers: {
      cookie,
      origin,
      "content-type": "application/x-www-form-urlencoded",
    },
    body,
    redirect: "manual",
  });
}

test("real workerd/D1 management route reads only the authenticated account and exposes source health", async () => {
  await withWorker(async ({ mf, db }) => {
    await seed(db);
    const unauth = await mf.dispatchFetch(ORIGIN + "/manage", { redirect: "manual" });
    assert.equal(unauth.status, 302);
    assert.equal(unauth.headers.get("location"), "/auth/start");

    const cookie = await sessionCookie();
    const response = await mf.dispatchFetch(ORIGIN + "/manage", { headers: { cookie } });
    assert.equal(response.status, 200);
    assert.match(response.headers.get("cache-control"), /no-store/);
    const html = await response.text();
    assert.match(html, /management-root/);
    assert.match(response.headers.get("content-security-policy"), /script-src 'self'/);
    assert.doesNotMatch(html, /account-a|account-b|feed_http_503/);
    const denied = await mf.dispatchFetch(ORIGIN + "/manage/data");
    assert.equal(denied.status, 401);
    assert.equal((await denied.json()).error, "management_session_required");
    const data = await mf.dispatchFetch(ORIGIN + "/manage/data", { headers: { cookie } });
    assert.equal(data.status, 200);
    assert.match(data.headers.get("cache-control"), /no-store/);
    const snapshot = await data.json();
    assert.equal(snapshot.accountId, "account-a");
    assert.equal(snapshot.consumerId, "account-a");
    assert.equal(snapshot.sources.find(source => source.url === CF).lastStatus, "succeeded");
    assert.equal(snapshot.sources.find(source => source.url === HN).lastError, "feed_http_503");
    assert.equal(snapshot.sources.find(source => source.url === CF).newsIngested24h, 1);
    assert.equal(snapshot.sources.find(source => source.url === HN).newsIngested24h, 0);
    assert.equal(snapshot.sources.find(source => !source.registered).newsIngested24h, null);
    assert.equal(snapshot.sources.some(source => source.url === LEGACY), false);
    assert.equal(snapshot.sources.find(source => source.url === HN).effectiveOrigin, null);
    assert.equal(snapshot.interests[0].value, "AI");
    const other = await (await mf.dispatchFetch(ORIGIN + "/manage/data", {headers: {cookie: await sessionCookie("account-b")}})).json();
    assert.equal(other.sources.find(source => source.url === HN).accountIntervalHours, 3);
    assert.equal(other.interests.length, 0);
    for (const query of ["tab=account&tab=discover", "tab=unknown", "tab=discover&accountId=account-b", "tab=account&dialog=health&source=x"]) {
      assert.equal((await mf.dispatchFetch(ORIGIN + "/manage?" + query, { headers: { cookie } })).status, 400);
    }
    assert.equal((await mf.dispatchFetch(ORIGIN + "/manage/data?accountId=account-b", { headers: { cookie } })).status, 400);
    assert.equal((await rows(db,
      "SELECT COUNT(*) AS n FROM guanlan_account_subscriptions WHERE account_id='account-a'"))[0].n, 0);
  });
});

test("real workerd/D1 management writes reuse GLN-011 account/consumer mutation semantics", async () => {
  await withWorker(async ({ mf, db }) => {
    await seed(db);
    const cookie = await sessionCookie();

    let response = await post(mf, cookie,
      new URLSearchParams({ level: "account", op: "upsert", sourceId: "src-cf", intervalHours: "4" }).toString());
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { notice: "updated" });
    assert.deepEqual(await rows(db,
      "SELECT account_id,source_id,interval_hours FROM guanlan_account_subscriptions WHERE account_id=?",
      "account-a"), [{ account_id: "account-a", source_id: "src-cf", interval_hours: 4 }]);
    assert.deepEqual(await rows(db,
      "SELECT account_id,source_id,interval_hours FROM guanlan_account_subscriptions WHERE account_id=?",
      "account-b"), [{ account_id: "account-b", source_id: "src-hn", interval_hours: 3 }]);

    response = await post(mf, cookie,
      new URLSearchParams({ level: "consumer", op: "upsert", sourceId: "src-cf", intervalHours: "8" }).toString());
    assert.equal(response.status, 200);
    assert.deepEqual(await rows(db,
      "SELECT account_id,consumer_id,source_id,interval_hours FROM guanlan_consumer_subscriptions WHERE account_id=?",
      "account-a"), [{ account_id: "account-a", consumer_id: "account-a", source_id: "src-cf", interval_hours: 8 }]);

    const page = await mf.dispatchFetch(ORIGIN + "/manage/data", { headers: { cookie } });
    const snapshot = await page.json();
    const source = snapshot.sources.find(source => source.url === CF);
    assert.equal(source.effectiveOrigin, "both");
    assert.equal(source.accountIntervalHours, 4);
    assert.equal(source.consumerIntervalHours, 8);
    assert.equal(source.effectiveIntervalHours, 8);

    response = await post(mf, cookie,
      new URLSearchParams({ level: "consumer", op: "remove", sourceId: "src-cf" }).toString());
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { notice: "removed" });
    assert.equal((await rows(db,
      "SELECT COUNT(*) AS n FROM guanlan_consumer_subscriptions WHERE account_id='account-a'"))[0].n, 0);
    assert.equal((await rows(db,
      "SELECT interval_hours FROM guanlan_account_subscriptions WHERE account_id='account-a' AND source_id='src-cf'"))[0].interval_hours, 4);
  });
});

test("management POST rejects CSRF, subject injection, invalid intervals and unapproved sources without cross-tenant writes", async () => {
  await withWorker(async ({ mf, db }) => {
    await seed(db);
    const cookie = await sessionCookie();

    let response = await post(mf, cookie,
      new URLSearchParams({ level: "account", op: "upsert", sourceId: "src-cf", intervalHours: "4" }).toString(),
      "https://evil.example");
    assert.equal(response.status, 403);

    response = await post(mf, cookie,
      new URLSearchParams({
        level: "account", op: "upsert", sourceId: "src-cf", intervalHours: "4", accountId: "account-b",
      }).toString());
    assert.equal(response.status, 400);

    response = await post(mf, cookie,
      new URLSearchParams({ level: "account", op: "upsert", sourceId: "src-cf", intervalHours: "25" }).toString());
    assert.equal(response.status, 400);

    response = await post(mf, cookie,
      new URLSearchParams({ level: "account", op: "upsert", sourceId: "legacy", intervalHours: "1" }).toString());
    assert.equal(response.status, 404);
    assert.match(await response.text(), /source_not_approved/);

    assert.equal((await rows(db,
      "SELECT COUNT(*) AS n FROM guanlan_account_subscriptions WHERE account_id='account-a'"))[0].n, 0);
    assert.deepEqual(await rows(db,
      "SELECT account_id,source_id,interval_hours FROM guanlan_account_subscriptions WHERE account_id='account-b'"),
      [{ account_id: "account-b", source_id: "src-hn", interval_hours: 3 }]);
  });
});

test("management storage failure is explicit instead of rendering an empty configuration", async () => {
  await withWorker(async ({ mf, db }) => {
    await seed(db);
    const cookie = await sessionCookie();
    await db.prepare("DROP TABLE guanlan_account_subscriptions").run();

    const response = await mf.dispatchFetch(ORIGIN + "/manage/data", { headers: { cookie } });
    assert.equal(response.status, 503);
    const html = await response.text();
    assert.match(html, /无法从 D1 得到可信的配置视图/);
    assert.match(html, /management_storage_unavailable/);
    assert.doesNotMatch(html, /暂无关注点/);
  });
});


test("management refuses to hide an effective subscription outside the approved source catalog", async () => {
  await withWorker(async ({ mf, db }) => {
    await seed(db);
    await insert(db,
      "INSERT INTO guanlan_account_subscriptions(account_id,source_id,interval_hours,created_at) VALUES(?,?,?,?)",
      "account-a", "legacy", 1, stamp);
    const cookie = await sessionCookie();

    const response = await mf.dispatchFetch(ORIGIN + "/manage/data", { headers: { cookie } });
    assert.equal(response.status, 503);
    const html = await response.text();
    assert.match(html, /无法从 D1 得到可信的配置视图/);
    assert.match(html, /management_storage_unavailable/);
    assert.doesNotMatch(html, /我的新闻源/);
  });
});

test("management logout preserves origin checks and clears the session cookie", async () => {
  await withWorker(async ({ mf }) => {
    const cookie = await sessionCookie();
    const denied = await mf.dispatchFetch(ORIGIN + "/manage/logout", {method:"POST",headers:{cookie,origin:"https://evil.example"}});
    assert.equal(denied.status,403);
    const result = await mf.dispatchFetch(ORIGIN + "/manage/logout", {method:"POST",headers:{cookie,origin:ORIGIN}});
    assert.equal(result.status,200);
    assert.deepEqual(await result.json(),{ok:true});
    assert.match(result.headers.get("set-cookie"), /Max-Age=0/i);
    assert.equal((await mf.dispatchFetch(ORIGIN+"/manage/data",{headers:{cookie}})).status,401);
  });
});

test("real workerd: confirmed OAuth initializes an isolated account and default consumer, repeat preserves subscriptions, failures roll back",async()=>{
  let subject="new-account", mismatch=false, exchangeCount=0;
  const expiresAt=new Date(Date.now()+1800_000).toISOString();
  const code="mca_v1."+"A".repeat(22)+"."+"B".repeat(43);
  const access="mas_v1."+"C".repeat(22)+"."+"D".repeat(43);
  const outbound=async request=>{
    const url=new URL(request.url);
    assert.equal(url.origin,BINDINGS.CLOUD_AUTH_ISSUER);
    const identity={issuer:"mira:cloud-auth",subject,audience:ORIGIN+"/oauth-client",appId:BINDINGS.GUANLAN_APP_ID,expiresAt};
    if(url.pathname==="/v1/oauth/token"){
      exchangeCount++;
      assert.equal(request.method,"POST");
      const body=new URLSearchParams(await request.text());
      assert.equal(body.get("code"),code);
      assert.equal(body.get("client_id"),identity.audience);
      return Response.json({...identity,access_token:access,token_type:"Bearer",expires_in:1800});
    }
    assert.equal(url.pathname,"/v1/oauth/application-session");
    assert.equal(request.headers.get("authorization"),"Bearer "+access);
    return Response.json({...identity,subject:mismatch?"other-account":subject});
  };
  await withWorker(async({mf,db})=>{
    await seed(db);
    async function login(){
      const start=await mf.dispatchFetch(ORIGIN+"/auth/start",{redirect:"manual"});
      assert.equal(start.status,302);
      const state=new URL(start.headers.get("location")).searchParams.get("state");
      const cookies=start.headers.getSetCookie().map(x=>x.split(";")[0]).join("; ");
      return mf.dispatchFetch(ORIGIN+"/auth/callback?code="+code+"&state="+state,{headers:{cookie:cookies},redirect:"manual"});
    }
    function managementCookie(response){
      return response.headers.getSetCookie().find(x=>x.startsWith("__Host-guanlan_manage="))?.split(";")[0];
    }
    let response=await login();
    assert.equal(response.status,200);
    assert.match(await response.text(),/业务空间已准备好/);
    const cookie=managementCookie(response);
    assert.ok(cookie);
    assert.equal((await rows(db,"SELECT count(*) AS n FROM guanlan_accounts WHERE account_id=?",subject))[0].n,1);
    const consumers=await rows(db,"SELECT account_id,consumer_id,created_at FROM guanlan_consumers WHERE account_id=?",subject);
    assert.equal(consumers.length,1);
    assert.equal(consumers[0].consumer_id,subject);
    const snapshot=await mf.dispatchFetch(ORIGIN+"/manage/data",{headers:{cookie}});
    assert.equal(snapshot.status,200);
    assert.equal((await snapshot.json()).accountId,subject);
    assert.equal((await post(mf,cookie,"level=account&op=upsert&sourceId=src-cf&intervalHours=4")).status,200);
    response=await login();
    assert.equal(response.status,200);
    assert.deepEqual(await rows(db,"SELECT account_id,consumer_id,created_at FROM guanlan_consumers WHERE account_id=?",subject),consumers);
    assert.deepEqual(await rows(db,"SELECT account_id,source_id,interval_hours FROM guanlan_account_subscriptions ORDER BY account_id"),[
      {account_id:"account-b",source_id:"src-hn",interval_hours:3},
      {account_id:"new-account",source_id:"src-cf",interval_hours:4}
    ]);
    subject="mismatch-account";mismatch=true;
    response=await login();
    assert.equal(response.status,502);
    assert.equal(managementCookie(response),undefined);
    assert.equal((await rows(db,"SELECT count(*) AS n FROM guanlan_accounts WHERE account_id=?",subject))[0].n,0);
    mismatch=false;subject="local-owner:forged";
    response=await login();
    assert.equal(response.status,502);
    assert.equal(managementCookie(response),undefined);
    assert.equal((await rows(db,"SELECT count(*) AS n FROM guanlan_accounts WHERE account_id=?",subject))[0].n,0);
    subject="rollback-account";
    await db.prepare("CREATE TRIGGER provisioning_failure BEFORE INSERT ON guanlan_consumers WHEN NEW.account_id='rollback-account' BEGIN SELECT RAISE(FAIL,'test failure'); END").run();
    response=await login();
    assert.equal(response.status,503);
    assert.match(await response.text(),/account_space_unavailable/);
    assert.equal(managementCookie(response),undefined);
    assert.equal((await rows(db,"SELECT count(*) AS n FROM guanlan_accounts WHERE account_id=?",subject))[0].n,0);
    assert.equal(exchangeCount,5);
  },outbound);
});


test("real workerd rejects revoked upstream sessions for both reading and mutation; issuer outage is retryable",async()=>{
  const cookie=await sessionCookie();
  let mode="valid";
  await withWorker(async({mf,db})=>{
    await seed(db);
    assert.equal((await mf.dispatchFetch(ORIGIN+"/manage/data",{headers:{cookie}})).status,200);
    mode="outage";
    const unavailable=await mf.dispatchFetch(ORIGIN+"/manage/data",{headers:{cookie}});
    assert.equal(unavailable.status,503);
    assert.match(await unavailable.text(),/mira_id_unavailable/);
    assert.equal(unavailable.headers.get("set-cookie"),null);
    mode="valid";
    assert.equal((await mf.dispatchFetch(ORIGIN+"/manage/data",{headers:{cookie}})).status,200);
    mode="revoked";
    assert.equal((await mf.dispatchFetch(ORIGIN+"/manage/data",{headers:{cookie}})).status,401);
    assert.equal((await post(mf,cookie,"level=account&op=upsert&sourceId=src-cf&intervalHours=4")).status,401);
    assert.equal((await rows(db,"SELECT COUNT(*) AS n FROM guanlan_account_subscriptions WHERE account_id='account-a'"))[0].n,0);
  },async req=>mode==="outage"?new Response(null,{status:503}):mode==="revoked"?new Response(null,{status:401}):fixtureIssuer(req));
});
