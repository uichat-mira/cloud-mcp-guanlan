// Production-only release contract; never run remote commands from feature/test.
// The Cloudflare account credential comes from Actions; existing instance vars,
// D1 data and secret values are never copied into source or generated config.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

const worker = "cloud-guanlan-gln014-3c872be6";
const origin = "https://guanlan.tomz.io";
const directory = ".wrangler/production-release";
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const fail = message => { throw new Error(message); };
const check = (value,message) => { if(!value) fail(message); };

export function planManifestRevision(current,candidate) {
  const revision=current.manifestRevision;
  check(Number.isSafeInteger(revision)&&revision>0,"Invalid live manifest revision");
  const normalize=value=>JSON.stringify(value,(_,v)=>v&&typeof v==="object"&&!Array.isArray(v)
    ? Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])):v);
  const comparable=({manifestRevision,iconUrl,...rest})=>rest;
  return normalize(comparable(current))===normalize(comparable(candidate))?revision:revision+1;
}

export function planProduction({accountId,databaseId,settings,domains,subdomain,schedules,deployments,root=process.cwd()}) {
  check(/^[0-9a-f]{32}$/i.test(accountId??""),"Invalid Cloudflare account configuration");
  check(uuid.test(databaseId??""),"Missing/invalid GUANLAN_PROD_D1_ID");
  const bindings = new Map((settings.bindings??[]).map(b=>[b.name,b]));
  check(bindings.get("DB")?.type==="d1" && bindings.get("DB")?.id===databaseId,"Production D1 binding does not match configured database");
  for(const [key,value] of Object.entries({
    GUANLAN_APP_ID:"guanlan.tomz.io", MCP_RESOURCE_URL:origin+"/mcp",
    CLOUD_AUTH_ISSUER:"https://cloud-auth.tomzlab.cn",
    CLOUD_AUTH_JWKS_URL:"https://cloud-auth.tomzlab.cn/.well-known/jwks.json",
  })) check(bindings.get(key)?.text===value,"Production binding mismatch: "+key);
  check(/^[a-f0-9]{64}$/i.test(bindings.get("GUANLAN_APP_SECRET_SHA256")?.text??"") ||
    bindings.get("GUANLAN_APP_SECRET_SHA256")?.type==="secret_text","Missing application registration digest");
  check(/^[1-9][0-9]*$/.test(bindings.get("GUANLAN_MANIFEST_REVISION")?.text??""),"Missing manifest revision");
  check(bindings.get("GUANLAN_WEB_SESSION_SECRET")?.type==="secret_text",
    "Configure GUANLAN_WEB_SESSION_SECRET as a stable Worker secret before the first release");
  check(domains.some(d=>d.hostname==="guanlan.tomz.io" && d.service===worker && d.environment==="production" && d.enabled===true),"Production domain binding mismatch");
  const current=deployments[0];
  check(current?.versions?.length===1 && current.versions[0].percentage===100 && uuid.test(current.versions[0].version_id),"No single active rollback version");
  const crons=(schedules.schedules??[]).map(s=>s.cron);
  check(crons.length<=1 && crons.every(c=>c==="*/5 * * * *"),"Unexpected Cron configuration; review before release");
  return {
    config:{
      name:worker,account_id:accountId,main:resolve(root,"src/index.ts"),
      compatibility_date:settings.compatibility_date,compatibility_flags:settings.compatibility_flags??[],
      workers_dev:subdomain.enabled===true,preview_urls:subdomain.previews_enabled===true,
      routes:[{pattern:"guanlan.tomz.io",custom_domain:true}],
      triggers:{crons},keep_vars:true,
      d1_databases:[{binding:"DB",database_name:worker,database_id:databaseId,migrations_dir:resolve(root,"migrations")}],
      assets:{directory:resolve(root,"dist/web")},
      version_metadata:{binding:"GUANLAN_VERSION"},
    },
    rollbackVersion:current.versions[0].version_id,
    manifestRevision:Number(bindings.get("GUANLAN_MANIFEST_REVISION").text),
    ownerBootstrapConfigured:bindings.get("GUANLAN_OWNER_INITIAL_PASSWORD")?.type==="secret_text",
  };
}

