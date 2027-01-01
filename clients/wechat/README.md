# 群聚微信小程序

## 2027-01-01 目前體驗版 1.0.3

新增「我的 → 我的歌單 → 編輯 → 搜索與導入歌曲」：線上搜尋、公開歌單預覽、選取／重複核對與明確匯入。解析只產生預覽；已有歌曲保留原會唱程度，版本變更時先核對目前版本並保留選取。新增動畫詳情的歌曲會唱標記，以及活動歌單的會唱／想唱回覆；只使用 API 確認可回覆的本人或未認領同行，尊重鎖定與群資格。

保存前保留原命令與請求編號；網路中断、408、429 的未知結果由使用者明確核對，重新開啟不自動重送。保存成功後讀取失敗仍顯示已保存。最新清理資料擷取於 2027-01-01 13:15:21（Asia/Taipei），隔離驗證不寫正式資料；線上搜尋與解析的提供者使用實際資料歌曲的 mock，不能冒稱真實平台端到端驗收。正式 parser 設定已唯讀核對啟用，API／前端／bot 保持原版本，web／bot 發布範圍 `none`。

本輪原始碼納入 qgroup 的 `clients/wechat/`，包含公共工程設定與驗證工具；不包含私人工程設定、憑證或資料。外部開發者工具工程保持在原位置。1.0.3 已於 2027-01-01 13:33:36 上傳，微信後台已核對為體驗版，完整體驗碼已顯示。54 項檢查與 TypeScript／微信 Babel／wcc／wcsc 通過；這批新功能尚待手機確認。來源為已同步兩個遠端 main 的 `b81b12f7e5363ad95dcb68f4f0f9874fa7b75e40`，服務包 manifest SHA256 `93b6eaa65737887c40ade47a5006b5cb51d31c7b950699b507cd4e939e0da035`。費用／結算／分房及其他管理編輯器、收款碼、外觀、直播、後台與通知仍未完成。

## 2027-01-01 1.0.2 登入與保存驗收

正常 HTTPS API 已發布為 `6eb0cb0bc7a1180866803d38dd738d9d1b3483a3`，相容前端 `3d662e1c1e36acc209521cd62d4cf44f68a91841`；官方 bot 保持。官方 CLI 已上傳 1.0.2，微信後台已核對為體驗版。管理員已回報手機登入、活動與喜好保存／重新開啟讀取正常；其他體驗成員由使用者自行加入。未送審或正式上架。

1.0.1 活動／登入頁被原 QQ 群資格 fence 擋住的微信 bootstrap 已修正。活動／我的頁提供登入與资格恢復入口。強制 QQ 群資格時，請綁定原本可進看板的 QQ 網站帳號；平台管理員身份不取代群資格。首次微信登入後複製綁定連結，在正常網站登入並核對配對碼，返回小程序確認登入，再測試活動、我的與自己的喜好持久化。

服務包固定 `https://kanban.danndann.cn`，不依賴本機／SSH。開發工程仍使用私人預覽；原 5139 與 SSH 沒有重啟或搬移。完整發布、備份與回退見 qgroup `docs/releases/2027-01-01-wechat-admission.md`。下方帶有「尚未部署／登入／手機驗收」的段落為各階段原始紀錄，以本節狀態為準。


原生 TypeScript／WXML／WXSS 工程，将 Beta 的活动、兴趣、同好、我的四个入口迁入微信小程序。

## 本机运行

用微信开发者工具导入整个目录 `/Users/danersaka/WeChatProjects/kanban`。原 AppID 和 TypeScript 插件配置保持在工程中。

一般开发工程的默认 API 为 `https://kanban.danndann.cn/mini-preview`。这是独立的小程序隔离预览：本机 5139 从私人一致性副本只读加载数据，在内存中操作，通过 SSH 与 server2 OpenResty 转送。使用独立 Cookie，不启动 bot、不向外投递。停止后，服务端预览修改会丢弃；小程序保存的本机草稿仍在本机存储中。原 5101／5138 预览保持。

