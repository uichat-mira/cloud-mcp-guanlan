import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { Miniflare } from "miniflare";
import { issueManagementSessionCookie } from "../dist/manage.mjs";
const ORIGIN="https://guanlan.example", APP="guanlan.owner.test";
const bootstrap="fixture-bootstrap-secret-for-test", initial="fixture-initial-owner-password", replacement="fixture-replacement-password", next="fixture-next-owner-password";
const bindings={GUANLAN_APP_ID:APP,GUANLAN_APP_SECRET_SHA256:createHash("sha256").update(bootstrap).digest("hex"),GUANLAN_MANIFEST_REVISION:"1",MCP_RESOURCE_URL:ORIGIN+"/mcp",GUANLAN_WEB_SESSION_SECRET:"M".repeat(43),GUANLAN_OWNER_INITIAL_PASSWORD:initial};
const stamp=new Date().toISOString();
const fixtureToken="mas_v1."+"A".repeat(22)+"."+"B".repeat(43);
let fixtureIdentity;
bindings.CLOUD_AUTH_ISSUER="https://auth.example.com";
async function setup(overrides={}){
  const mf=new Miniflare({modules:true,scriptPath:"dist/worker.mjs",compatibilityDate:"2026-08-06",cf:false,bindings:{...bindings,...overrides},outboundService:async req=>{
    assert.equal(req.url,"https://auth.example.com/v1/oauth/application-session");
    assert.equal(req.headers.get("authorization"),"Bearer "+fixtureToken);
    return Response.json(fixtureIdentity);
  },d1Databases:{DB:"00000000-0000-4000-8000-000000000117"}});
  const db=await mf.getD1Database("DB");
  for(const path of ["0001_poc","0002_source_leases","0003_guanlan_accounts","0004_consumer_news_state","0005_guanlan_registration_receipts","0006_owner_management"]){
    const sql=await readFile("migrations/"+path+".sql","utf8");
    for(const statement of sql.split(";").map(s=>s.trim()).filter(Boolean))await db.prepare(statement).run();
  }
  await db.prepare("INSERT INTO guanlan_accounts VALUES(?,?)").bind("mira-user",stamp).run();
  await db.prepare("INSERT INTO guanlan_consumers VALUES(?,?,?)").bind("mira-user","mira-user",stamp).run();
  return {mf,db};
}
const cookieOf=r=>r.headers.getSetCookie().filter(c=>c.startsWith("__Host-guanlan_owner=")&&!c.includes("Max-Age=0")).at(-1)?.split(";")[0];
function get(mf,path,cookie=""){return mf.dispatchFetch(ORIGIN+path,{headers:{cookie},redirect:"manual"});}
function post(mf,path,body,cookie="",origin=ORIGIN){return mf.dispatchFetch(ORIGIN+path,{method:"POST",headers:{origin,cookie,"content-type":"application/x-www-form-urlencoded"},body:new URLSearchParams(body).toString(),redirect:"manual"});}
function verify(mf,appSecret){return mf.dispatchFetch(ORIGIN+"/mira/verify-registration",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({appId:APP,appSecret})});}
test("Owner login document tolerates tracking parameters without relaxing API routing",async()=>{
  const {mf}=await setup();
  try{
    const page=await get(mf,"/owner/login?utm_source=chatgpt.com");
    assert.equal(page.status,200);
    assert.match(page.headers.get("content-type"),/text\/html/);
    assert.match(await page.text(),/management-root/);
    assert.equal((await get(mf,"/owner/session?utm_source=chatgpt.com")).status,404);
    assert.equal((await get(mf,"/owner/application?utm_source=chatgpt.com")).status,404);
    const mutation=await mf.dispatchFetch(ORIGIN+"/owner/login?utm_source=chatgpt.com",{method:"POST"});
    assert.equal(mutation.status,404);
  }finally{await mf.dispose();}
});
test("Owner identity, mandatory password change, account isolation, secret rotation and logout on real workerd/D1",async()=>{
  const {mf,db}=await setup();
  try{
    assert.equal((await verify(mf,bootstrap)).status,200);
    assert.equal((await get(mf,"/owner/application")).status,403);
    assert.equal((await post(mf,"/owner/login",{login:"admin",password:initial},"","https://evil.example")).status,403);
    assert.equal((await post(mf,"/owner/login",{login:"admin",password:"invalid"})).status,401);
    const logged=await post(mf,"/owner/login",{login:"admin",password:initial});
    assert.equal(logged.status,200);assert.equal((await logged.json()).mustChange,true);
    const first=cookieOf(logged);assert.ok(first);assert.match(logged.headers.get("set-cookie"),/HttpOnly/);
    assert.equal((await get(mf,"/owner/application",first)).status,403);
    assert.equal((await get(mf,"/manage/data",first)).status,403);
    const changed=await post(mf,"/owner/password",{password:initial,newPassword:replacement},first);
    assert.equal(changed.status,200);const owner=cookieOf(changed);assert.ok(owner);
    assert.equal((await get(mf,"/owner/session",first)).status,403);
    assert.equal((await post(mf,"/owner/login",{login:"admin",password:initial})).status,401);
    const ownData=await (await get(mf,"/manage/data",owner)).json();
    assert.equal(ownData.role,"owner");assert.match(ownData.accountId,/^local-owner:/);assert.equal(ownData.accountId,ownData.consumerId);
    const identity={issuer:"mira:cloud-auth",subject:"mira-user",audience:ORIGIN+"/oauth-client",appId:APP,expiresAt:new Date(Date.now()+600000).toISOString()};
    fixtureIdentity=identity;
    const h=new Headers();assert.equal(await issueManagementSessionCookie(h,identity,bindings,fixtureToken),true);
    const mira=h.get("set-cookie").split(";")[0];
    assert.equal((await get(mf,"/owner/application",mira)).status,403);
    assert.equal((await post(mf,"/owner/application/rotate",{password:replacement,version:0},mira)).status,403);
    const privateData=await (await get(mf,"/manage/data",mira)).json();
    assert.equal(privateData.accountId,"mira-user");assert.equal(privateData.role,undefined);
    assert.equal(await issueManagementSessionCookie(new Headers(),{...identity,subject:ownData.accountId},bindings,fixtureToken),false);
    const before=await (await get(mf,"/owner/application",owner)).json();
    assert.equal(before.appId,APP);assert.deepEqual(before.secret,{kind:"bootstrap",version:0,rotatedAt:null});
    assert.equal(JSON.stringify(before).includes(bootstrap),false);
    assert.equal((await post(mf,"/owner/application/rotate",{password:replacement,version:0},owner,"https://evil.example")).status,403);
    assert.equal((await post(mf,"/owner/application/rotate",{password:"incorrect-fixture-password",version:0},owner)).status,403);
    assert.equal((await verify(mf,bootstrap)).status,200);
    const rotated=await post(mf,"/owner/application/rotate",{password:replacement,version:0},owner);
    assert.equal(rotated.status,200);assert.match(rotated.headers.get("cache-control"),/no-store/);
    const result=await rotated.json();assert.match(result.secret,/^[a-f0-9]{64}$/);assert.equal(result.state.version,1);
    assert.equal((await verify(mf,bootstrap)).status,403);assert.equal((await verify(mf,result.secret)).status,200);
    const stored=await db.prepare("SELECT * FROM guanlan_app_secret").first();
    assert.equal(stored.digest,createHash("sha256").update(result.secret).digest("hex"));
    assert.equal(JSON.stringify(stored).includes(result.secret),false);
    const after=await (await get(mf,"/owner/application",owner)).json();assert.equal(after.secret.version,1);assert.equal(JSON.stringify(after).includes(result.secret),false);
    assert.equal((await post(mf,"/owner/application/rotate",{password:replacement,version:0},owner)).status,409);
    const concurrent=await Promise.all([
      post(mf,"/owner/application/rotate",{password:replacement,version:1},owner),
      post(mf,"/owner/application/rotate",{password:replacement,version:1},owner),
    ]);
    assert.deepEqual(concurrent.map(r=>r.status).sort((a,b)=>a-b),[200,409]);
    const second=concurrent.find(r=>r.status===200);
    const secondSecret=(await second.json()).secret;
    assert.equal((await (await get(mf,"/owner/application",owner)).json()).secret.version,2);
    assert.equal((await verify(mf,result.secret)).status,403);assert.equal((await verify(mf,secondSecret)).status,200);
    assert.equal((await get(mf,"/manage/data",mira)).status,200);
    const changedAgain=await post(mf,"/owner/password",{password:replacement,newPassword:next},owner);
    assert.equal(changedAgain.status,200);const newCookie=cookieOf(changedAgain);assert.ok(newCookie);
    assert.equal((await get(mf,"/owner/application",owner)).status,403);
    assert.equal((await post(mf,"/manage/logout",{},newCookie)).status,200);
    assert.equal((await get(mf,"/owner/application",newCookie)).status,403);
    assert.equal((await get(mf,"/manage/data",mira)).status,200);
  }finally{await mf.dispose();}
});

