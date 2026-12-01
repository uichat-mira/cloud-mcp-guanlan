import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
  GUANLAN_MANAGE_SCOPE,
  MANAGEMENT_SESSION_COOKIE,
  issueManagementSessionCookie,
  readManagementSession,
  renderManagementPage,
} from "../dist/manage.mjs";

const APP_SECRET = "manage-test-app-secret";
const SESSION_SECRET = "S".repeat(43);
const ENV = {
  GUANLAN_APP_ID: "guanlan.manage.test",
  GUANLAN_APP_SECRET_SHA256: createHash("sha256").update(APP_SECRET).digest("hex"),
  GUANLAN_MANIFEST_REVISION: "1",
  MCP_RESOURCE_URL: "https://guanlan.example/mcp",
  GUANLAN_WEB_SESSION_SECRET: SESSION_SECRET,
  CLOUD_AUTH_ISSUER: "https://auth.example.com",
};
const NOW = Date.parse("2026-11-27T05:30:00.000Z");
const IDENTITY = {
  issuer: "mira:cloud-auth",
  subject: "account-sensitive-id",
  audience: "https://guanlan.example/oauth-client",
  appId: ENV.GUANLAN_APP_ID,
  expiresAt: new Date(NOW + 30 * 60_000).toISOString(),
};

const TOKEN = "mas_v1."+"A".repeat(22)+"."+"B".repeat(43);
function cookieHeader(setCookie) { return setCookie.split(";")[0]; }
function request(cookie) { return new Request("https://guanlan.example/manage",{headers:{cookie}}); }
const confirmed=async (url,init)=>{
  assert.equal(String(url),"https://auth.example.com/v1/oauth/application-session");
  assert.equal(init.headers.authorization,"Bearer "+TOKEN);
  assert.equal(init.redirect,"manual");
  return Response.json(IDENTITY);
};

test("management cookie is sealed, HttpOnly, instance-bound and follows upstream expiry beyond 15 minutes",async()=>{
  const headers=new Headers();
  assert.equal(await issueManagementSessionCookie(headers,IDENTITY,ENV,TOKEN,NOW),true);
  const setCookie=headers.get("set-cookie");
  assert.match(setCookie,/^__Host-guanlan_manage=v2\./);
  assert.match(setCookie,/HttpOnly/i);
  assert.match(setCookie,/Secure/i);
  assert.match(setCookie,/SameSite=Lax/i);
  assert.match(setCookie,/Max-Age=1800/);
  assert.equal(setCookie.includes(TOKEN),false);
  assert.equal(setCookie.includes(IDENTITY.subject),false);
  const session=await readManagementSession(request(cookieHeader(setCookie)),ENV,NOW+20*60_000,confirmed);
  assert.equal(session.ok,true);
  assert.equal(session.principal.accountId,IDENTITY.subject);
  assert.equal(session.principal.consumerId,IDENTITY.subject);
  assert.deepEqual(session.principal.scopes,[GUANLAN_MANAGE_SCOPE]);
  assert.deepEqual(session.authorities,["account","consumer"]);
  assert.equal(session.principal.expiresAt,Date.parse(IDENTITY.expiresAt)/1000);
});

test("management cookie rejects tampering, expiry, old format and application drift before upstream access",async()=>{
  const headers=new Headers();
  await issueManagementSessionCookie(headers,IDENTITY,ENV,TOKEN,NOW);
  const cookie=cookieHeader(headers.get("set-cookie"));
  const [name,value]=cookie.split("=");
  const parts=value.split(".");
  parts[2]=(parts[2][0]==="A"?"B":"A")+parts[2].slice(1);
  const never=async()=>{assert.fail("invalid session must not reach upstream");};
  assert.deepEqual(await readManagementSession(request(name+"="+parts.join(".")),ENV,NOW+1000,never),{ok:false,failure:"invalid"});
  assert.deepEqual(await readManagementSession(request(cookie),ENV,NOW+30*60_000,never),{ok:false,failure:"expired"});
  assert.deepEqual(await readManagementSession(request(name+"=old.signature"),ENV,NOW+1000,never),{ok:false,failure:"invalid"});
  for(const altered of [
    {...ENV,MCP_RESOURCE_URL:"https://other.example/mcp"},
    {...ENV,GUANLAN_MANIFEST_REVISION:"2"},
    {...ENV,CLOUD_AUTH_ISSUER:"https://other-auth.example"},
    {...ENV,GUANLAN_WEB_SESSION_SECRET:"X".repeat(43)},
  ]) assert.deepEqual(await readManagementSession(request(cookie),altered,NOW+1000,never),{ok:false,failure:"invalid"});
});

test("management requires live upstream confirmation and fails closed on revoke, mismatch or outage",async()=>{
  const headers=new Headers();
  await issueManagementSessionCookie(headers,IDENTITY,ENV,TOKEN,NOW);
  const req=request(cookieHeader(headers.get("set-cookie")));
  assert.deepEqual(await readManagementSession(req,ENV,NOW+1000,async()=>new Response(null,{status:401})),{ok:false,failure:"invalid"});
  assert.deepEqual(await readManagementSession(req,ENV,NOW+1000,async()=>Response.json({...IDENTITY,subject:"other"})),{ok:false,failure:"invalid"});
  assert.deepEqual(await readManagementSession(req,ENV,NOW+1000,async()=>new Response(null,{status:503})),{ok:false,failure:"upstream_unavailable"});
});

test("management is unavailable without a valid dedicated encryption secret",async()=>{
  const invalid={...ENV,GUANLAN_WEB_SESSION_SECRET:"too-short"};
  assert.deepEqual(await readManagementSession(new Request("https://guanlan.example/manage"),invalid,NOW),{ok:false,failure:"not_configured"});
  const headers=new Headers();
  assert.equal(await issueManagementSessionCookie(headers,IDENTITY,invalid,TOKEN,NOW),false);
  assert.equal(headers.get("set-cookie"),null);
});

test("management shell uses only same-origin static assets and embeds no private data", () => {
  const html = renderManagementPage();
  assert.match(html, /id="management-root"/);
  assert.match(html, /src="\/guanlan-assets\/management.js"/);
  assert.match(html, /href="\/guanlan-assets\/management.css"/);
  assert.doesNotMatch(html, /name="accountId"|name="consumerId"|<dialog|<details|href="#/);
});