当前数据擷取时间：2026-12-31 23:42:45（Asia/Taipei），schema22，94 个账号、56 个活动、308 个参与项。副本清除正式登录／授权及真实待送工作，完整性和外键检查通过，图片未复制。当前运行预览的 API 来源为 `codex/wechat-login-20261230` 的 `1d9ba01a3746fb7599d04e974eb28062baf22e1f`，已整合当时两个远端一致的 main；本轮独立账号的源码变更尚未加载到此进程。原 5101 的前端不能作为此 API 的来源版本。

当前 5139 与 SSH 转送已启动。重新启动 5139 时，使用已经配置、忽略版控的私人启动器：

```sh
cd /Users/danersaka/Projects/qgroup
PYTHONDONTWRITEBYTECODE=1 python3 tools/maintenance/auto_cleanup.py run --growth-mib 32 -- python3 artifacts/private/miniprogram-migration-20261230/start-wechat-preview.py
```

不要重复启动已在运行的 5139。私人 `https-preview-runtime.json` 和运行 stage `preview.json` 记录 PID、隧道与用途。完整退役命令为 `python3 artifacts/private/miniprogram-migration-20261230/stop-wechat-preview.py --apply`，先退役独立代理，再停止隧道和 5139；不重启原 5101 或正式 web／bot。

若小程序曾保存旧接口，在「我的 → 设置」改为上述 HTTPS 地址。2027-01-01 已在微信公众平台保存 request 合法域名 `https://kanban.danndann.cn`（不带 `/mini-preview`），开发者工具也已刷新域名信息并重新编译，原域名拦截已解除。域名和 TLS 校验保持开启。

浏览器先打开 `/mini-preview/beta/login`，使用私人运行 stage 的 10 分钟测试码登录指定副本账号，之后重新打开小程序复制的绑定链接。测试码可用 `kill -USR1 <preview.json 的 PID>` 重新生成；不把 AppSecret 输入此页面。AppSecret 和原剪贴档都保全在 qgroup 私人目录，原剪贴档已移出小程序包目录。

## 体验版准备（尚未部署）

体验版、正式版固定使用正常网站 API `https://kanban.danndann.cn`，忽略旧开发接口设置，并隐藏接口切换。普通开发工程仍使用私人预览，不转移 Cookie、草稿或账号。不能把这个开发工程的预览二维码直接作为对外体验包。

`tools/prepare-service.mjs` 在 qgroup bounded runner 的私人 stage 内生成独立服务包。明确提供后端 `QGROUP_API_SOURCE` 和完整 `QGROUP_API_COMMIT`；工具核对来源干净且与提交一致，输出选定源码和逐档摘要，服务包的 `SERVICE_BUILD=true` 保证开发者工具及审核环境也使用正常网站 API。工具不会上传、送审或部署。

后端须先依 qgroup `docs/miniprogram-release.md` 整合、验证和发布：沿用持久化数据库与原生 web 服务，配置私密的 AppSecret 和独立微信签署金钥。正常网站绑定使用 `/beta/login`，没有私人测试码。重启后先刷新 session，再查询原请求；独立账号和偏好应保留，已登出结果不能恢复。新增 `tools/check-wechat-persistence.mjs` 使用最新清理副本验证普通网站 Cookie、重启、SQLite online backup 还原及另一装置登入，身份提供者为模拟回应，不等于正式备份或真机验收。

`tools/verify-service.mjs` 是体验版准备的完整本机检查入口，须在 qgroup bounded runner 中执行，并提供 `QGROUP_API_SOURCE`、`QGROUP_API_COMMIT`、`QGROUP_PREVIEW_SNAPSHOT`。`QGROUP_MEDIA_SOURCES` 为 JSON 数组，指定已保全、未使用的私人图片副本根目录；工具按数据库摘要、大小、权限与 inode 核对并共用图片，不下载或修改原件。检查涵盖完整群配对备份及其原群投影、SQLite 还原、登录恢复，以及实际服务包的 TypeScript／微信 Babel／WXML／WXSS 编译和三个运行环境的接口分流。成功后退役服务包与测试数据库，保留来源 manifest 和结果；失败保留原结果及资料。服务包编译使用公共工程设置，不要求或携带私人工程设置。

原 5139 与隧道不在本轮重启，当前登入保持；其后端仍是旧版。服务包开放前仍须新版真实手机登入／绑定及页面验收，不能用之前的基本手机回报替代。

