# GLN-016 · 观澜 Web 管理界面 V1

> Work item: [Issue #34](https://github.com/uichat-mira/cloud-mcp-guanlan/issues/34)

## 1. 产品位置

观澜 Web 管理面是 **Guanlan 云端配置权威的官方 UI**，不是 Desktop/Mobile 的影子配置页。

- Guanlan owns: 账户/消费者订阅、关注点、来源采集健康与消费状态。
- Mira ID owns: Cloud Account 身份、应用授权、OAuth 会话与服务凭据。
- Desktop/Mobile 后续只需要提供观澜入口、登录上下文衔接和 Agent 工具消费；不得复制一份独立订阅状态机。
- MCP 继续只服务 Agent 工具调用；Web 管理写入不是 MCP scope 的副作用，也不增加私有 MCP 工具。

V1 页面路径：

- `GET /manage`：经管理会话校验的 React 应用入口，不嵌入用户配置。
- `GET /manage/data`：同源、经管理会话校验的 JSON snapshot，读取账户/当前 consumer 的有效配置与来源健康；不接受查询参数。
- `POST /manage/subscriptions`：账户级或当前 consumer 级来源订阅 upsert/remove；成功返回 JSON notice，前端重读 snapshot。
- `POST /manage/logout`：清除当前浏览器的 Guanlan 管理会话，返回 JSON；浏览器随后返回首页。

## 2. 身份与管理会话

GLN-015 的 OAuth 回调会：

1. 用 authorization code + PKCE S256 向 Mira ID 换取短时 application access token；
2. 用 `GET /v1/oauth/application-session` 再确认 identity；
3. 核对 issuer / subject / client audience / APP_ID / expiry；
4. 原子建立该账号及默认消费者的业务空间；
5. 若 `GUANLAN_WEB_SESSION_SECRET` 配置有效，签发跟随 Mira ID 实际 expiresAt 的加密管理 Cookie。

身份仅从 Mira ID 已确认的 subject 派生：accountId = consumerId = subject，权限限于自己的账户和当前消费者。拒绝 local-owner: 命名空间，所有表单/API 均不接受自报身份。

### 2026-12-01 维护者修订：跟随上游有效期

取消观澜原先自行规定的 15 分钟 TTL，不再签发仅依赖本地签名的离线身份 Cookie。Mira ID OAuth V1 当前最长 3600 秒，以实际返回的 expiresAt 为准，不延长、不虚构 refresh token。

- 管理 Cookie v2：HKDF-SHA256 派生独立 AES-256-GCM 密钥、随机 96-bit IV，AEAD 绑定 APP_ID、Origin、manifestRevision、Mira ID HTTPS issuer；HttpOnly、Secure、SameSite=Lax、Path=/。
- 仅在加密 Cookie 中封装临时 application access token、subject、expiresAt；不写明文 Cookie、localStorage、D1、HTML、业务响应或日志。既有专用密钥配置不变。旧 HMAC Cookie 不再接受，升级时须重新登录一次。
- 每次受保护管理读写以该临时 token 向配置的 Mira ID `GET /v1/oauth/application-session` 实时复核，确认 issuer、audience、appId、subject、expiry。拒绝、过期、主体不符直接 fail-closed；上游网络/服务故障返回 503，保留 Cookie 供重试。
- 同源退出调用 `POST /v1/oauth/application-session/logout`，确认注销或凭据已无效后清 Cookie；不撤销 MCP 服务授权。上游注销失败显式反馈，不声称已成功撤销。
- 应用级全部撤权、实例停用、密码更改等导致上游 application session 无效的行为，在下一次受保护操作生效；不承诺即时清除已渲染页面，也不改变独立 MCP 短票或单服务 grant 的撤权语义。
- Owner 独立登录及其会话生命周期不变。

此修订取代本卡原先不保留应用 token 的签名 Cookie 方案，仅加密封装用于 Web 在线复核，不改变 GLN-015 的 AppSecret、实例标识与 MCP 票据合同。参考 [Mira ID 应用 OAuth V1](https://github.com/uichat-mira/cloud-auth/blob/prod/docs/application-oauth-v1.md)。

## 3. 读取合同

`src/manage/service.ts` 不实现第二套订阅合并算法：

1. 先用 GLN-006 `createD1SubscriptionReader().read(subject)` 得到 effective sources / interests；
2. 再只读 `poc_sources` 的采集健康，以及当前 account/current consumer 的原始 interval rows；
3. 只把 GLN-008 `APPROVED_PUBLIC_FEEDS` 中的来源映射到 UI。

展示字段包括：

- 安全可选来源 identity / URL；
- 是否已进入共享采集库；
- 自身有效订阅周期；仅对已订阅来源展示 `last_checked_at / last_status / last_error / retry_count` 与近 24 小时入库数量；共享调度间隔与全局 due_at 不对用户披露；
- account interval；
- current consumer interval；
- effective origin / interval / interval source；
- effective interests（V1 只读）。

D1 失败、主体空间缺失和空配置是不同结果。存储失败绝不能渲染成“没有订阅”。

## 4. 写入合同

V1 只开放已有安全领域合同的来源订阅修改。

请求 body 严格限于：

- `level = account | consumer`
- `op = upsert | remove`
- `sourceId`
- `intervalHours = 1..24`（仅 upsert）

边界：

- exact same-origin `Origin` 校验；
- `application/x-www-form-urlencoded` only；
- 不接受 accountId / consumerId / role / arbitrary URL；
- management session 中的 authority 必须包含请求 level；
- route 只通过 `managementGrantFromPrincipal` 形成 grant；
- 所有实际写入复用 GLN-011 `createD1SubscriptionMutator`；
- GLN-011 继续负责来源存在/allowlist 校验、幂等、D1 batch、主体隔离和写后 GLN-006 effective read。

因此 UI route 不直接写 `guanlan_*_subscriptions` SQL。

## 5. 明确未开放

### 自定义 RSS / Atom

GLN-008 当前仍采用精确维护者 allowlist，因为 Workers 没有可依赖的 API 来证明任意域名最终 DNS/IP 不会发生 rebinding。V1 只展示批准目录，不提供 arbitrary URL 输入框。

### 关注点编辑

D1 已有 account/consumer interests，但当前没有与 GLN-011 同等级的 mutation + authority 合同。V1 只展示 effective interests。

### Consumer 创建/切换/撤销

GLN-015 首期 `consumerId = sub`。V1 不引入命名 consumer 的管理状态机。

## 6. UI 约束

目标技术栈及交互规范以 [产品设计 §1.2](../product-design.md#12-web-管理前端技术决议2026-12-01维护者确认) 为准。

管理应用位于 `src/web/`，Vite 构建产物位于 `dist/web/guanlan-assets/`，Workers 静态资源配置仅发布构建产物；应用入口 `/manage` 和所有管理数据/写入仍由 Worker 验证会话。静态资源不包含用户数据、凭据或服务端业务逻辑。前端通过同源 fetch 调用管理 API，不用路由跳转模拟弹窗；成功写入后重新读取可信 snapshot，读取失败则显示明确错误。旧 SSR 表单、PRG 与 query 弹窗路由已经移除。

- “尚未开放”能力必须明确标注，不得提供伪可用操作；
- 明确用户订阅周期驱动采集，同源可以更早刷新；移动端保留退出入口；
- 动态文本安全渲染，私人管理数据保持 no-store，CSP 仅允许同源 script/connect/img/style（沿用 inline 样式权限以支持品牌样式及 Radix）；
- 不因框架迁移修改 MCP 或 D1 业务语义。

## 7. 验证

本卡应留下：

- T1/T2：session 签发/篡改/过期/app drift、OAuth token 不持久化、管理壳不嵌入私人数据、API 不含 identity selecting fields；
- T3 workerd + D1：未登录 redirect、真实 D1 snapshot、account/consumer mutation、继承/覆盖、cross-tenant 不变、CSRF、subject injection、invalid interval、unapproved source、storage failure；
- `npm run check` / `bash scripts/check.sh` / Wrangler dry-run；
- 真实浏览器：`npm run build && npx playwright install chromium && npm run test:browser`（本机已有 Chrome 时可用 `GUANLAN_BROWSER_CHANNEL=chrome npm run test:browser`）。使用只读示例预览服务验证实际 React 构建、窄屏和桌面布局、Tab/弹窗不重新加载、键盘及焦点恢复；HTTP mock 仅用于浏览器写入反馈与不可信文本测试，实际 D1 写入与隔离由 workerd 测试负责。
- 本地视觉预览：`npm run build && npm run preview:management`，默认仅监听 127.0.0.1:18736，无认证凭据、无真实数据库、拒绝写入。不是正式认证/生产证据。
- 构建测量：本轮 JS 273.62 kB（gzip 86.78 kB），CSS 7.64 kB（gzip 2.17 kB）；Wrangler dry-run 验证静态资源目录，正式环境尚未部署。

## 8. 部署边界

GLN-016 本卡**不部署生产、不启用 Cron**。正式环境要启用管理面，除了 GLN-015 既有 bindings，还需要独立的高熵 `GUANLAN_WEB_SESSION_SECRET`。该值不得提交到 Git、日志或前端。
