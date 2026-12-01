# GLN-015 · 观澜 Mira ID V1 应用实例与标准 MCP 切换

> Issue: uichat-mira/cloud-mcp-guanlan#28  
> Current architecture: Mira ID Open Platform V1 + standard MCP 2026-07-28  
> Supersedes: the former Cloud Auth → Guanlan HMAC account-space registration receiver.

## 1. Architecture

观澜不再作为 Cloud Auth 内部的特殊下游服务接入。它是一个正常的 **Mira ID 应用实例**：

1. 部署实例生成稳定 `APP_ID`；登记用 `AppSecret` 只在创建/轮换时短暂出现，运行时仅保存其 SHA-256 摘要。
2. `GET /.well-known/mira-application` 公布应用、品牌、OAuth 与服务元信息。
3. Mira ID 通过同源 `POST /mira/verify-registration` 验证 `APP_ID + AppSecret`，完成实例所有权登记。
4. 观澜声明一个 `serviceId = news` 的标准 MCP 服务，resource 为该实例真实 `/mcp` URL。
5. 用户从观澜首页通过 Mira ID Open Application OAuth V1 + PKCE S256 完成一次显式授权，Mira ID 建立该账号对本实例的 application service grant。
6. Mira ID 按 `APP_ID + serviceId + resource` 为已获准账号的有效终端签发短期服务凭据。
7. 观澜只验证并消费该凭据；真实工具能力继续由标准 MCP `tools/list` / `tools/call` 提供。

Mira ID 的应用/服务声明属于 MCP 外层。它不能复制 Tool Schema、替代 ToolAnnotations、扩张业务权限或引入 Mira 私有 MCP wire protocol。

## 2. Deployment identity

当前正式公开实例身份固定为：

- Origin: `https://guanlan.tomz.io`
- `APP_ID = guanlan.tomz.io`
- MCP resource: `https://guanlan.tomz.io/mcp`
- OAuth client: `https://guanlan.tomz.io/oauth-client`
- OAuth callback: `https://guanlan.tomz.io/auth/callback`

底层仍可复用隔离 Worker/D1；公开实例身份不得随 Worker 名、Cloudflare account subdomain 或部署供应商变化。旧 `guanlan.gln015.canary` / `*.workers.dev` 仅保留为历史验收事实，不再作为可登记成功路径。

部署必须显式提供：

- `GUANLAN_APP_ID`: 稳定实例身份；当前正式实例固定为 `guanlan.tomz.io`。同一部署升级时保持不变，复制为另一个实例时重新生成。
- `GLN015_PUBLIC_ORIGIN`: 当前 GLN-015 部署的精确公开 HTTPS Origin；正式实例为 `https://guanlan.tomz.io`。
- `GUANLAN_APP_SECRET_SHA256`: 登记 `AppSecret` 的 SHA-256 十六进制摘要。Worker 运行时不保存明文 AppSecret；明文只允许在所有权登记或隔离构建 probe 中短暂存在，不进入 manifest、日志、MCP token 或持久运行配置。
- `GUANLAN_MANIFEST_REVISION`: manifest 内容变化时递增。
- `MCP_RESOURCE_URL`: 精确的 HTTPS `/mcp` resource。
- `CLOUD_AUTH_ISSUER` / `CLOUD_AUTH_JWKS_URL`: Mira ID 授权服务器与签名验证来源。

旧 `MIRA_GUANLAN_REGISTRATION_SECRET`、`MCP_AUDIENCE=mira:cloud-guanlan`、`MCP_CONSUMER_CLAIM` 与 serviceId-only 发行合同均不再属于目标运行配置。

## 3. Public application declaration

应用品牌：

- Application: **观澜 Guanlan**
- Project ID: `guanlan`
- Service: **观澜新闻服务**
- Service ID: `news`
- Protocol: `mcp@2026-07-28`

当前 MCP tools：

- `guanlan_whoami`
- `guanlan_news_recent`
- `guanlan_news_decide`

manifest 只保存这些 tool name 的引用与可选治理提示；GLN-019 为三项工具均声明 sensitive-data-read（决策返回私有消费状态、原因及成果链接）。不额外声明无依据的风险或确认建议。此治理变更发布前须递增 GUANLAN_MANIFEST_REVISION，按 V1 正常登记刷新，不适用 icon-only 例外。输入/输出 schema、description 与官方 ToolAnnotations 以实时 `tools/list` 为准。