## Beta 手机版排版

四个主入口已改为紧凑页头与浮动图标导航。活动使用日期时间轴；兴趣提供发现／排行／社群及类别筛选；同好支持音乐／番剧与经名册核对的活动范围；我的包含日程、待处理事项、三栏活动捷径及收藏摘要。活动详情以资讯、报名和名册卡片为主，其他功能从「更多」进入。原有输入、报名确认及未知结果核对保留。

图标重建：`PYTHONDONTWRITEBYTECODE=1 python3 tools/generate-icons.py`。本机检查覆盖新增页头和底部导航；本轮仍需用新的预览二维码检查微信原生排版与触控，不需要重复绑定或网站登录。浏览器 WXML／HTML 排版近似检查不代替原生手机验收。

## 已迁移页面

| 页面 | 内容 |
| --- | --- |
| 活动 | 近期、已报名、我发起的、往期；搜索、状态筛选、分页；调查和草稿入口 |
| 活动详情 | 安排、报名预览与确认、名册、分房、歌单、费用、已发布结算、分享 |
| 意向调查 | 创建意向或日期／时段投票、回复、都不方便、撤回、结果名单、历史轮次；追加候选、结束、转正式活动 |
| 发起／草稿编辑 | 正式活动字段、本机及服务端草稿、版本核对、修改原因、发布、删除、未知结果核对 |
| 兴趣 | 音乐和番剧列表、搜索、排序、详情、相关歌曲与同好 |
| 同好 | 音乐／番剧共同项、搜索、排序、经正式名册核对的活动范围、个人成分与共同活动 |
| 我的 | 日程卡、分组待处理事项、三栏活动捷径、收件箱、个人成分／番剧／歌单摘要、记录、设备与设置 |
| 个人编辑 | 成分词条与熟悉程度；番剧观看状态、进度、喜欢程度及分享；歌单新增、修改、移除及会唱程度 |
| 收件箱 | 全部、未读、待办；分页、标记本页已读；调查通知进入调查详情 |
| 设置／登录 | 修改称呼、本机接口、手册和隐私链接；微信独立账号建立／登录、可选的已有网站账号绑定、配对码与断线结果查询 |

使用既有 `/api/v2` 契约及账号 scope、CSRF、Origin、Cookie 和请求编号。接口 Cookie 分开保存；账号或接口改变后丢弃旧响应。活动时间带明确时区。修改及发布在收到未知结果或限流时保留原命令和请求编号，不自动重复提交；调查由用户明确重试原操作，草稿使用原请求编号查询结果。

## 验证与边界

```sh
cd /Users/danersaka/WeChatProjects/kanban
npm run check
npm test
# 当前 5138 已运行时，只读核对页面与数据
QGROUP_LOCAL_API=http://localhost:5138 npm run test:local
```

工具优先使用工程依赖，也可使用已存在的 qgroup TypeScript，不另复制 node_modules。`check` 包含 TypeScript、已安装微信开发者工具内附 Babel 的 JS 转换／ES5 语法检查，以及官方 wcc／wcsc 编译。工程已开启 `es6` 和 `enhance`，避免预览上传保留可选链等不受支持的语法；本机检查通过仍须另外核对实际预览上传。完整本机验证通过 qgroup bounded runner 运行 `tools/verify.mjs`，另外在独立内存副本上检查调查幂等、阶段推进、追加候选、回复与撤回、转正式活动，以及草稿创建／修改／结果查询／发布／删除。

微信登入后端候选在 `/Users/danersaka/Projects/qgroup/.rebuild-data/wechat-login-20261230`，分支 `codex/wechat-login-20261230`。未绑定微信可在小程序填写站内称呼、同意隐私政策并确认建立独立账号，不需要网站或 QQ 登录；已有网站资料的人可选择绑定。同一微信再次登录会回到同一账号，独立账号不会与已有网站资料自动合并。未知建立结果先查询原请求，禁止自动重复提交。新账号只按原群 self_join 政策获得一般成员资格，不获得管理员或其他群权限。原群要求先保存音乐成分时，独立账号也须从「我的 → 我的成分 → 编辑」完成至少一项音乐喜好，再查看活动或报名。

