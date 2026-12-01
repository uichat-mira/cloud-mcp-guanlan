import { useEffect,useState,type FormEvent } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { changePassword,loginOwner,logout,readOwnerStatus,readApplication,rotateAppSecret,ManagementApiError,type ApplicationInfo } from "./api";

const message=(e:unknown)=>e instanceof Error?e.message:"操作失败，请重试。";

function PasswordFields({current,setCurrent,next,setNext,disabled}:{
  current:string;setCurrent:(v:string)=>void;next:string;setNext:(v:string)=>void;disabled:boolean
}){
  return <><label className="field">当前密码<input type="password" autoComplete="current-password" required value={current} disabled={disabled} onChange={e=>setCurrent(e.target.value)}/></label>
  <label className="field">新密码<input type="password" autoComplete="new-password" required minLength={12} maxLength={200} value={next} disabled={disabled} onChange={e=>setNext(e.target.value)}/></label></>;
}

export function OwnerLogin(){
  const [mode,setMode]=useState<"login"|"change">("login"),[login,setLogin]=useState("admin"),[password,setPassword]=useState(""),[next,setNext]=useState(""),[error,setError]=useState(""),[busy,setBusy]=useState(false);
  const [checking,setChecking]=useState(true),[preview,setPreview]=useState(false);
  useEffect(()=>{
    let active=true;
    void readOwnerStatus().then(r=>{
      if(!active)return;
      if(r.preview){setPreview(true);return;}
      if(r.data.mustChange)setMode("change");else window.location.replace("/manage");
    }).catch(e=>{if(active&&!(e instanceof ManagementApiError&&e.status===403))setError(message(e));})
      .finally(()=>{if(active)setChecking(false);});
    return()=>{active=false;};
  },[]);
  async function submit(event:FormEvent){
    event.preventDefault();if(busy||checking||preview)return;setBusy(true);setError("");
    try{
      if(mode==="change"){await changePassword(password,next);window.location.replace("/manage");}
      else {const r=await loginOwner(login,password);if(r.data.mustChange){setMode("change");setPassword("");}else window.location.replace("/manage");}
    }catch(e){setError(message(e));}finally{setBusy(false);setPassword("");setNext("");}
  }
  async function cancelChange(){
    if(busy||checking||preview)return;
    setBusy(true);setError("");
    try{await logout();window.location.replace("/");}
    catch(e){setError(message(e));}finally{setBusy(false);}
  }
  return <>{preview&&<div className="preview-banner">视觉预览 · 不接受真实账号或密码</div>}<main className="manage-shell"><header className="manage-top"><a className="manage-brand" href="/"><img src="/brand/icon/icon-120.png" alt=""/><span>观澜</span></a><a href={preview?"/manage":"/auth/start"}>{preview?"返回预览":"Mira ID 登录"}</a></header>
    <div className="owner-login"><h2>{mode==="login"?"管理员登录":"设置新密码"}</h2>
      {mode==="login"?<p className="effective">管理当前观澜实例。首次登录请使用部署时设置的管理员初始密码。</p>:<p className="effective">首次登录必须修改初始密码，新密码至少 12 个字符。</p>}
      <form className="owner-form" onSubmit={e=>void submit(e)}>
        {mode==="login"?<><label className="field">账号<input value={login} autoComplete="username" required onChange={e=>setLogin(e.target.value)} disabled={busy||checking||preview}/></label>
          <label className="field">密码<input type="password" autoComplete="current-password" required value={password} onChange={e=>setPassword(e.target.value)} disabled={busy||checking||preview}/></label></>:
          <PasswordFields current={password} setCurrent={setPassword} next={next} setNext={setNext} disabled={busy||checking||preview}/>}
        {error&&<p role="alert" className="notice">{error}</p>}<button className="primary" disabled={busy||checking||preview}>{mode==="login"?"登录":"保存密码"}</button>
        {mode==="change"&&<button type="button" className="text-action" disabled={busy||checking||preview} onClick={()=>void cancelChange()}>退出登录</button>}
      </form>
    </div></main></>;
}

