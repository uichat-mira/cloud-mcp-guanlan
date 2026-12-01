# 观澜 · 新闻采集、免费运行与数据生命周期调研


> 历史研究边界：本文记录 GLN-018 之前的独立公共源采集模式与实测；当前调度由有效订阅需求驱动，产品设计为准。
日期：2026-12-01。性质：阶段四工程调研记录，不是新增工作项、验收合同或生产放行。产品边界以 [产品设计](../product-design.md) 为准；当前采集实现见 [PR #38](https://github.com/uichat-mira/cloud-mcp-guanlan/pull/38)（代码基准 e925d1f）。维护者要求归档研究、不中断既定实施路线。

## 1. 增量获取不是所有来源的通用合同

- 普通 RSS/Atom 返回发布者决定的条目窗口；客户端周期拉取、规范化 URL、识别新增并去重入库。
- HTTP ETag / If-None-Match、Last-Modified / If-Modified-Since 可在上游支持时减少无变化响应的传输与解析。304 不是新增条目的增量响应；200 仍可能返回完整 Feed。
- 时间筛选、分页、游标依赖来源接口；WebSub 是上游通知/推送机制。不能假定普通 RSS 支持这些能力。
- RSS 2.0 的 ttl、skipHours、skipDays 是聚合器可采用的刷新提示，不会替订阅服务执行定时任务；Atom 基础规范未要求固定轮询周期。
- FreshRSS 的后台更新由 Cron 触发；Miniflux 支持根据近期发布频率调整轮询。观澜采用 Cron 唤醒、D1 选择到期来源、默认小时级采集的方向合理。调度与单次采集的职责应清晰，但不必为拆模块而重构。

工程判断：增量入库是必要能力；条件请求是有价值的通用优化；专属游标、自动分页追赶、WebSub 和自适应频率在有明确来源需求与收益后再研究。它们不阻塞当前业务实施。暂不承诺完整历史镜像或绝对不漏报。

参考：[RSS 2.0](https://www.rssboard.org/rss-specification)、[Atom RFC 4287](https://www.rfc-editor.org/rfc/rfc4287)、[HTTP RFC 9110](https://www.rfc-editor.org/rfc/rfc9110)、[WebSub](https://www.w3.org/TR/websub/)、[FreshRSS 更新](https://freshrss.github.io/FreshRSS/en/admins/08_FeedUpdates.html)、[Miniflux 配置](https://miniflux.app/docs/configuration.html)。

## 2. 真实来源与截断容错

Mac 上实际下载并解析 Cloudflare Changelog RSS（https://developers.cloudflare.com/changelog/rss/index.xml）：解压 9,767,879 字节（约 9.32 MiB），1562 个 item，日期 2024-02-26 至 2026-11-30；2024/2025/2026 分别 29/499/1034 条。description 共 6,813,133 字节，前 40 条 description 共 193,749 字节。体积主要来自历史条目与 HTML 描述，而非下载图片文件。

原 128 KiB 限制使整个来源报 feed_too_large。维护者裁决：1 MiB 硬上限，超限容错，保留完整条目而不因体积丢弃整批新闻。PR #38 已实现按实际流字节截断并取消读取，恢复完整 RSS/Atom/RDF 条目，残缺条目不入库；有有效内容时 partial、无错误、正常排期，无有效内容仍明确失败。单次 40 条、单源 8 秒、单轮最多两源、白名单、重定向拒绝及 D1 租约/原子写入保持不变。

本地 workerd/D1 实测：HN 5 条、Cloudflare Status 25 条、Changelog 新增 40 条，合计 70 个唯一 URL；Changelog partial=1、errors=0、retry_count=0、耗时 3855ms（墙钟，非计费 CPU）。44 项采集专项测试通过，重复采集幂等。见 [安全准入与采集边界](gln-008-source-safety.md)。截断仅保证已完整取得的条目；40 条窗口可能遗漏高频源或乱序源的更新，不能宣称真正完整同步。

## 3. Workers Free 开源参照

以下项目是研究对象，不是已经验证的性能基准；不将其他项目的免费部署说明等同于观澜生产可行性。

| 项目 | 值得进一步验证的设计 |
| --- | --- |
| [Larafeed](https://github.com/angristan/larafeed) | Workers/D1/Queues；D1 job + outbox、单消息消费批次、租约幂等、条件请求及自适应间隔。 |
| [CFRSS](https://github.com/ituff/cfrss) | Workers/Hono/D1 单人 RSS 阅读器；研究小批量刷新和数据访问成本。 |
| [Ant Reader](https://github.com/rentianyu/ant-reader) | Workers/D1 阅读器；后续核对轻量 XML 解析实现及真实 CPU。 |
| [Cloud Reader](https://github.com/acviana/cloud-reader) | Worker、D1、静态资源单部署的个人阅读器。 |
| [HeadRSS](https://github.com/mu373/headrss) | 可定制外部采集管线与云端同步服务分离；不是完全在 Worker 内解析的性能证据。 |

[Larafeed 运维文档](https://github.com/angristan/larafeed/blob/main/docs/operations.md) 当前描述的应用限制：响应 10 MiB、15 秒、最新 20 条有效新闻；活跃源从 15 分钟起，无变化逐步降频至 24 小时；RSS ttl、HTTP 缓存提示参与计算；每条队列消息一个操作 ID，每批一条消息。其 20 条窗口也服务于 Free 单次 D1 查询数量约束。该文档还给出刷新日志 90 天、终态任务与 outbox 7 天的治理方案，不等于文章保留期限。

Cloudflare 于 [2026-02-04](https://developers.cloudflare.com/changelog/post/2026-02-04-queues-free-plan/) 将 Queues 纳入 Free，账号每天 10000 次操作（读、写、删除合计），[免费队列保留时间](https://developers.cloudflare.com/queues/platform/limits/) 固定 24 小时。队列能够隔离采集任务，但不会取消 Free CPU 限制，且引入重试、积压和额外配额。当前不引入队列/第二 Worker/付费服务。

已有真实 Cloudflare 研究见 [GLN-003 CPU 三阶段](gln-003-cpu-profile.md)：约 32k 字符 Atom，拉取 CPU 4/4/6ms，拉取及解析 14/13/31ms，完整链路 18/45/19ms（各三次，不可直接相减视作模块独占 CPU）。Free Cron 官方 10ms 限制仍存在，偶发成功不代表稳定运行。现有本地 workerd 无法观测计费 CPU；今后优先实测解析热点、条件请求收益与每源 CPU 分布，再判断是否需要轻量解析或队列隔离。

## 4. D1 数据生命周期与容量

产品设计已经要求普通新闻索引保留 90 天，精简去重指纹和消费者处理记忆长期保留，并受用户删除与数据治理约束。当前代码基准未发现自动新闻清理实现；消费者账本不依赖新闻正文外键，并不等于已实现全局过期指纹。

建议每日滚动小批清理，而不是每 90 天清空数据库。优先复用现有 Cron；清理须有独立的有界预算，不能拖垮采集。具体起算时间、再入库是否延长、指纹寿命及物理容量回收均待技术设计。需避免旧 Feed 内容清理后重新成为新消息；可对比 FreshRSS 保留仍在上游窗口内的文章的做法，但不直接改变观澜 90 天设计。

截至 2026-12-01 的官方 Free 配额：D1 单库 500 MB、账号合计 5 GB、每天 500 万行读取/10 万行写入；INSERT/UPDATE/DELETE 与相关索引维护都会影响额度。定时次数本身不等于新闻存量：来源状态覆盖更新，唯一 URL 才产生新新闻行。清理不保证数据库文件立即缩小，需以平台实际存储指标验证。

容量模型：假设新闻及索引平均 3 KB/条（未实测），90 天窗口仅新闻索引预计：

| 日新增 | 90 天条数 | 估算 MB（十进制） |
| ---: | ---: | ---: |
| 100 | 9000 | 27 |
| 300 | 27000 | 81 |
| 500 | 45000 | 135 |
| 1000 | 90000 | 270 |
| 2000 | 180000 | 540 |

模型未包含账号、订阅、消费者记忆、长期指纹和数据库页开销；每日稳定新增与删除都会消耗写额度。后续用实际 D1 database size、rows_read/rows_written、每条新闻边际占用和来源积压监测验证，不能把模型当容量承诺。长期指纹与账本本身也会增长，需另设可验证的数据治理边界。

来源：[D1 Limits](https://developers.cloudflare.com/d1/platform/limits/)、[D1 Pricing](https://developers.cloudflare.com/d1/platform/pricing/)、[Workers Limits](https://developers.cloudflare.com/workers/platform/limits/)、[FreshRSS 归档配置](https://freshrss.github.io/FreshRSS/en/users/05_Configuration.html)。

## 5. 对既定实施的影响

继续阶段四采集能力、阶段五 Mira ID、阶段六订阅闭环、阶段七 Mobile 纵切；不以通用增量获取、队列化、自适应调度、解析器重写或容量优化为前置条件。90 天清理属于已有产品治理目标，进入正式运行前的容量与清理验证，优先于无来源支持的通用增量引擎。Free 生产持续运行的实证要求不因本记录而放宽。此文只归档调查与建议，不新增 Issue、改变验收、部署、清理现存数据或扩展当前施工范围。
