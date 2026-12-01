import { useState, type ReactNode } from "react";
import type { ManagementSource } from "../manage/service";
import type { SubscriptionMutation } from "./api";

export function originLabel(origin: string | null): string {
  return origin === "both" ? "账户与消费者" : origin === "account" ? "账户" : origin === "consumer" ? "消费者" : "—";
}

function status(source: ManagementSource) {
  if (!source.registered) return { label: "尚未加入采集库", klass: "" };
  if (!source.effectiveOrigin) return { label: "未订阅", klass: "" };
  if (source.lastStatus === "succeeded") return { label: "采集正常", klass: "good" };
  if (source.lastStatus === "partial") return { label: "部分采集", klass: "" };
  if (source.lastStatus === "failed") return { label: "采集异常", klass: "bad" };
  return { label: "等待首次采集", klass: "" };
}

export function SourceStatus({ source }: { source: ManagementSource }) {
  const info = status(source);
  return <span className={"badge " + info.klass}>{info.label}</span>;
}

export function SourceRow({ source, open }: {
  source: ManagementSource; open: (kind: "subscription" | "health") => void;
}) {
  return <article className="source-card">
    <div className="source-head">
      <div className="source-name"><div className="source-title"><h3>{source.label}</h3></div>
        <a className="source-url" href={source.url} target="_blank" rel="noreferrer">{source.url}</a>
      </div><SourceStatus source={source}/>
    </div>
    <div className="effective">{source.effectiveOrigin ? <><strong>已订阅</strong> · {originLabel(source.effectiveOrigin)} · 周期 {source.effectiveIntervalHours} 小时</> : "未订阅"}</div>
    <div className="source-actions">
      <button className="ghost-btn action-primary" onClick={() => open("subscription")}>{source.effectiveOrigin ? "编辑订阅" : "订阅"}</button>
      {source.effectiveOrigin && <button className="ghost-btn" onClick={() => open("health")}>采集详情</button>}
    </div>
  </article>;
}

function time(value: string | null) {
  if (!value || !Number.isFinite(Date.parse(value))) return "—";
  return new Date(value).toLocaleString("zh-CN");
}

function collectionError(code: string | null) {
  if (!code) return "—";
  if (/^feed_http_[0-9]{3}$/.test(code)) return "上游返回 HTTP " + code.slice(-3);
  const messages: Record<string, string> = {
    feed_too_large: "响应达到大小上限，未取得完整有效新闻",
    fetch_timeout: "连接或读取超时",
    empty_body: "上游响应为空",
    empty_feed: "未解析出可入库新闻",
    unsupported_redirect: "上游重定向未获准",
    fetch_or_parse_error: "抓取或解析失败",
    source_not_approved: "来源未获批准",
    invalid_source: "来源无效",
  };
  return messages[code] ?? "采集失败";
}

export function HealthDetails({ source }: { source: ManagementSource }) {
  const fields: [string, ReactNode][] = [
    ["最近采集检查", time(source.lastCheckedAt)],
    ["我的采集周期", source.effectiveIntervalHours === null ? "—" : source.effectiveIntervalHours + " 小时"],
    ["近 24 小时入库", source.newsIngested24h == null ? "—" : source.newsIngested24h + " 条"],
    ["重试次数", source.retryCount ?? "—"],
    ["最近错误", source.lastError ? <>{collectionError(source.lastError)} <small>({source.lastError})</small></> : "—"],
  ];
  return <><p className="modal-description"><SourceStatus source={source}/> · 实际采集状态</p>
    {source.lastStatus === "partial" && <p className="effective">响应达到 1 MiB 上限，仅保留完整新闻；不代表已同步全部内容。</p>}
    <div className="source-meta">{fields.map(([label, value]) => <div className="meta" key={label}><span>{label}</span><strong>{value}</strong></div>)}</div>
  </>;
}

function SubscriptionForm({ source, level, value, busy, preview, save }: {
  source: ManagementSource; level: "account" | "consumer"; value: number | null;
  busy: boolean; preview: boolean; save: (mutation: SubscriptionMutation) => void;
}) {
  const [hours, setHours] = useState(String(value ?? source.effectiveIntervalHours ?? 1));
  const title = level === "account" ? "账户共享订阅" : "当前消费者覆盖";
  return <section className="modal-section">
    <div className="level-head"><strong>{title}</strong><span>{value === null ? (level === "account" ? "未设置" : "继承账户") : value + " 小时"}</span></div>
    {source.sourceId ? <form className="inline-form" onSubmit={event => {
      event.preventDefault();
      if (!busy && !preview) save({ level, op: "upsert", sourceId: source.sourceId!, intervalHours: Number(hours) });
    }}>
      <label>采集周期 <input aria-label={title + "采集周期（小时）"} type="number" min="1" max="24" step="1" required value={hours} onChange={e => setHours(e.target.value)} disabled={busy || preview}/> 小时</label>
      <button className="primary" type="submit" disabled={busy || preview}>{value === null ? (level === "account" ? "订阅" : "设置覆盖") : "保存"}</button>
      {value !== null && <button className="secondary" type="button" disabled={busy || preview} onClick={() => save({ level, op: "remove", sourceId: source.sourceId! })}>{level === "account" ? "取消订阅" : "恢复继承"}</button>}
    </form> : <p className="effective">来源尚未加入采集库，暂不可订阅。</p>}
  </section>;
}

export function SubscriptionDetails({ source, busy, preview, save }: {
  source: ManagementSource; busy: boolean; preview: boolean; save: (mutation: SubscriptionMutation) => void;
}) {
  return <><p className="modal-description">设置采集周期。服务端按有效订阅需求采集；同源可能更早刷新。</p>
    <SubscriptionForm key={"account:" + source.accountIntervalHours} source={source} level="account" value={source.accountIntervalHours} busy={busy} preview={preview} save={save}/>
    <SubscriptionForm key={"consumer:" + source.consumerIntervalHours} source={source} level="consumer" value={source.consumerIntervalHours} busy={busy} preview={preview} save={save}/>
    <p className="effective">生效层级：{originLabel(source.effectiveIntervalSource)}；不改变其他消费者的配置。</p>
  </>;
}