export function Applications({preview}:{preview:boolean}){
  const [info,setInfo]=useState<ApplicationInfo|null>(null),[error,setError]=useState(""),[dialog,setDialog]=useState(false);
  const [password,setPassword]=useState(""),[revealed,setRevealed]=useState(""),[busy,setBusy]=useState(false),[copied,setCopied]=useState<"appId"|"secret"|null>(null);
  useEffect(()=>{let active=true;void readApplication().then(r=>{if(active)setInfo(r.data);}).catch(e=>{if(active)setError(message(e));});return()=>{active=false;};},[]);
  useEffect(()=>{const clear=()=>{setRevealed("");setPassword("");};window.addEventListener("pagehide",clear);return()=>window.removeEventListener("pagehide",clear);},[]);
  function close(){if(busy)return;setDialog(false);setPassword("");setRevealed("");setCopied(null);setError("");}
  function open(){setError("");setPassword("");setRevealed("");setCopied(null);setDialog(true);}
  async function copy(value:string,kind:"appId"|"secret"){try{await navigator.clipboard.writeText(value);setError("");setCopied(kind);}catch{setError("无法复制，请手动选择文本。");}}
  async function submit(e:FormEvent){
    e.preventDefault();if(preview||busy||!info)return;setBusy(true);setError("");
    try{
      const r=await rotateAppSecret(password,info.secret.version);setInfo({...info,secret:r.data.state});setRevealed(r.data.secret);
    }catch(e){
      setError(message(e));
      if(e instanceof ManagementApiError&&e.status===409){
        try{const fresh=await readApplication();setInfo(fresh.data);setError("密钥状态已刷新，请重新确认轮换。");}
        catch{setError("密钥状态无法刷新，请关闭弹窗并重新进入应用页。");}
      }
    }finally{setBusy(false);setPassword("");}
  }
  if(!info)return <p role={error?"alert":"status"}>{error||"正在读取实例…"}</p>;
  return <>
    <section className="instance-fields" aria-label="当前应用实例">
      <div className="credential-field">
        <span className="credential-label">APP_ID</span>
        <div className="credential-value"><span>{info.appId}</span><button className="text-action" onClick={()=>void copy(info.appId,"appId")}>{copied==="appId"?"已复制":"复制"}</button></div>
      </div>
      <div className="credential-field">
        <span className="credential-label">Origin</span>
        <div className="credential-value"><a href={info.origin} target="_blank" rel="noreferrer">{info.origin}</a></div>
      </div>
      <div className="credential-field">
        <span className="credential-label">AppSecret</span>
        <div className="credential-value"><span aria-label="密钥明文不可恢复">••••••••••••••••</span><button className="text-action" aria-label="轮换 AppSecret" onClick={open}>轮换</button></div>
        <p className="credential-note">用于向 Mira ID 证明当前实例的管理权。</p>
        <p className="credential-note">{info.secret.kind==="bootstrap"?"当前为部署初始密钥，明文不可恢复。如未保存，请轮换并复制新密钥。":"当前密钥已轮换，明文仅生成时显示。遗失后请重新轮换。"}{info.secret.rotatedAt&&" 最近轮换："+new Date(info.secret.rotatedAt).toLocaleString("zh-CN")}</p>
      </div>
      {error&&!dialog&&<p role="alert" className="effective">{error}</p>}
    </section>
    <Dialog.Root open={dialog} onOpenChange={v=>{if(!v)close();}}>
      {dialog&&<Dialog.Portal><Dialog.Overlay className="modal-backdrop"/><Dialog.Content className="management-modal" onEscapeKeyDown={e=>{if(busy)e.preventDefault();}} onInteractOutside={e=>{if(busy)e.preventDefault();}}>
      <header className="modal-header"><div><Dialog.Title>{revealed?"新的 AppSecret":"轮换 AppSecret"}</Dialog.Title><Dialog.Description>{revealed?"明文仅本次显示，请妥善保存。":"旧 AppSecret 将立即失效，既有 Mira ID 授权不受影响。"}</Dialog.Description></div><Dialog.Close className="modal-close" aria-label="关闭弹窗" disabled={busy}>×</Dialog.Close></header>
      <div className="modal-body">
        {revealed?<><code className="secret-value">{revealed}</code>{error&&<p role="alert" className="notice">{error}</p>}<button className="primary" onClick={()=>void copy(revealed,"secret")}>{copied==="secret"?"已复制":"复制 AppSecret"}</button></>:
        <form className="owner-form" onSubmit={e=>void submit(e)}>
          <label className="field">管理员密码<input type="password" autoComplete="current-password" required value={password} disabled={busy||preview} onChange={e=>setPassword(e.target.value)}/></label>
          {preview&&<p className="effective">视觉预览，不能执行实际操作。</p>}
          {error&&<p role="alert" className="notice">{error}</p>}
          <button className="primary" disabled={busy||preview}>确认轮换</button>
        </form>}
      </div><footer className="modal-footer"><Dialog.Close className="ghost-btn" disabled={busy}>关闭</Dialog.Close></footer>
      </Dialog.Content></Dialog.Portal>}
    </Dialog.Root>
  </>;
}


export function OwnerPassword({preview}:{preview:boolean}){
  const [open,setOpen]=useState(false),[password,setPassword]=useState(""),[next,setNext]=useState(""),[error,setError]=useState(""),[busy,setBusy]=useState(false),[saved,setSaved]=useState(false);
  function clear(){setPassword("");setNext("");setError("");}
  useEffect(()=>{window.addEventListener("pagehide",clear);return()=>window.removeEventListener("pagehide",clear);},[]);
  function changeOpen(value:boolean){if(busy)return;clear();setOpen(value);if(value)setSaved(false);}
  async function submit(e:FormEvent){
    e.preventDefault();if(preview||busy)return;setBusy(true);setError("");
    try{await changePassword(password,next);setOpen(false);setSaved(true);}
    catch(e){setError(message(e));}finally{setBusy(false);setPassword("");setNext("");}
  }
  return <div className="owner-password">
    <Dialog.Root open={open} onOpenChange={changeOpen}>
      <Dialog.Trigger asChild><button className="text-action">修改管理员密码</button></Dialog.Trigger>
      <Dialog.Portal><Dialog.Overlay className="modal-backdrop"/><Dialog.Content className="management-modal" onEscapeKeyDown={e=>{if(busy)e.preventDefault();}} onInteractOutside={e=>{if(busy)e.preventDefault();}}>
        <header className="modal-header"><div><Dialog.Title>修改管理员密码</Dialog.Title><Dialog.Description>旧会话将失效。</Dialog.Description></div><Dialog.Close className="modal-close" aria-label="关闭弹窗" disabled={busy}>×</Dialog.Close></header>
        <div className="modal-body"><form className="owner-form" onSubmit={e=>void submit(e)}>
          <PasswordFields current={password} setCurrent={setPassword} next={next} setNext={setNext} disabled={busy||preview}/>
          {preview&&<p className="effective">视觉预览，不能执行实际操作。</p>}
          {error&&<p role="alert" className="notice">{error}</p>}
          <button className="primary" disabled={busy||preview}>保存密码</button>
        </form></div>
        <footer className="modal-footer"><Dialog.Close className="ghost-btn" disabled={busy}>关闭</Dialog.Close></footer>
      </Dialog.Content></Dialog.Portal>
    </Dialog.Root>
    {saved&&<p role="status" className="effective">密码已更新。</p>}
  </div>;
}
