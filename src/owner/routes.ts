import { resolveApplicationInstance,type ApplicationEnv } from "../application/instance";
import { renderManagementPage } from "../manage/page";
import { clearManagementSessionCookie } from "../manage/session";
import { authenticateOwner,changeOwnerPassword,clearFailures,clearOwnerSession,issueOwnerSession,locked,ownerRow,readOwnerSession,recordFailure,validPassword,verifyPassword,type OwnerEnv } from "./credentials";
import { rotateSecret,secretStatus } from "./secret";

export type OwnerRouteEnv=OwnerEnv&ApplicationEnv;
export const ownerPaths=["/owner/login","/owner/session","/owner/password","/owner/application","/owner/application/rotate"] as const;
function headers(type="application/json; charset=utf-8"){
  return new Headers({"content-type":type,"cache-control":"no-store","pragma":"no-cache","x-content-type-options":"nosniff","referrer-policy":"no-referrer","content-security-policy":"default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; connect-src 'self'; img-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'"});
}
function json(value:unknown,status=200,h=headers()){return new Response(JSON.stringify(value),{status,headers:h});}
const deny=()=>json({error:"owner_required",message:"需要有效的管理员身份。"},403);
const invalid=()=>json({error:"invalid_input",message:"请检查输入。"},400);
async function form(request:Request,keys:readonly string[]):Promise<URLSearchParams|null>{
  if(request.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase()!=="application/x-www-form-urlencoded")return null;
  const reader=request.body?.getReader();if(!reader)return null;
  let bytes=0,body="";const decoder=new TextDecoder("utf-8",{fatal:true});
  try{
    while(true){const c=await reader.read();if(c.done)break;bytes+=c.value.byteLength;if(bytes>4096){await reader.cancel();return null;}body+=decoder.decode(c.value,{stream:true});}
    const p=new URLSearchParams(body+decoder.decode());
    let count=0;p.forEach(()=>{count++});
    if(count!==keys.length||!keys.every(k=>p.getAll(k).length===1))return null;
    return p;
  }catch{return null;}finally{reader.releaseLock();}
}
export async function handleOwnerRequest(request:Request,env:OwnerRouteEnv):Promise<Response>{
  const url=new URL(request.url),instance=resolveApplicationInstance(env);
  if(!instance||url.origin!==instance.origin)return json({error:"not_found"},404);
  try{
    if(url.pathname==="/owner/login"&&request.method==="GET")return new Response(renderManagementPage(),{headers:headers("text/html; charset=utf-8")});
    // The public login document ignores navigation query parameters; API routes remain strict.
    if(url.search)return json({error:"not_found"},404);
    if(request.method==="POST"&&request.headers.get("origin")!==instance.origin)return deny();
    if(url.pathname==="/owner/login"&&request.method==="POST"){
      const fields=await form(request,["login","password"]);if(!fields)return invalid();
      const row=await authenticateOwner(env,instance.appId,fields.get("login")!,fields.get("password")!);
      if(!row)return json({error:"invalid_credentials",message:"管理员账号或密码不正确、尚未配置初始密码，或尝试次数过多。"},401);
      const h=headers();await clearOwnerSession(request,env.DB,h);clearManagementSessionCookie(h);await issueOwnerSession(env.DB,row,h);
      return json({mustChange:row.must_change===1},200,h);
    }
    const owner=await readOwnerSession(request,env.DB,instance.appId);
    if(!owner)return deny();
    if(url.pathname==="/owner/session"&&request.method==="GET")return json({mustChange:owner.must_change===1});
    if(url.pathname==="/owner/password"&&request.method==="POST"){
      const fields=await form(request,["password","newPassword"]);if(!fields)return invalid();
      const current=fields.get("password")!,next=fields.get("newPassword")!;
      if(!validPassword(next)||current===next)return json({error:"invalid_password",message:"新密码至少 12 个字符，且不得与当前密码相同。"},400);
      if(await locked(env.DB)||!await verifyPassword(owner,current)){await recordFailure(env.DB);return deny();}
      if(!await changeOwnerPassword(env.DB,owner,next))return json({error:"conflict",message:"凭据已变化，请重新登录。"},409);
      const updated=await ownerRow(env.DB);if(!updated||updated.version!==owner.version+1)return deny();
      const h=headers();await clearFailures(env.DB);await clearOwnerSession(request,env.DB,h);await issueOwnerSession(env.DB,updated,h);
      return json({ok:true},200,h);
    }
    if(owner.must_change!==0)return deny();
    if(url.pathname==="/owner/application"&&request.method==="GET")return json({name:"观澜 Guanlan",appId:instance.appId,origin:instance.origin,secret:await secretStatus(env.DB,instance.appId)});
    if(url.pathname==="/owner/application/rotate"&&request.method==="POST"){
      const fields=await form(request,["password","version"]);if(!fields)return invalid();
      const version=Number(fields.get("version"));
      if(!/^(0|[1-9][0-9]{0,8})$/.test(fields.get("version")!)||!Number.isSafeInteger(version))return invalid();
      if(await locked(env.DB)||!await verifyPassword(owner,fields.get("password")!)){await recordFailure(env.DB);return deny();}
      const result=await rotateSecret(env.DB,owner,version);
      if(!result)return json({error:"conflict",message:"AppSecret 状态已变化，请刷新后重试。"},409);
      return json(result);
    }
    return json({error:"method_not_allowed"},405);
  }catch{return json({error:"owner_storage_unavailable",message:"实例管理暂不可用。"},503);}
}