## 4. Access credential

观澜 V1 凭据必须同时满足：

- JWT `iss = mira:cloud-auth`
- `aud === resource === MCP_RESOURCE_URL`
- `app_id === GUANLAN_APP_ID`
- `service_id === news`
- 有非空 `sub`、`device_id`
- `iat / nbf / exp` 合法且总寿命不超过 10 分钟
- scope 是封闭集合：当前 `news` service 在 manifest 中声明 `guanlan.read + guanlan.write`，Mira ID V1 按当前声明签发完整 scope 集合
- 不接受未声明扩展 claim

本阶段 `consumerId = sub`：账号主体就是默认稳定消费身份。数据库里历史上支持的多消费者模型不因此自动删除，但任何新的命名消费者/切换能力必须另立产品与授权合同，不能靠客户端参数或自定义 JWT claim 偷渡。

`guanlan_news_decide` 只向具有 guanlan.write 的已验证凭据注册/发现，并在执行时继续独立检查 `guanlan.write` 作为资源端纵深防御。当前 Mira ID V1 **不支持 application service 按次选择 scope 子集**：合法 `news` 凭据会携带 manifest 声明的 read + write；如果未来需要只读 grant，应先扩展开放平台合同或另立清晰服务边界，不能在观澜私自发明半套签发协议。

## 5. OAuth grant bootstrap

- 首页只提供一个轻量“通过 Mira ID 连接观澜”入口，不建设第二套账号中心。
- 使用授权码 + PKCE S256；state/verifier 仅存在 5 分钟的 `__Host-` Secure + HttpOnly + SameSite=Lax Cookie。
- 回调只接受当前实例精确 callback，严格校验 state、授权码形态、token 的 issuer / audience / appId / expiry，并调用 Mira ID `/v1/oauth/application-session` 二次确认。
- AppSecret 不参与 OAuth；不接受 client_secret、Cloud Session、installation_id 或 platform 私有字段。
- 成功后不把临时 application access token 写入 Cookie、D1、HTML 或浏览器存储；service grant 由 Mira ID 的唯一授权台账管理。
- 失败页只显示有限错误类别与可重试入口，不回显 code、verifier、token、subject 或底层异常文本。

## 6. MCP contract

- 只接受 MCP `2026-07-28`。
- 官方 SDK handler 使用 `legacy: "reject"`。
- RFC 9728 protected-resource metadata 公开可发现；真实 `/mcp` 仍执行 Host/Origin/bearer 验证。
- 旧 `2025-06-18` / `2025-11-25` initialize 客户端必须失败，不做静默降级。
- 标准 MCP Client 在取得合法凭据后应可直接互操作，不要求理解 Mira 外层 manifest。

## 7. Retired HMAC receiver

旧 `POST /internal/guanlan-registrations` 已退出运行入口；旧 receiver 源码与其专项测试删除。

历史 migration / receipt 表可以暂时保留，原因是已执行数据库迁移不可假装从未存在；保留历史表不等于保留旧协议。不得重新接回 HMAC endpoint、共享 secret 或 Cloud Auth 账号创建投递链。

## 8. Verification gates

合并前至少证明：

- manifest 与登记验证的单元合同，包括“运行时仅保存 AppSecret SHA-256 摘要、正确明文可验证、错误明文 fail-closed”；
- manifest toolRefs 与实际 `tools/list` 一致；
- 真实 OAuth PKCE start/callback 合同：S256、短期硬化 Cookie、state 绑定、严格 token/session 身份校验、成功页不持久化 token；
- 真实 2026-07-28 client 的 `tools/list` / `tools/call`；
- V1 EdDSA 凭据的 app/service/resource/scope/expiry 负例；
- legacy client 失败；
- 旧 HMAC route 为 404；
- `npm run check` 与 Mira Gate 通过；
- 真实 Cloud Auth dev + real workerd/D1 的隔离纵切，记录精确 SHA。

生产发布、生产密钥、生产账号、生产 Cron 与 Cloudflare 容量结论不由本合同自动授权。


