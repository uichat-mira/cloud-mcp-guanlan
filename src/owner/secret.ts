import { digest,randomToken,type OwnerRow } from "./credentials";
export type AppSecretState = {kind:"bootstrap"|"rotated"; version:number; rotatedAt:string|null};
type SecretRow={app_id:string;digest:string;version:number;rotated_at:string};
export async function currentSecret(db:D1Database,appId:string):Promise<SecretRow|null>{
  const row=await db.prepare("SELECT app_id,digest,version,rotated_at FROM guanlan_app_secret WHERE id=1").first<SecretRow>();
  if(row&&(row.app_id!==appId||!/^([a-f0-9]{64})$/.test(row.digest)))throw new Error("invalid_secret_state");
  return row;
}
export async function secretStatus(db:D1Database,appId:string):Promise<AppSecretState>{
  const row=await currentSecret(db,appId);
  return row?{kind:"rotated",version:row.version,rotatedAt:row.rotated_at}:{kind:"bootstrap",version:0,rotatedAt:null};
}
export async function rotateSecret(db:D1Database,owner:OwnerRow,expectedVersion:number){
  const secret=randomToken(),hash=await digest(secret),stamp=new Date().toISOString();
  // Both credential version and expected secret version must still be current.
  const result=await db.prepare(`INSERT INTO guanlan_app_secret(id,app_id,digest,version,rotated_at)
    SELECT 1,?,?,1,? FROM guanlan_owner WHERE id=1 AND app_id=? AND version=? AND must_change=0
    AND (?=0 OR EXISTS(SELECT 1 FROM guanlan_app_secret WHERE id=1 AND version=?))
    ON CONFLICT(id) DO UPDATE SET digest=excluded.digest,version=guanlan_app_secret.version+1,rotated_at=excluded.rotated_at
    WHERE guanlan_app_secret.app_id=excluded.app_id AND guanlan_app_secret.version=?`)
    .bind(owner.app_id,hash,stamp,owner.app_id,owner.version,expectedVersion,expectedVersion,expectedVersion).run();
  if(result.meta.changes!==1)return null;
  return {secret,state:{kind:"rotated",version:expectedVersion+1,rotatedAt:stamp}};
}
