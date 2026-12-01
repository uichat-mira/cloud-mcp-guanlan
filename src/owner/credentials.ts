export const OWNER_PREFIX = "local-owner:";
export const OWNER_COOKIE = "__Host-guanlan_owner";
const ITERATIONS = 100_000;
const TTL_SECONDS = 8 * 60 * 60;
const encoder = new TextEncoder();
export type OwnerEnv = { DB: D1Database; GUANLAN_OWNER_INITIAL_PASSWORD?: string };
export type OwnerRow = { app_id: string; account_id: string; salt: string; password_hash: string; version: number; must_change: number };

export function hex(bytes: Uint8Array): string {
  return Array.from(bytes, b => b.toString(16).padStart(2,"0")).join("");
}
export function randomToken(): string { return hex(crypto.getRandomValues(new Uint8Array(32))); }
export async function digest(text: string): Promise<string> {
  return hex(new Uint8Array(await crypto.subtle.digest("SHA-256",encoder.encode(text))));
}
function equal(a: string,b: string): boolean {
  if(a.length!==b.length) return false;
  let diff=0;
  for(let i=0;i<a.length;i++) diff |= a.charCodeAt(i)^b.charCodeAt(i);
  return diff===0;
}
async function passwordHash(password: string,salt: string): Promise<string> {
  const key=await crypto.subtle.importKey("raw",encoder.encode(password),"PBKDF2",false,["deriveBits"]);
  return hex(new Uint8Array(await crypto.subtle.deriveBits({name:"PBKDF2",hash:"SHA-256",salt:encoder.encode(salt),iterations:ITERATIONS},key,256)));
}
export const validPassword = (password: string) => password.length>=12 && password.length<=200;
export async function verifyPassword(row: OwnerRow,password: string): Promise<boolean> {
  return validPassword(password) && equal(await passwordHash(password,row.salt),row.password_hash);
}
export async function ownerRow(db: D1Database): Promise<OwnerRow|null> {
  return db.prepare("SELECT app_id, account_id, salt, password_hash, version, must_change FROM guanlan_owner WHERE id=1").first<OwnerRow>();
}
export async function locked(db: D1Database): Promise<boolean> {
  const row=await db.prepare("SELECT locked_until FROM guanlan_owner_throttle WHERE id=1").first<{locked_until:number}>();
  return (row?.locked_until??0)>Date.now();
}
export async function recordFailure(db: D1Database) {
  const now=Date.now(), cutoff=now-300_000;
  await db.prepare(`INSERT INTO guanlan_owner_throttle VALUES(1,?,1,0)
    ON CONFLICT(id) DO UPDATE SET failures=CASE WHEN window_at<=? THEN 1 ELSE failures+1 END,
    locked_until=CASE WHEN window_at>? AND failures+1>=5 THEN MAX(locked_until,?) ELSE 0 END,
    window_at=CASE WHEN window_at<=? THEN ? ELSE window_at END`).bind(now,cutoff,cutoff,now+300_000,cutoff,now).run();
}
export async function clearFailures(db: D1Database) { await db.prepare("DELETE FROM guanlan_owner_throttle WHERE id=1").run(); }
export async function authenticateOwner(env: OwnerEnv, appId: string, login: string,password: string): Promise<OwnerRow|null> {
  if(await locked(env.DB)) return null;
  const deny=async()=>{await recordFailure(env.DB);return null;};
  if(login!=="admin"||!validPassword(password)) return deny();
  let row=await ownerRow(env.DB);
  if(!row){
    const initial=env.GUANLAN_OWNER_INITIAL_PASSWORD;
    if(!initial||!validPassword(initial)||!equal(await digest(initial),await digest(password))) return deny();
    const accountId=OWNER_PREFIX+crypto.randomUUID();
    const salt=randomToken();
    const hash=await passwordHash(password,salt);
    const stamp=new Date().toISOString();
    // The singleton insert is the authority; only its winning account is provisioned.
    await env.DB.batch([
      env.DB.prepare("INSERT OR IGNORE INTO guanlan_owner(id,app_id,account_id,salt,password_hash) VALUES(1,?,?,?,?)").bind(appId,accountId,salt,hash),
      env.DB.prepare("INSERT OR IGNORE INTO guanlan_accounts SELECT account_id,? FROM guanlan_owner WHERE id=1 AND app_id=?").bind(stamp,appId),
      env.DB.prepare("INSERT OR IGNORE INTO guanlan_consumers SELECT account_id,account_id,? FROM guanlan_owner WHERE id=1 AND app_id=?").bind(stamp,appId)
    ]);
    row=await ownerRow(env.DB);
  }
  if(!row||row.app_id!==appId||!await verifyPassword(row,password))return deny();
  await clearFailures(env.DB);return row;
}
export async function changeOwnerPassword(db:D1Database,row:OwnerRow,password:string):Promise<boolean>{
  const salt=randomToken(),hash=await passwordHash(password,salt);
  const result=await db.prepare("UPDATE guanlan_owner SET salt=?,password_hash=?,version=version+1,must_change=0 WHERE id=1 AND version=? AND app_id=?").bind(salt,hash,row.version,row.app_id).run();
  return result.meta.changes===1;
}
function cookie(value:string,age:number){return OWNER_COOKIE+"="+value+"; Path=/; Max-Age="+age+"; Secure; HttpOnly; SameSite=Lax";}
function tokenFrom(request:Request):string|null {
  const values=(request.headers.get("cookie")??"").split(";").map(x=>x.trim()).filter(x=>x.startsWith(OWNER_COOKIE+"=")).map(x=>x.slice(OWNER_COOKIE.length+1));
  return values.length===1&&/^[a-f0-9]{64}$/.test(values[0]!)?values[0]!:null;
}
export async function issueOwnerSession(db:D1Database,row:OwnerRow,headers:Headers) {
  const token=randomToken(), now=Date.now();
  const results=await db.batch([
    db.prepare("DELETE FROM guanlan_owner_sessions WHERE expires_at<=? OR credential_version<?").bind(now,row.version),
    db.prepare("INSERT INTO guanlan_owner_sessions SELECT ?,version,? FROM guanlan_owner WHERE id=1 AND version=? AND app_id=?").bind(await digest(token),now+TTL_SECONDS*1000,row.version,row.app_id)
  ]);
  if(results[1]?.meta.changes!==1)throw new Error("owner_credential_changed");
  headers.append("set-cookie",cookie(token,TTL_SECONDS));
}
export async function readOwnerSession(request:Request,db:D1Database,appId:string):Promise<(OwnerRow & {expires_at:number})|null>{
  const token=tokenFrom(request);
  if(!token)return null;
  return db.prepare(`SELECT o.app_id,o.account_id,o.salt,o.password_hash,o.version,o.must_change,s.expires_at FROM guanlan_owner o
    JOIN guanlan_owner_sessions s ON s.credential_version=o.version WHERE o.id=1 AND o.app_id=? AND s.token_hash=? AND s.expires_at>?`).bind(appId,await digest(token),Date.now()).first<OwnerRow & {expires_at:number}>();
}
export async function clearOwnerSession(request:Request,db:D1Database,headers:Headers){
  const token=tokenFrom(request);
  if(token)await db.prepare("DELETE FROM guanlan_owner_sessions WHERE token_hash=?").bind(await digest(token)).run();
  headers.append("set-cookie",cookie("",0));
}