function requireProduction() {
  check(process.env.GITHUB_ACTIONS==="true" && process.env.GITHUB_REF==="refs/heads/prod" &&
    ["push","workflow_dispatch"].includes(process.env.GITHUB_EVENT_NAME),"Production release requires the prod Actions event");
  check(process.env.CLOUDFLARE_API_TOKEN && process.env.CLOUDFLARE_ACCOUNT_ID,"Cloudflare Actions credentials unavailable");
}

async function api(path) {
  const r=await fetch("https://api.cloudflare.com/client/v4"+path,{
    headers:{authorization:"Bearer "+process.env.CLOUDFLARE_API_TOKEN},
    signal:AbortSignal.timeout(15000),redirect:"error"
  });
  check(r.ok,"Cloudflare preflight HTTP "+r.status);
  const body=await r.json();
  check(body.success===true,"Cloudflare preflight request failed");
  return body.result;
}

async function prepare() {
  requireProduction();
  const accountId=process.env.CLOUDFLARE_ACCOUNT_ID,databaseId=process.env.GUANLAN_PROD_D1_ID;
  check(/^[a-f0-9]{32}$/i.test(accountId) && uuid.test(databaseId??""),"Invalid production target variables");
  const base="/accounts/"+accountId, scripts=base+"/workers/scripts/"+worker;
  const [settings,domains,subdomain,schedules,deploymentList]=await Promise.all([
    api(scripts+"/settings"),api(base+"/workers/domains"),api(scripts+"/subdomain"),api(scripts+"/schedules"),api(scripts+"/deployments")
  ]);
  const plan=planProduction({accountId,databaseId,settings,domains,subdomain,schedules,deployments:deploymentList.deployments});
  const response=await fetch(origin+"/.well-known/mira-application",{redirect:"error",cache:"no-store",signal:AbortSignal.timeout(12000)});
  check(response.ok,"Live manifest unavailable during preflight");
  const live=await response.json();
  check(live.appId==="guanlan.tomz.io" && live.manifestRevision===plan.manifestRevision,"Live manifest does not match active binding");
  const {applicationManifest}=await import("../dist/mcp-unit.mjs");
  const candidate=applicationManifest({appId:"guanlan.tomz.io",origin,resource:origin+"/mcp",revision:plan.manifestRevision,clientId:origin+"/oauth-client",callback:origin+"/auth/callback"});
  const nextRevision=planManifestRevision(live,candidate);
  // This non-secret binding changes atomically with the Worker version, never via a separate live settings update.
  if(nextRevision!==plan.manifestRevision) plan.config.vars={GUANLAN_MANIFEST_REVISION:String(nextRevision)};
  candidate.manifestRevision=nextRevision;
  const backup=await api(base+"/d1/database/"+databaseId+"/time_travel/bookmark");
  check(typeof backup.bookmark==="string" && backup.bookmark.length>0,"Missing D1 rollback bookmark");
  await mkdir(directory,{recursive:true,mode:0o700});
  await writeFile(directory+"/wrangler.json",JSON.stringify(plan.config,null,2),{mode:0o600});
  await writeFile(directory+"/anchor.json",JSON.stringify({version:plan.rollbackVersion,bookmark:backup.bookmark,revision:nextRevision,manifest:candidate}),{mode:0o600});
  console.log("Production preflight OK; manifest revision "+plan.manifestRevision+" → "+nextRevision+"; rollback anchor recorded in Actions summary.");
  if(!plan.ownerBootstrapConfigured) console.log("Owner bootstrap secret is not configured; existing Owner login is unaffected.");
  if(process.env.GITHUB_STEP_SUMMARY) await writeFile(process.env.GITHUB_STEP_SUMMARY,
    "Previous Worker version: `"+plan.rollbackVersion+"`\n\nD1 pre-migration bookmark: `"+backup.bookmark+"`\n",{flag:"a"});
}

