import { test } from "node:test";
import assert from "node:assert/strict";
import { planProduction } from "../scripts/production-release.mjs";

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
