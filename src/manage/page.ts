import { brandCss } from "../brand";

export function renderManagementPage(): string {
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>我的观澜 · Guanlan</title><link rel="icon" href="/favicon.svg" type="image/svg+xml">
<style>${brandCss()}</style><link rel="stylesheet" href="/guanlan-assets/management.css">
<script type="module" src="/guanlan-assets/management.js"></script></head><body>
<div id="management-root"></div><noscript>观澜管理界面需要启用 JavaScript。</noscript></body></html>`;
}
