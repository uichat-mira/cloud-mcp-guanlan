import { OWNER_PREFIX } from "../owner/credentials";
import { resolveApplicationInstance, type ApplicationEnv } from "../application/instance";
import type { GuanlanPrincipal } from "../mcp/auth";
import { subjectFromPrincipal } from "../subscriptions";

export const MANAGEMENT_PATH = "/manage";
export const MANAGEMENT_DATA_PATH = "/manage/data";
export const MANAGEMENT_SUBSCRIPTIONS_PATH = "/manage/subscriptions";
export const MANAGEMENT_LOGOUT_PATH = "/manage/logout";
export const MANAGEMENT_SESSION_COOKIE = "__Host-guanlan_manage";
export const GUANLAN_MANAGE_SCOPE = "guanlan.manage";

const SECRET_PATTERN = /^[A-Za-z0-9_-]{43,128}$/;
const TOKEN_PATTERN = /^mas_v1\.[A-Za-z0-9_-]{22}\.[A-Za-z0-9_-]{43}$/;
const encoder = new TextEncoder();

export type ManagementSessionEnv = ApplicationEnv & {
  GUANLAN_WEB_SESSION_SECRET?: string;
  CLOUD_AUTH_ISSUER?: string;
};

export type ConfirmedApplicationIdentity = {
  readonly issuer: "mira:cloud-auth";
  readonly subject: string;
  readonly audience: string;
  readonly appId: string;
  readonly expiresAt: string;
};

export type ManagementAuthority = "account" | "consumer";
export type ManagementSession =
  | {
      readonly ok: true;
      readonly principal: GuanlanPrincipal;
      readonly authorities: readonly ManagementAuthority[];
      readonly expiresAt: number;
      /** Server-internal only; never project into management responses. */
      readonly accessToken: string;
    }
  | {
      readonly ok: false;
      readonly failure: "not_configured" | "missing" | "invalid" | "expired" | "upstream_unavailable";
    };

export function resolveMiraIdOrigin(raw: string | undefined): string | null {
  try {
    const url = new URL(raw ?? "");
    return url.protocol === "https:" && !url.username && !url.password &&
      url.pathname === "/" && !url.search && !url.hash ? url.origin : null;
  } catch { return null; }
}

function base64url(bytes: Uint8Array): string {
  return btoa(Array.from(bytes, byte => String.fromCharCode(byte)).join(""))
    .replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
}

function decode(value: string): Uint8Array<ArrayBuffer> | null {
  if (!/^[A-Za-z0-9_-]+$/u.test(value)) return null;
  try {
    const bytes = Uint8Array.from(atob(value.replaceAll("-", "+").replaceAll("_", "/") +
      "=".repeat((4 - value.length % 4) % 4)), c => c.charCodeAt(0));
    return base64url(bytes) === value ? bytes : null;
  } catch { return null; }
}

function config(env: ManagementSessionEnv) {
  const instance = resolveApplicationInstance(env);
  const issuer = resolveMiraIdOrigin(env.CLOUD_AUTH_ISSUER);
  const secret = env.GUANLAN_WEB_SESSION_SECRET;
  if (!instance || !issuer || !secret || !SECRET_PATTERN.test(secret)) return null;
  return {instance, issuer, secret, aad:encoder.encode(JSON.stringify([
    "guanlan-management-v2", instance.appId, instance.origin, instance.revision, issuer
  ]))};
}

type Config = NonNullable<ReturnType<typeof config>>;

async function encryptionKey(secret:string): Promise<CryptoKey> {
  // Separate the AEAD key domain from historical HMAC usage.
  const material = await crypto.subtle.importKey("raw",encoder.encode(secret),"HKDF",false,["deriveKey"]);
  return crypto.subtle.deriveKey({name:"HKDF",hash:"SHA-256",salt:encoder.encode("guanlan-management-v2"),
    info:encoder.encode("application-session-cookie")},material,{name:"AES-GCM",length:256},false,["encrypt","decrypt"]);
}

function sessionCookie(value: string, maxAge: number): string {
  return `${MANAGEMENT_SESSION_COOKIE}=${value}; Path=/; Max-Age=${Math.max(0,maxAge)}; HttpOnly; Secure; SameSite=Lax`;
}

export function clearManagementSessionCookie(headers: Headers): void {
  headers.append("set-cookie", sessionCookie("",0));
}

function readUniqueCookie(request: Request): string | null {
  const values = (request.headers.get("cookie") ?? "").split(";").map(x=>x.trim())
    .filter(x=>x.startsWith(MANAGEMENT_SESSION_COOKIE+"=")).map(x=>x.slice(MANAGEMENT_SESSION_COOKIE.length+1));
  return values.length===1 ? values[0]! : null;
}

