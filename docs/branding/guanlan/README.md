# 观澜 Guanlan · Web 品牌资产包

基于已确认的「信息剪报与波浪」精修稿。保留原图形和字形，透明底提取后生成各尺寸，深色组合标仅调整文字颜色。原始生成稿保留在 `source/`，不是需要发布的资源。现有产品 Token 原样沿用；图标保留原稿的实际色调。所有成品均为栅格图像，不冒充可编辑矢量源；512px 等大尺寸由原始裁切插值，非原生矢量导出。

## 接入路径

仓库根目录的 public/ 是正式物料单一来源，由 Vite 复制到 dist/web，通过现有 Workers 静态资源配置同源发布。内部预览与 source 位于本文档目录，不进入运行时构建。以下为本次开发分支的正式资产路由；生产仍须另行发布验收。

| 资源 | 路径 |
|---|---|
| Mira ID / Mobile 应用图标 | `/brand/icon/icon-120.png` |
| 常用图标 | `/brand/icon/icon-{16,32,48,64,120,128,180,192,256,384,512}.png` |
| 浅色横标 | `/brand/logo/lockup-light-640.webp` |
| 深色横标 | `/brand/logo/lockup-dark-640.webp` |
| favicon | `/favicon.ico` 或 `/favicon.png` |
| Apple touch icon | `/apple-touch-icon.png` |
| 分享卡 | `/brand/social/og-1200x630.png` |

HTML：

```html
<link rel="icon" href="/favicon.ico" sizes="any">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
<meta property="og:image" content="https://guanlan.tomz.io/brand/social/og-1200x630.png">
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="/brand/logo/lockup-dark-640.webp">
  <img src="/brand/logo/lockup-light-640.webp" alt="观澜 Guanlan" width="160">
</picture>
```

Mira application manifest 顶层：`iconUrl: instance.origin + "/brand/icon/icon-120.png"`。使用绝对同源 HTTPS 地址。品牌图标单独变更遵循 Mira ID V1 icon-only 刷新规则；若同时修改 riskHints 等声明，必须走正常 revision 规则。

上线前核验 HTTP 200、正确 Content-Type、图像实际尺寸及无鉴权可读；在 Mira ID 已认证目录验证 appIconUrl，并在 Mobile 小尺寸验证。已有品牌页删除不影响公开资产访问。`preview.html` 只供内部核对，不部署。

本次仅接入品牌物料、首页和现有页面品牌标识及 manifest iconUrl；不改变认证、业务权限、实例身份或授权。
