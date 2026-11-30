import { GUANLAN_MARK_SVG, brandCss } from "../brand";
import { managementCss } from "./styles";
import type { ManagementSnapshot, ManagementSource } from "./service";

const escapeHtml = (value: string): string => value
  .replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;")
  .replaceAll('"', "&quot;").replaceAll("'", "&#39;");

const maskId = (value: string): string =>
  value.length <= 14 ? value : value.slice(0, 8) + "…" + value.slice(-4);

function formatTime(value: string | null): string {
  if (!value || !Number.isFinite(Date.parse(value))) return "—";
  return new Date(value).toISOString().slice(0, 16).replace("T", " ") + " UTC";
}

function statusInfo(source: ManagementSource): { label: string; klass: string } {
  if (!source.registered) return { label: "尚未加入采集库", klass: "" };
  if (source.lastStatus === "succeeded") return { label: "采集正常", klass: "good" };
  if (source.lastStatus === "failed") return { label: "采集异常", klass: "bad" };
  return { label: "等待首次采集", klass: "" };
}

function originLabel(origin: string): string {
  if (origin === "both") return "账户与消费者";
  if (origin === "account") return "账户";
  if (origin === "consumer") return "消费者";
  return "—";
}

function subscriptionForm(source: ManagementSource, level: "account" | "consumer", value: number | null): string {
  if (!source.sourceId) return '<p class="effective">来源尚未加入采集库，暂不可订阅。</p>';
  const id = escapeHtml(source.sourceId);
  const label = level === "account" ? "账户订阅" : "消费者覆盖";
  const fields = '<input type="hidden" name="level" value="' + level + '"><input type="hidden" name="sourceId" value="' + id + '">';
  const remove = value === null ? "" :
    '<form class="inline-form" method="post" action="/manage/subscriptions">' + fields +
    '<input type="hidden" name="op" value="remove"><button class="secondary" type="submit">' +
    (level === "account" ? "取消订阅" : "恢复继承") + '</button></form>';
  return '<form class="inline-form" method="post" action="/manage/subscriptions">' + fields +
    '<input type="hidden" name="op" value="upsert"><label>偏好周期 <input aria-label="' + label +
    '偏好周期（小时）" type="number" name="intervalHours" min="1" max="24" step="1" required value="' +
    (value ?? source.effectiveIntervalHours ?? 1) + '"> 小时</label><button class="primary" type="submit">' +
    (value === null ? (level === "account" ? "订阅" : "设置覆盖") : "保存") + '</button></form>' + remove;
}

function sourceCard(source: ManagementSource): string {
  const status = statusInfo(source);
  const effective = source.effectiveOrigin
    ? '<strong>已订阅</strong> · ' + originLabel(source.effectiveOrigin) + ' · 偏好 ' + source.effectiveIntervalHours + ' 小时'
    : "未订阅";
  return `<article class="source-card">
    <div class="source-head"><div><div class="source-title"><h3>${escapeHtml(source.label)}</h3></div>
      <a class="source-url" href="${escapeHtml(source.url)}" target="_blank" rel="noreferrer">${escapeHtml(source.url)}</a></div>
      <span class="badge ${status.klass}">${status.label}</span></div>
    <div class="effective">${effective}</div>
    ${subscriptionForm(source, "account", source.accountIntervalHours)}
    <details><summary>高级订阅设置</summary><div class="advanced">
      <div class="level-head"><strong>账户共享订阅</strong><span>${source.accountIntervalHours === null ? "未设置" : source.accountIntervalHours + " 小时"}</span></div>
      <div class="level-head"><strong>当前消费者覆盖</strong><span>${source.consumerIntervalHours === null ? "继承账户" : source.consumerIntervalHours + " 小时"}</span></div>
      ${subscriptionForm(source, "consumer", source.consumerIntervalHours)}
      <p class="effective">生效层级：${source.effectiveIntervalSource ? originLabel(source.effectiveIntervalSource) : "—"}；不改变其他消费者的配置。</p>
    </div></details>
    <details><summary>采集详情</summary><div class="advanced source-meta">
      <div class="meta"><span>最近采集检查</span><strong>${formatTime(source.lastCheckedAt)}</strong></div>
      <div class="meta"><span>下次计划采集</span><strong>${formatTime(source.dueAt)}</strong></div>
      <div class="meta"><span>平台采集周期</span><strong>${source.schedulerIntervalHours === null ? "—" : source.schedulerIntervalHours + " 小时"}</strong></div>
      <div class="meta"><span>重试次数</span><strong>${source.retryCount ?? "—"}</strong></div>
      <div class="meta"><span>最近错误</span><strong>${escapeHtml(source.lastError ?? "—")}</strong></div>
    </div></details>
  </article>`;
}