function principalFromIdentity(identity:unknown, cfg:Config, now:number):GuanlanPrincipal|null {
  if (!identity || typeof identity!=="object" || Array.isArray(identity)) return null;
  const i=identity as Record<string,unknown>;
  if (i.issuer!=="mira:cloud-auth" || i.audience!==cfg.instance.clientId || i.appId!==cfg.instance.appId ||
      typeof i.subject!=="string" || i.subject.startsWith(OWNER_PREFIX) || typeof i.expiresAt!=="string") return null;
  const expiry=Date.parse(i.expiresAt);
  if (!Number.isFinite(expiry) || expiry<=now || expiry>now+3_605_000) return null;
  const principal:GuanlanPrincipal={accountId:i.subject,consumerId:i.subject,scopes:[GUANLAN_MANAGE_SCOPE],
    issuer:i.issuer,audience:i.audience as string,expiresAt:Math.floor(expiry/1000)};
  try { subjectFromPrincipal(principal); } catch { return null; }
  return principal;
}

export async function issueManagementSessionCookie(
  headers:Headers, identity:ConfirmedApplicationIdentity, env:ManagementSessionEnv,
  accessToken:string, now=Date.now(),
):Promise<boolean> {
  const cfg=config(env);
  if (!cfg || !TOKEN_PATTERN.test(accessToken) || !principalFromIdentity(identity,cfg,now)) return false;
  const expiresAt=Date.parse(identity.expiresAt);
  const maxAge=Math.floor((expiresAt-now)/1000);
  if (maxAge<=0) return false;
  const iv=crypto.getRandomValues(new Uint8Array(12));
  const payload=encoder.encode(JSON.stringify({token:accessToken,subject:identity.subject,expiresAt:identity.expiresAt}));
  const sealed=await crypto.subtle.encrypt({name:"AES-GCM",iv,additionalData:cfg.aad},await encryptionKey(cfg.secret),payload);
  headers.append("set-cookie",sessionCookie("v2."+base64url(iv)+"."+base64url(new Uint8Array(sealed)),maxAge));
  return true;
}

export async function readManagementSession(
  request:Request, env:ManagementSessionEnv, now=Date.now(), fetchFn:typeof fetch=fetch,
):Promise<ManagementSession> {
  const cfg=config(env);
  if (!cfg) return {ok:false,failure:"not_configured"};
  const raw=readUniqueCookie(request);
  if (!raw) return {ok:false,failure:"missing"};
  const parts=raw.split(".");
  if (raw.length>2048 || parts.length!==3 || parts[0]!=="v2") return {ok:false,failure:"invalid"};
  const iv=decode(parts[1]!), sealed=decode(parts[2]!);
  if (!iv || iv.length!==12 || !sealed) return {ok:false,failure:"invalid"};
  let payload:{token:string;subject:string;expiresAt:string};
  try {
    const plain=await crypto.subtle.decrypt({name:"AES-GCM",iv,additionalData:cfg.aad},await encryptionKey(cfg.secret),sealed);
    payload=JSON.parse(new TextDecoder().decode(plain));
    if (!payload || !TOKEN_PATTERN.test(payload.token) || typeof payload.subject!=="string" ||
        typeof payload.expiresAt!=="string" || !Number.isFinite(Date.parse(payload.expiresAt))) throw new Error("invalid");
  } catch { return {ok:false,failure:"invalid"}; }
  if (Date.parse(payload.expiresAt)<=now) return {ok:false,failure:"expired"};
  try {
    const response=await fetchFn(new URL("/v1/oauth/application-session",cfg.issuer),{
      method:"GET",headers:{authorization:`Bearer ${payload.token}`},redirect:"manual",signal:AbortSignal.timeout(5000)
    });
    if (response.status===401 || response.status===403 || response.status===404) return {ok:false,failure:"invalid"};
    if (!response.ok) return {ok:false,failure:"upstream_unavailable"};
    const identity=await response.json() as ConfirmedApplicationIdentity;
    const principal=principalFromIdentity(identity,cfg,now);
    if (!principal || identity.subject!==payload.subject || identity.expiresAt!==payload.expiresAt)
      return {ok:false,failure:"invalid"};
    return {ok:true,principal,authorities:["account","consumer"],expiresAt:principal.expiresAt,accessToken:payload.token};
  } catch { return {ok:false,failure:"upstream_unavailable"}; }
}

export async function revokeManagementSession(accessToken:string,env:ManagementSessionEnv,fetchFn:typeof fetch=fetch):Promise<boolean> {
  const cfg=config(env);
  if (!cfg || !TOKEN_PATTERN.test(accessToken)) return false;
  try {
    const response=await fetchFn(new URL("/v1/oauth/application-session/logout",cfg.issuer),{
      method:"POST",headers:{authorization:`Bearer ${accessToken}`},redirect:"manual",signal:AbortSignal.timeout(5000)
    });
    return response.status===204 || response.status===401 || response.status===403;
  } catch { return false; }
}
