import { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import * as Dialog from "@radix-ui/react-dialog";
import { isManagementTab, managementTabs, type ManagementTab } from "../manage/view";
import type { ManagementSnapshot } from "../manage/service";
import { changeSubscription, logout, ManagementApiError, readSnapshot, type SubscriptionMutation } from "./api";
import { HealthDetails, originLabel, SourceRow, SubscriptionDetails } from "./Source";
import { Applications,OwnerLogin,OwnerPassword } from "./Owner";
import "./management.css";

type Modal = { kind: "subscription" | "health"; source: string };
const maskId = (value: string) => value.length <= 14 ? value : value.slice(0, 8) + "…" + value.slice(-4);
const errorMessage = (error: unknown) => error instanceof Error ? error.message : "请求失败，请重试。";
function initialTab(): ManagementTab {
  const value = new URLSearchParams(window.location.search).get("tab");
  return isManagementTab(value) ? value : "subscriptions";
}

function App() {
  const [tab, setTab] = useState<ManagementTab>(initialTab);
  const [snapshot, setSnapshot] = useState<ManagementSnapshot | null>(null);
  const [preview, setPreview] = useState(false);
  const [error, setError] = useState("");
  const [expired, setExpired] = useState(false);
  const [notice, setNotice] = useState("");
  const [modal, setModal] = useState<Modal | null>(null);
  const [modalError, setModalError] = useState("");
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const trigger = useRef<HTMLElement | null>(null);
  const inFlight = useRef(false);

  function report(error: unknown, target: (message: string) => void) {
    if (error instanceof ManagementApiError && error.status === 401) {
      setExpired(true); setSnapshot(null); setModal(null);
      setError("会话已失效，请重新通过 Mira ID 登录。");
    } else target(errorMessage(error));
  }

  async function refresh() {
    setLoading(true); setError("");
    try {
      const result = await readSnapshot();
      setSnapshot(result.data); setPreview(result.preview); setExpired(false);
      if(result.data.role!=="owner")setTab(t=>t==="applications"?"subscriptions":t);
    } catch (error) {
      setSnapshot(null); report(error, setError);
    } finally { setLoading(false); }
  }
  useEffect(() => { void refresh(); }, []);
  useEffect(() => {
    const onPop = () => { setTab(initialTab()); setModal(null); };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  function selectTab(next: ManagementTab) {
    setTab(next); setModal(null); setNotice("");
    const url = new URL(window.location.href);
    url.search = ""; url.searchParams.set("tab", next);
    if (url.href !== window.location.href) window.history.pushState(null, "", url);
  }
  function open(kind: Modal["kind"], source: string) {
    trigger.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setModalError(""); setModal({ kind, source });
  }

  async function save(mutation: SubscriptionMutation) {
    if (preview || inFlight.current) return;
    inFlight.current = true; setBusy(true); setModalError("");
    let committed = false;
    try {
      const result = await changeSubscription(mutation);
      committed = true;
      const updated = await readSnapshot();
      setSnapshot(updated.data);
      setNotice(result.data.notice === "removed" ? "订阅设置已取消。" : result.data.notice === "unchanged" ? "订阅没有变化。" : "订阅已保存。");
      setModal(null);
    } catch (error) {
      if (committed) {
        setSnapshot(null); setModal(null);
        report(error, message => setError("变更已提交，但无法重新读取配置：" + message));
      } else report(error, setModalError);
    } finally { inFlight.current = false; setBusy(false); }
  }

  async function signOut() {
    if (preview || inFlight.current) return;
    inFlight.current = true; setBusy(true);
    try { await logout(); window.location.assign("/"); }
    catch (error) { report(error, setError); }
    finally { inFlight.current = false; setBusy(false); }
  }

  const active = managementTabs.find(item => item.id === tab)!;
  const sources = snapshot?.sources.filter(source => tab === "subscriptions" ? source.effectiveOrigin !== null : source.effectiveOrigin === null) ?? [];
  const selected = snapshot?.sources.find(source => source.url === modal?.source);
  return <>
    {preview && <div className="preview-banner">视觉预览 · 示例数据 · 不连接真实账户或数据库 · 表单不可提交</div>}
    <main className="manage-shell manage-layout">
      <header className="manage-top"><a className="manage-brand" href="/"><img src="/favicon.svg" alt=""/><span>观澜 <small>Guanlan</small></span></a>
        <div className="manage-actions"><button className="ghost-btn" onClick={() => selectTab("account")}>{snapshot?.role==="owner"?"Owner":"Mira ID"}</button><button onClick={() => void signOut()} disabled={busy || preview || expired}>退出</button></div>
      </header>
      <nav className="manage-nav" aria-label="我的观澜">{managementTabs.filter(item=>item.id!=="applications"||snapshot?.role==="owner").map(item =>
        <button key={item.id} aria-current={tab === item.id ? "page" : undefined} onClick={() => selectTab(item.id)}>{item.label}</button>
      )}</nav>
      <div className="workspace">
        {notice && <div className="notice" role="status">{notice}</div>}
        {error && <div className="notice error" role="alert">{error} {expired ? <a href="/auth/start">重新登录</a> : <button onClick={() => void refresh()} disabled={loading}>重试</button>}</div>}
        {loading ? <p role="status">正在读取配置…</p> : snapshot && <section className="manage-section" aria-label={active.label}>
          {(tab === "subscriptions" || tab === "discover") && <>
            {tab === "subscriptions" && <div className="summary"><span><strong>{sources.length}</strong>个订阅</span><span><strong>{sources.filter(s => s.lastStatus === "failed").length}</strong>个采集异常</span></div>}
            <div className="source-list">{sources.length ? sources.map(source => <SourceRow key={source.url} source={source} open={kind => open(kind, source.url)}/>) :
              <div className="empty">{tab === "subscriptions" ? <>还没有订阅。 <button className="text-action" onClick={() => selectTab("discover")}>发现新闻源 →</button></> : "当前目录中的来源均已订阅。"}</div>}</div>
            {tab === "discover" && <p className="effective">自定义 RSS / Atom 尚未开放。</p>}
          </>}
          {tab === "interests" && <><div className="interests">{snapshot.interests.length ? snapshot.interests.map((item, i) => <span className="interest" key={i}>{item.value}<small>{originLabel(item.origin)}</small></span>) : "暂无关注点"}</div><p className="effective">编辑尚未开放。</p></>}
          {tab === "applications" && snapshot.role==="owner" && <Applications preview={preview}/>}
          {tab === "account" && <div className="settings-list">
            <div className="setting"><div><strong>{snapshot.role==="owner"?"Owner":"Mira ID"}</strong><p>新闻订阅与阅读记忆归属于此账号。</p></div><code>{maskId(snapshot.accountId)}</code></div>
            <div className="setting"><div><strong>当前消费者</strong><p>当前与账号绑定；消费者管理尚未开放。</p></div><code>{maskId(snapshot.consumerId)}</code></div>
            {snapshot.role==="owner" && <OwnerPassword preview={preview}/>}
          </div>}
        </section>}
        <footer className="manage-foot">观世界 · 识时势　/　观澜 Guanlan</footer>
      </div>
    </main>
    <Dialog.Root open={Boolean(modal && selected)} onOpenChange={value => { if (!value && !busy) setModal(null); }}>
      {modal && selected && <Dialog.Portal>
        <Dialog.Overlay className="modal-backdrop"/>
        <Dialog.Content className="management-modal" onEscapeKeyDown={event => { if (busy) event.preventDefault(); }} onInteractOutside={event => { if (busy) event.preventDefault(); }} onCloseAutoFocus={event => {
          event.preventDefault(); if (trigger.current?.isConnected) trigger.current.focus(); else document.querySelector<HTMLElement>("nav [aria-current=page]")?.focus();
        }}>
          <header className="modal-header"><div><Dialog.Title>{modal.kind === "subscription" ? "订阅设置" : "采集详情"}</Dialog.Title><Dialog.Description>{selected.label}</Dialog.Description></div><Dialog.Close className="modal-close" aria-label="关闭弹窗" disabled={busy}>×</Dialog.Close></header>
          <div className="modal-body">
            {modalError && <div className="notice error" role="alert">{modalError}</div>}
            {modal.kind === "subscription" ? <SubscriptionDetails source={selected} busy={busy} preview={preview} save={mutation => void save(mutation)}/> : <HealthDetails source={selected}/>}
          </div>
          <footer className="modal-footer"><Dialog.Close className="ghost-btn" disabled={busy}>关闭</Dialog.Close></footer>
        </Dialog.Content>
      </Dialog.Portal>}
    </Dialog.Root>
  </>;
}
createRoot(document.getElementById("management-root")!).render(window.location.pathname==="/owner/login"?<OwnerLogin/>:<App/>);