test("Owner initialization fails closed without a strong deployment password",async()=>{
  const {mf,db}=await setup({GUANLAN_OWNER_INITIAL_PASSWORD:"123456"});
  try{
    const home=await get(mf,"/");
    assert.ok((await home.text()).includes('href="/owner/login">管理员登录'));
    assert.equal((await post(mf,"/owner/login",{login:"admin",password:"123456"})).status,401);
    assert.equal((await post(mf,"/owner/login",{login:"admin",password:initial})).status,401);
    assert.equal((await db.prepare("SELECT count(*) AS n FROM guanlan_owner").first()).n,0);
    assert.equal((await db.prepare("SELECT count(*) AS n FROM guanlan_accounts").first()).n,1);
  }finally{await mf.dispose();}
});
test("new Owner sessions have an eight-hour fixed expiry and individual revocation, including first-login cancellation",async()=>{
  const {mf,db}=await setup();
  try{
    const first=await post(mf,"/owner/login",{login:"admin",password:initial});
    const cookie=cookieOf(first);assert.ok(cookie);
    assert.match(first.headers.getSetCookie().at(-1),/Max-Age=28800; Secure; HttpOnly; SameSite=Lax/);
    assert.equal((await post(mf,"/manage/logout",{},cookie,"https://evil.example")).status,403);
    assert.equal((await post(mf,"/manage/logout",{},cookie)).status,200);
    assert.equal((await get(mf,"/owner/session",cookie)).status,403);
    const again=cookieOf(await post(mf,"/owner/login",{login:"admin",password:initial}));
    const changed=await post(mf,"/owner/password",{password:initial,newPassword:replacement},again);
    const one=cookieOf(changed);assert.ok(one);
    const two=cookieOf(await post(mf,"/owner/login",{login:"admin",password:replacement}));assert.ok(two);
    const hash=c=>createHash("sha256").update(c.split("=")[1]).digest("hex");
    const expires=async c=>(await db.prepare("SELECT expires_at FROM guanlan_owner_sessions WHERE token_hash=?").bind(hash(c)).first()).expires_at;
    const original=await expires(two);
    assert.ok(original>Date.now()+28790*1000 && original<=Date.now()+28800*1000);
    assert.equal((await get(mf,"/owner/application",two)).status,200);
    assert.equal(await expires(two),original);
    assert.equal((await post(mf,"/manage/logout",{},one)).status,200);
    assert.equal((await get(mf,"/owner/session",one)).status,403);
    assert.equal((await get(mf,"/owner/session",two)).status,200);
    await db.prepare("UPDATE guanlan_owner_sessions SET expires_at=? WHERE token_hash=?").bind(Date.now()-1,hash(two)).run();
    assert.equal((await get(mf,"/owner/session",two)).status,403);
    assert.equal((await get(mf,"/owner/application",two)).status,403);
  }finally{await mf.dispose();}
});