export function renderManagementPage(snapshot: ManagementSnapshot, options: { notice?: string | null } = {}): string {
  const subscribed = snapshot.sources.filter(source => source.effectiveOrigin !== null);
  const discover = snapshot.sources.filter(source => source.effectiveOrigin === null);
  const failed = subscribed.filter(source => source.lastStatus === "failed").length;
  const message = options.notice === "updated" ? "订阅已保存。" :
    options.notice === "unchanged" ? "订阅没有变化。" :
    options.notice === "removed" ? "订阅设置已取消，当前有效配置已更新。" : "";
  const interests = snapshot.interests.length
    ? snapshot.interests.map(item => '<span class="interest">' + escapeHtml(item.value) +
      '<small>' + originLabel(item.origin) + '</small></span>').join("")
    : "暂无关注点";
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>我的观澜 · Guanlan</title><link rel="icon" href="/favicon.svg" type="image/svg+xml"><style>${brandCss()}\n${managementCss}</style></head><body>
<main class="manage-shell">
  <header class="manage-top"><a class="manage-brand" href="/">${GUANLAN_MARK_SVG}<span>观澜 <small>Guanlan</small></span></a>
    <div class="manage-actions"><a class="ghost-btn" href="#account">Mira ID</a><form method="post" action="/manage/logout"><button type="submit">退出</button></form></div>
  </header>
  <nav class="manage-nav" aria-label="我的观澜"><a href="#subscriptions">我的新闻源</a><a href="#discover">发现来源</a><a href="#interests">关注点</a><a href="#account">账号设置</a></nav>
  <div class="workspace">
    <section class="manage-hero"><div class="eyebrow">MY GUANLAN</div><h1>我的新闻源</h1><p>选择你关心的资讯来源，观澜会为你的 Mira 持续收集新闻。</p></section>
    <div class="summary"><span><strong>${subscribed.length}</strong>个订阅</span><span><strong>${snapshot.interests.length}</strong>个关注点</span><span><strong>${failed}</strong>个订阅采集异常</span></div>
    ${message ? '<div class="notice" role="status">' + message + '</div>' : ""}
    <section class="manage-section" id="subscriptions"><div class="section-head"><h2>已订阅</h2><p>偏好周期目前不改变平台实际采集周期。</p></div>
      <div class="source-list">${subscribed.length ? subscribed.map(sourceCard).join("") : '<div class="empty">还没有订阅，试试下方的新闻源。</div>'}</div></section>
    <section class="manage-section" id="discover"><div class="section-head"><h2>发现来源</h2><p>观澜已批准的公共来源。</p></div>
      <div class="source-list">${discover.length ? discover.map(sourceCard).join("") : '<div class="empty">当前目录中的来源均已订阅。</div>'}</div>
      <p class="effective">自定义 RSS / Atom 尚未开放。</p></section>
    <section class="manage-section" id="interests"><div class="section-head"><h2>我的关注点</h2><p>当前仅可查看，编辑尚未开放。</p></div>
      <div class="settings-list"><div class="setting"><div class="interests">${interests}</div></div></div></section>
    <section class="manage-section" id="account"><div class="section-head"><h2>账号设置</h2></div>
      <div class="settings-list"><div class="setting"><div><strong>Mira ID</strong><p>新闻订阅与阅读记忆归属于此账号。</p></div><code>${escapeHtml(maskId(snapshot.accountId))}</code></div>
      <div class="setting"><div><strong>当前消费者</strong><p>当前与账号绑定；消费者管理尚未开放。</p></div><code>${escapeHtml(maskId(snapshot.consumerId))}</code></div></div></section>
    <footer class="manage-foot">观世界 · 识时势　/　观澜 Guanlan</footer>
  </div>
</main></body></html>`;
}
