# 官方 bot 成分排行

日期：2026-12-06（Asia/Taipei）。变更发布范围：`bot`，仅扩充 TypeScript bot 指令、公开唯读查询与帮助；本項已隨 `both` 成套變更正式部署，見[發布紀錄](releases/2026-12-06-bot-ranking-layout.md)。

## 操作

- `/排行`：全站领域、细分各前 10 名；别名 `/排行榜`、`/rank`、`/ranking`。
- `/排行 领域`、`/排行 領域`：领域前 10 名。
- `/排行 细分`、`/排行 細分`：细分前 10 名。
- 空分类明确显示暂无词条；有词条但无人选择时显示 0 人。其他参数提示可用分类，不选择活动。
- 普通文字与 Markdown 使用同一读取交易；完整排行链接使用现有 `/music?explorer=popular`，分类查询加对应页面锚点。
- Markdown 的人数链接到对应 `/music/entries/:id?explorer=popular` 词条详情，保留粗体；「谁选了」名单沿用网站的登入及已保存成分要求，bot 不读取或显示选择者身份。

## 统计与相容性

统计口径与网站 `musicCatalog` 相同：按已保存成分的选择人数排序，每份成分对同一词条只计一次，不按熟悉度加权；排除 `erased_at` 非空及 `profile_retirement` 标记的成分。相同人数复用网站 `rankMusic` 的中文名称／词条 ID 顺序。

回复明确标注全站统计，不推断本群成员。SQL 只加载词条 ID、名称、类型及人数，不加载会员称呼、QQ、性别、留言或身份关联。词条名称清除消息 mention、链接与 Markdown 语法，并限制显示长度；每类最多 10 项。

沿用官方群政策、直接提及、去重、模拟模式、发出前再次检查、Markdown／纯文字及域名限制。没有修改 schema、outbox、群设置、网站 API 或入口，也不生成通知工作；保留 Python bot 不新增此能力，既有指令继续与 Python 基线比对。

## 简繁指令保全

现有全部指令已支持简繁输入；排行名称本身没有简繁差异，分类参数接受 `领域／領域`、`细分／細分`。本次确认只补充测试、验收工具及文档，发布范围为 `none`；原排行功能的发布范围仍为 `bot`。

- 明确的输入清单覆盖 TypeScript bot 全部 27 个规范指令，以及 `签到／簽到`、`帐本／帳本`、`排行榜` 别名；保留 Python bot 覆盖既有全部 26 个指令。
- 核对普通／全角斜线、直接提及、活动序号与短码、纯文字与 Markdown 回覆、群消息路由及按鈕回呼的 ACK 与指令结果。指令后的参数保持原样，不转换活动 ID 或缩写续读编号。
- 缩写的 `缩写／縮寫` 与 `继续／繼續、下一页／下一頁` 组合保留续读编号，包括引用消息场景；不同群仍不能读取其他群的续读结果。
- 完整比对既有 TypeScript／Python 别名集合，包含英文别名，避免只测剩余别名而漏掉已被移除的输入。
- 使用 2026-12-06 08:09:08（Asia/Taipei）取得的隔离副本核对 29 组公开指令／别名及两组排行分类；简繁回复完全相同，副本摘要不变，无外部投递。

## 验证

- `npm run typecheck:rebuild` 通过；TypeScript bot 与现有排行规则共 17 档、161 项测试通过，包含新增排行、分类、空数据、清理、只读、群政策、简繁指令路由及保留指令差分。执行 `npm run test:rebuild -- apps/bot packages/domain/src/music-rankings.test.ts --maxWorkers=1`，避免同步 Python 差分测试并行争用资源。
- 保留 Python bot 全套回归 317 项通过，包括指令、协议、Markdown、群政策、outbox、缩写与续读。执行 `PYTHONPATH=tests:. python3 -m unittest discover -s tests -p 'test_bot*.py' -q`，沿用测试间的顶层导入。
- `node tools/rebuild/build-api.mjs` 与 `npx tsx tools/rebuild/smoke-bot.ts` 通过，覆盖已建置的排行查询、worker、ACK、连接恢复、投递所有权及正常停止；只使用本机平台与模拟发送。
- 2026-12-06 08:09:08（Asia/Taipei）从正式环境唯读取得一致性副本，保留删除记录并清除凭证、待送工作与外部投递。范围为业务 SQLite、配对图片及删除记录：31 场活动、174 位参加者、74 个使用者，含 92 份有效成分、164 个词条。
- 新 bot 的领域／细分各前 10 名与网站完整词库计算结果相同；三个分类的已建置回复与源码回复相同。核对前后副本逐档摘要不变，没有产生真实群消息。验证工具为 `tools/rebuild/verify-bot-ranking-preview.ts`，私人副本与结果位于忽略版控的 `artifacts/private/bot-ranking-20261206/`。
- 副本对应的正式 API 来源为 `ed87af4bc1c243a9ac79960a42f5b5e350155942`；该版本的词库计数、排行排序、成分退出规则及网页排行入口源码与本轮依赖相同。schema、outbox 与现有入口未改变，变更范围为 `bot`。

以上保留最初的本机及隔离副本验收记录；功能已随[排行与消息排版发布](releases/2026-12-06-bot-ranking-layout.md)上线。2026-12-07 的[独立编号修正](releases/2026-12-07-bot-ranking-numbering.md)补充真正空行结束 Markdown 列表，避免细分接续为第 11 名；本日另已发布[人数连结](releases/2026-12-07-bot-ranking-entry-links.md)，点击人数可到词条详情；真实 QQ 客户端显示与点击仍待正常使用确认。