## 后续实例 Owner 扩展（2026-12-01）

产品边界见 [产品设计 §1.3](../product-design.md)。本地 Owner 不参与 Mira ID token 签发，也不能冒充 Mira ID 用户。

- 新增独立迁移 `0006_owner_management.sql`，正式环境发布前必须应用并验证；未应用迁移时登记验证 fail closed，不允许回退旧摘要掩盖错误。
- 部署需提供独立高熵 `GUANLAN_OWNER_INITIAL_PASSWORD`，至少 12 字符；仅用于首次初始化，首次登录必须改密。Owner 凭据为加盐 PBKDF2 摘要，独立 HttpOnly / Secure / SameSite cookie，D1 中仅保存会话 token 摘要，新签发管理员会话 8 小时固定有效期（GLN-019），退出撤销单一会话、改密撤销旧版本会话。
- Owner 独立账户 ID 使用保留命名空间 `local-owner:`；Mira ID 管理会话及 MCP 凭据不接受该命名空间。业务读写继续使用 GLN-006/011。
- `GET /owner/application` 仅返回实例标识、Origin 和 Secret 状态；`POST /owner/application/rotate` 需要 Owner 会话、同源请求、当前密码与预期 Secret 版本。初始摘要不可恢复；新值使用随机 256-bit secret，单次响应显示，D1 保存单向摘要。
- 登记验证在首次轮换前使用既有部署摘要，之后仅使用当前 D1 摘要。不得记录或回显明文，亦不改变 manifest、APP_ID、MCP 协议或 Mira ID ownership。
- 本地视觉预览使用示例 Owner 身份及只读接口，绝不是正式登录凭据。需真实 Cloudflare CPU/配额、初始化、迁移及真实 Mira ID 登记验证后方可发布。

## 2026-12-01 · 阶段五：确认身份后建立业务空间

在本地运行路线中发现：旧 OAuth V1 回调确认应用身份后仅签发管理 Cookie，未初始化新账号的 Guanlan D1 空间。登录成功后管理数据仍可能返回 409。修复点为 `src/application/oauth.ts`：Mira ID 授权码兑换、独立 application-session 确认及精确主体检查通过后，以一次 D1 batch 建立账户与默认稳定消费者（consumerId = sub）；冲突不覆盖已有数据；拒绝 local-owner: 命名空间；数据库失败返回明确 503、不签发新管理 Cookie。无需 migration，不恢复历史 HMAC 注册 receiver，不在 MCP 读取或工具调用时偷偷开户。已经存在的账号可通过重新 OAuth 登录补齐空间。

证据：typecheck、build、application OAuth/instance、management workerd、MCP auth、Owner workerd 专项 26/26 通过。实际 workerd/D1 测试使用受控外部 OAuth 响应 fixture，验证新用户管理读取与订阅写入、重复登录保留原消费者及订阅、独立账户隔离、主体不一致/Owner 冒充拒绝、注入消费者写入失败时账户插入回滚且无新管理 Cookie。真实线上 Mira ID 签发未参与此测试。

公开 manifest 实际读取：正式域名 guanlan.tomz.io / revision 2 / news / mcp@2026-07-28 / guanlan.read + guanlan.write；本地 localhost:18737 / guanlan.local.dev / revision 1，保持独立实例。本地没有 CLOUD_AUTH_ISSUER/JWKS 绑定；正式登记需要 Mira ID 服务端访问规范公网 HTTPS origin，不能让线上 ID 注册 localhost，也不能将本地 fixture 冒充正式账号。保留正式域名的原版本，不开启生产 Cron，不部署、不轮换真实凭据、不修改现有用户数据。

待真实验收：维护者本人登记/授权正式实例；实际已登记设备获取 V1 news 短票并调用真实资源，核对隔离和撤销。Web 管理会话原 15 分钟本地签名方案已按维护者后续裁决改为上游 expiresAt + 加密 HttpOnly Cookie + 每次受保护操作在线复核，详见 [GLN-016](gln-016-web-management.md)。MCP 独立短票按 exp 到期。上述生产验证缺口不妨碍本地阶段五功能施工，但不得作为真实线上验收通过。