async function verifyActive() {
  requireProduction();
  const version=process.argv[3];
  check(uuid.test(version??""),"Missing deployed version ID");
  const active=await api("/accounts/"+process.env.CLOUDFLARE_ACCOUNT_ID+"/workers/scripts/"+worker+"/deployments");
  check(active.deployments?.[0]?.versions?.length===1 &&
    active.deployments[0].versions[0].version_id===version &&
    active.deployments[0].versions[0].percentage===100,"Candidate is not the active deployment; stop rather than roll back a different release");
  return version;
}

// Retry propagation only within a bounded window; every successful attempt must
// prove the actual response version and every unchanged critical contract.
export async function smokeCandidate({version,manifest,get,readAsset,verifyActive:active,attempts=8,pause=()=>new Promise(r=>setTimeout(r,5000)),report=()=>{}}) {
  const digest=bytes=>createHash("sha256").update(bytes).digest("hex");
  for(let attempt=1;attempt<=attempts;attempt++){
    await active(); // Never retry or roll back over another release.
    try {
      const h=await get("/health");
      check(h.status===200,"Health HTTP "+h.status);
      const health=await h.json();
      check(health.status==="ok","Health smoke failed");
      check(health.version===version,"HTTP Worker version has not converged");
      const m=await get("/.well-known/mira-application");
      check(m.status===200,"Manifest HTTP "+m.status);
      assert.deepEqual(await m.json(),manifest,"Manifest contract failed");
      const owner=await get("/owner/login");
      check(owner.status===200,"Owner entry HTTP "+owner.status);
      check((await owner.text()).includes("/guanlan-assets/management.js"),"Owner entry missing management script");
      const manage=await get("/manage/data");
      check(manage.status===401,"Management auth/configuration HTTP "+manage.status);
      for(const [path,type] of [["/guanlan-assets/management.js","javascript"],["/guanlan-assets/management.css","text/css"],[new URL(manifest.iconUrl).pathname,"image/png"]]){
        const asset=await get(path);
        check(asset.status===200,"Asset HTTP "+asset.status+": "+path);
        check(asset.headers.get("content-type")?.includes(type),"Asset content type mismatch: "+path);
        check(digest(Buffer.from(await asset.arrayBuffer()))===digest(await readAsset(path)),"Asset does not match candidate: "+path);
      }
      const final=await get("/health");
      check(final.status===200&&(await final.json()).version===version,"HTTP Worker version changed during smoke");
    } catch(error) {
      // Assertion diff may contain manifest values; log only the bounded reason.
      const reason=error instanceof assert.AssertionError?"Manifest contract failed":error instanceof Error?error.message:"Smoke failed";
      report("Smoke attempt "+attempt+"/"+attempts+": "+reason);
      if(attempt===attempts) fail(reason);
      await pause();
      continue;
    }
    await active();
    return;
  }
}

async function smoke() {
  const version=await verifyActive();
  const anchor=JSON.parse(await readFile(directory+"/anchor.json","utf8"));
  await smokeCandidate({version,manifest:anchor.manifest,verifyActive,report:console.log,
    get:path=>fetch(origin+path,{redirect:"manual",cache:"no-store",signal:AbortSignal.timeout(12000)}),
    readAsset:path=>readFile("dist/web"+path)});
  console.log("Production smoke OK: "+version);
  if(process.env.GITHUB_STEP_SUMMARY) await writeFile(process.env.GITHUB_STEP_SUMMARY,
    "\nActive Worker version: \`"+version+"\` · exact HTTP version, health, manifest, Owner entry, auth denial and asset digests verified.\n",{flag:"a"});
}

if(process.argv[1] && import.meta.url===pathToFileURL(resolve(process.argv[1])).href) {
  try {
    if(process.argv[2]==="prepare") await prepare();
    else if(process.argv[2]==="smoke") await smoke();
    else if(process.argv[2]==="verify-active") await verifyActive();
    else fail("Expected prepare or smoke");
  } catch(error) {
    // Never print raw HTTP bodies, bindings or credential values.
    console.error(error instanceof Error ? error.message : "Production release check failed");
    process.exitCode=1;
  }
}