2027-01-01 的独立账号变更属于本机候选，尚未更新已登录的 5139 预览进程，也未正式发布。当前预览仍保留原来的登录与绑定状态；只重新编译小程序不会更新已运行的后端。后续更新预览须保全其内存资料及登录状态，不能以重新初始化副本代替。

完整验证须明确指定这份来源，避免测试退回不含新接口的旧 Beta：

```sh
cd /Users/danersaka/Projects/qgroup
QGROUP_API_SOURCE=/Users/danersaka/Projects/qgroup/.rebuild-data/wechat-login-20261230 QGROUP_PREVIEW_SNAPSHOT=/Users/danersaka/Projects/qgroup/artifacts/private/mini-preview-snapshot-20261231-2 PYTHONDONTWRITEBYTECODE=1 python3 tools/maintenance/auto_cleanup.py run --growth-mib 96 -- node /Users/danersaka/WeChatProjects/kanban/tools/verify-preview.mjs
```

此验证包括微信登入／绑定、测试账号登入、断线结果恢复、装置／期限／撤销以及前缀传输，身份提供者为模拟回应，禁止外部 I/O；会核对既有账号、收藏、权限及网站工作阶段保持一致。HTTPS 服务已另配置真实微信提供者，完成网站副本账号登录、微信绑定及开发者工具小程序登录；「我的」重新读取后显示指定账号、已报名活动和未读数。用户已在手机微信扫码，并确认指定账号、「活动」和「我的」页正常；手机基本验收通过，其他交互尚未完整验收。

真实身份交换只在后端配置 `REBUILD_WECHAT_APP_ID` 和 `REBUILD_WECHAT_APP_SECRET_FILE`（仅拥有者可读的私密凭证文件），不把 AppSecret 或 session_key 写入小程序。最新清理副本、测试网站登录与独立 Cookie 均已提供；当前不写入正式环境。

模拟器登录及「我的」读取已核对，用户手机微信扫码后也已确认账号、活动与我的页正常；其他页面操作和手机触控尚未完整验收。CUA 在收件箱操作时遇到 macOS 画面擷取错误，无法确认该次跳转结果；没有开启 CLI 服务端口。实际预览上传已在开启 es6/enhance 后通过，手机基本验收也已完成。无需重复网站登录或后台域名配置。

完整 Beta 迁移仍有未完成项：费用／结算／分房及活动管理编辑器、歌单在线搜索与导入、番剧歌曲会唱标记、收款码、外观、直播、后台及通知。微信账号关联已在隔离副本、开发者工具及手机微信基本验收核对。现有查看页不会冒充这些编辑功能。正式写入与小程序发布未启用。

原始小程序已保全在 qgroup 私人目录 `artifacts/private/miniprogram-migration-20261230/starter.tar.gz`；原 Beta 参考提交 `010ff439417009dcfec205c869f69d879250a924`。阶段索引 `resume-index.json` 引用本轮源码摘要、成功和失败结果及容量记录，不包含私人数据副本。

正式发布范围：`none`。本轮修改本机小程序与隔离开发工具，新增独立 HTTPS 测试代理，没有部署或重启正式 web／bot。完整接续位置、成功／失败结果和退役命令见 HANDOFF.md；以下为前轮历史记录。

2026-12-30 接续修正：5138 原先只注入 Cookie 请求头，API 已解析的 Cookie 没有同步，导致读取报未登录。现已修正并加入个人编辑写入白名单。个人输入按接口与账号分开保存，草稿保留原版本与成分代次；未知结果仅由用户明确核对原请求。服务端成功后重新读取失败会显示读取错误，不自动重写。

2026-12-31 验证：后端 TypeScript、473 项 HTTP 契约、235 份浏览器绑定与 122 项后端／相容性测试通过；小程序编译、23 项检查（含 5138 只读读取）、8 组隔离业务流程及微信既有账号绑定通过。成功结果见 qgroup 私人 `bounded-stage-avwkn0af/result.json`；之前失败保持，并分别修正来源摘要／浏览器清单、测试参数型别、访客授权的外键测试数据与仅启动旧 schema 的接口清单测试。重新登入网络失败时不再显示旧配对连结。
