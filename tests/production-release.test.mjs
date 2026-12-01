import { test } from "node:test";
import { readFile } from "node:fs/promises";
import { Miniflare } from "miniflare";
import assert from "node:assert/strict";
import { planProduction,planManifestRevision,smokeCandidate } from "../scripts/production-release.mjs";

const input=()=>({
  accountId:"a".repeat(32), databaseId:"11111111-1111-4111-8111-111111111111",
  settings:{compatibility_date:"2026-08-06",compatibility_flags:[],bindings:[
    {name:"DB",type:"d1",id:"11111111-1111-4111-8111-111111111111"},
    ...Object.entries({GUANLAN_APP_ID:"guanlan.tomz.io",MCP_RESOURCE_URL:"https://guanlan.tomz.io/mcp",
      CLOUD_AUTH_ISSUER:"https://cloud-auth.tomzlab.cn",CLOUD_AUTH_JWKS_URL:"https://cloud-auth.tomzlab.cn/.well-known/jwks.json",
      GUANLAN_MANIFEST_REVISION:"2",GUANLAN_APP_SECRET_SHA256:"a".repeat(64)}).map(([name,text])=>({name,type:"plain_text",text})),
    {name:"GUANLAN_WEB_SESSION_SECRET",type:"secret_text"}
  ]},
  domains:[{hostname:"guanlan.tomz.io",service:"cloud-guanlan-gln014-3c872be6",environment:"production",enabled:true}],
  subdomain:{enabled:true,previews_enabled:true},schedules:{schedules:[]},
  deployments:[{versions:[{version_id:"22222222-2222-4222-8222-222222222222",percentage:100}]}],
});
test("preserve formal target, bindings, existing Cron and rollback version; never serialize secret bindings",()=>{
  const data=input(), plan=planProduction(data);
  assert.equal(plan.config.name,"cloud-guanlan-gln014-3c872be6");
  assert.equal(plan.config.d1_databases[0].database_id,data.databaseId);
  assert.equal(plan.config.keep_vars,true);
  assert.deepEqual(plan.config.version_metadata,{binding:"GUANLAN_VERSION"});
  assert.deepEqual(plan.config.triggers.crons,[]);
  assert.equal(plan.rollbackVersion,data.deployments[0].versions[0].version_id);
  assert.equal("vars" in plan.config,false);
  assert.equal(JSON.stringify(plan).includes("a".repeat(64)),false);
  data.schedules.schedules=[{cron:"*/5 * * * *"}];
  assert.deepEqual(planProduction(data).config.triggers.crons,["*/5 * * * *"]);
});
test("release fails closed on missing key, target drift, nonstandard Cron or split deployment",()=>{
  for(const mutate of [
    d=>d.settings.bindings.pop(),
    d=>d.settings.bindings[0].id="33333333-3333-4333-8333-333333333333",
    d=>d.domains[0].service="other",
    d=>d.schedules.schedules=[{cron:"* * * * *"}],
    d=>d.deployments[0].versions[0].percentage=50
  ]) {const d=input();mutate(d);assert.throws(()=>planProduction(d));}
});

test("manifest revision increments only for a non-icon contract change",()=>{
  const live={manifestRevision:2,appId:"guanlan.tomz.io",services:[{serviceId:"news",toolGovernance:[]}]};
  assert.equal(planManifestRevision(live,{...live,iconUrl:"https://guanlan.tomz.io/brand/icon/icon-120.png"}),2);
  assert.equal(planManifestRevision(live,{...live,services:[{serviceId:"news",toolGovernance:[{toolRef:"guanlan_news_decide",riskHints:["sensitive-data-read"]}]}]}),3);
});
const version="33333333-3333-4333-8333-333333333333";
const manifest={appId:"guanlan.tomz.io",manifestRevision:3,iconUrl:"https://guanlan.tomz.io/brand/icon/icon-120.png"};
function responseFor(path,served=version){
  if(path==="/health")return Response.json({status:"ok",version:served});
  if(path==="/.well-known/mira-application")return Response.json(manifest);
  if(path==="/owner/login")return new Response('<script src="/guanlan-assets/management.js"></script>');
  if(path==="/manage/data")return new Response(null,{status:401});
  return new Response("asset",{headers:{"content-type":path.endsWith(".png")?"image/png":path.endsWith(".css")?"text/css":"text/javascript"}});
}
test("smoke waits for HTTP version convergence without weakening critical checks",async()=>{
  let health=0,pauses=0,active=0;
  await smokeCandidate({version,manifest,verifyActive:async()=>{active++},get:async path=>responseFor(path,path==="/health"&&++health===1?"old":version),readAsset:async()=>Buffer.from("asset"),attempts:2,pause:async()=>{pauses++}});
  assert.equal(pauses,1);assert.equal(active,3);
});
test("smoke fails closed on wrong version, missing Owner, asset mismatch and deployment drift",async()=>{
  const base={version,manifest,verifyActive:async()=>{},get:async path=>responseFor(path),readAsset:async()=>Buffer.from("asset"),attempts:2,pause:async()=>{}};
  await assert.rejects(smokeCandidate({...base,get:async path=>responseFor(path,"old")}),/not converged/);
  await assert.rejects(smokeCandidate({...base,get:async path=>path==="/owner/login"?new Response(null,{status:404}):responseFor(path)}),/Owner entry HTTP 404/);
  await assert.rejects(smokeCandidate({...base,readAsset:async()=>Buffer.from("wrong")}),/Asset does not match candidate/);
  await assert.rejects(smokeCandidate({...base,verifyActive:async()=>{throw Error("deployment drift")}}),/deployment drift/);
});

test("the exact production smoke contract succeeds on real workerd with static assets and migrations",async()=>{
  const origin="https://guanlan.tomz.io";
  const mf=new Miniflare({
    modules:true,scriptPath:"dist/worker.mjs",compatibilityDate:"2026-08-06",cf:false,
    assets:{directory:"dist/web",routerConfig:{has_user_worker:true}},
    d1Databases:{DB:"00000000-0000-4000-8000-000000000199"},
    bindings:{GUANLAN_APP_ID:"guanlan.tomz.io",GUANLAN_APP_SECRET_SHA256:"a".repeat(64),
      GUANLAN_MANIFEST_REVISION:"3",MCP_RESOURCE_URL:origin+"/mcp",
      GUANLAN_WEB_SESSION_SECRET:"W".repeat(43),CLOUD_AUTH_ISSUER:"https://cloud-auth.tomzlab.cn",
      GUANLAN_VERSION:{id:version,tag:"fixture",timestamp:"2026-12-02T00:00:00Z"}},
  });
  try{
    const db=await mf.getD1Database("DB");
    for(const file of ["0001_poc","0002_source_leases","0003_guanlan_accounts","0004_consumer_news_state","0005_guanlan_registration_receipts","0006_owner_management"]){
      for(const sql of (await readFile("migrations/"+file+".sql","utf8")).split(";").map(s=>s.trim()).filter(Boolean))await db.prepare(sql).run();
    }
    const {applicationManifest}=await import("../dist/mcp-unit.mjs");
    const expected=applicationManifest({appId:"guanlan.tomz.io",origin,resource:origin+"/mcp",revision:3,clientId:origin+"/oauth-client",callback:origin+"/auth/callback"});
    await smokeCandidate({version,manifest:expected,verifyActive:async()=>{},get:path=>mf.dispatchFetch(origin+path),readAsset:path=>readFile("dist/web"+path),attempts:1});
  }finally{await mf.dispose();}
});
