# 群聚看板

群聚看板是日音社群用來約唱、聚餐和安排線下活動的報名工具。群友可以看時間、找同伴、報名或候補。發起人可以從徵詢時間一路處理到出席、分攤和收款。網站也提供音樂、番劇和同好功能，並透過 QQ 群機器人傳遞活動消息。

[開啟看板](https://kanban.danndann.cn/) · [Beta 活動列表](https://kanban.danndann.cn/beta/activities) · [操作說明](https://kanban.danndann.cn/guide) · [本機啟動](#本機啟動) · [接手 Beta](docs/beta-handoff.md) · [服務與維運](docs/service-map.md)

## 使用看板

**網站預設進入 Beta。** 可從頂部或個人選單切回舊版，舊版首頁的「體驗新版」可切回 Beta。瀏覽器會記住明確的選擇。兩個版本共用帳號與活動資料。兩邊的發布、報名和退出都會影響真實活動。想試操作請用下方的本機預覽。

| 想做的事 | 從這裡開始 |
| --- | --- |
| 找一場活動 | 在[活動列表](https://kanban.danndann.cn/beta/activities)按日期瀏覽，從卡片看類型、時間、發起人、地點和參加情況。 |
| 報名或修改備註 | 開啟活動詳情，確認場次和限制，視需要填寫備註。提交後看自己的報名或候補狀態，回到同一頁可修改備註。 |
| 約大家出來 | [發起活動](https://kanban.danndann.cn/beta/activities/new)，填寫安排和名額。若是凌晨場，選時間時一併核對實際日期。 |
| 管理已發起的活動 | 從活動詳情管理安排、參加人員和結算，也可從[我的活動](https://kanban.danndann.cn/me/activities)進入。 |

首次使用依提示完成 QQ 授權及站內確認。若登入後仍看不到活動，先看頁面提示的群組資格或成分要求。帳號找回、同行、退出期限及費用規則見[使用手冊](docs/user-guide.md)，資格判定見[群組准入](docs/group-admission.md)。

## 本機啟動

在倉庫根目錄使用 Node.js 22.22.3、npm 10.9.8 和 Python 3。建議先用這組版本。若 `better-sqlite3` 需要本機編譯，還需 Python、make 和 C++ 工具鏈。請使用乾淨的本機環境，勿載入正式服務的環境檔。

### 用範例活動試操作

首次安裝並建置前端，再啟動帶有測試資料的 API 和網站。

```sh
npm ci --no-audit --no-fund
npm run build:frontend
node_modules/.bin/tsx apps/api/testsupport/preview.ts
```

打開 [預覽首頁](http://127.0.0.1:5082/) 或 [Beta 活動列表](http://127.0.0.1:5082/beta/activities)。預設預覽使用記憶體 SQLite 和模擬 QQ 授權，不需正式金鑰。用 [健康檢查](http://127.0.0.1:5082/api/v2/health) 確認 `ok` 為 `true`。按 Ctrl+C 結束後，伺服器資料會重設，瀏覽器內的草稿可能保留。

這個流程讀取建置好的前端。改完畫面要重新建置並重啟預覽。需要名冊、投票、音樂或圖片測試情境時，見[本機測試指南](docs/unified-rebuild/local-testing.md)。

### 邊改邊看

完成上面的依賴安裝和首次建置後，執行以下指令。

```sh
npm run dev:rebuild
```

開啟 [Vite 開發站](http://127.0.0.1:5080/beta/activities)。Vite 代理 API 和 QQ 回呼到 `127.0.0.1:5081`。開發站預設使用 `.rebuild-data/unified.sqlite3`，重啟會保存資料。這裡沒有自動載入 5082 的範例活動和模擬登入。兩種模式均無須啟動正式 bot。

## 專案結構

目前網站、API 和官方 QQ bot 使用 TypeScript 與 npm workspaces。指令中的 `rebuild` 是現行應用沿用的名稱。網頁頂部的「舊版」也在這套 React 應用裡。

| 要改什麼 | 入口 |
| --- | --- |
| 網頁路由與原版活動 | [React 路由](apps/web/src/main.tsx)、[原版活動](apps/web/src/kimi-activities.tsx) |
| Beta 四個核心流程 | [設計規範](docs/beta-design.md)、[元件與驗收交接](docs/beta-handoff.md)、[表單控件](docs/beta-form-controls.md) |
| HTTP API、登入和權限 | [Fastify 應用](apps/api/src/app.ts)、[測試預覽](apps/api/testsupport/preview.ts) |
| 群指令、回呼與通知 | [官方 bot](apps/bot/)、[日誌](docs/bot-logging.md) |
| 微信小程序 | [原生客戶端](clients/wechat/)、[1.0.4 提審狀態](docs/miniprogram-review-readiness.md)、[UGC 巡檢與投訴](docs/miniprogram-ugc-operations.md) |
| 共用行為 | [契約](packages/contracts/)、[業務規則](packages/domain/)、[SQLite](packages/database/)、[執行設定](packages/runtime/) |
| 建置、遷移和服務管理 | [建置工具](tools/rebuild/)、[遷移工具](tools/migration/)、[發布工具](deploy/) |

早期 Python 網站、`ui/board/` 和舊版 bot 仍有歷史相容及還原用途。修改當前網站請從 `apps/web` 開始。根目錄的 `npm run build` 和 `npm run test:ui` 針對早期前端。

## 驗證修改

| 目的 | 指令 |
| --- | --- |
| 檢查 TypeScript | `npm run typecheck:rebuild` |
| 檢查契約與型別，建置網站 | `npm run build:frontend` |
| 一起建置前端和 API | `npm run build:rebuild` |
| 執行 Vitest | `npm run test:rebuild` |
| 執行瀏覽器測試 | `npm run test:e2e:rebuild` |

改 Beta 可先跑[活動流程測試](docs/beta-handoff.md#本機回歸)。瀏覽器測試會自行啟動預覽，先關閉佔用 5082 的程序。macOS 有安裝 Google Chrome 時預設使用它，其他環境可用 `npx playwright install chromium` 安裝測試瀏覽器。

合成資料適合開發和重現邊界情況。要驗收實際頁面與操作效果，使用最新、已核對刪除紀錄的隔離副本，移除正式登入憑證及待送工作，關閉群通知與外部投遞。私人資料、圖片和驗證產物只放在忽略版控且限制存取的目錄。詳見[專案工作規則](AGENTS.md)與[隱私維運](docs/privacy-operations.md)。

## 功能與規則

部分契約文件保留了舊 Python 實作的路徑，適合查閱業務背景。修改現行行為時請對照 [TypeScript 契約](packages/contracts/)和對應測試。

| 領域 | 查閱文件 |
| --- | --- |
| 活動 | [發起與變更](docs/activity-contract.md) · [時間投票](docs/time-poll-contract.md) · [報名與名冊](docs/roster-contract.md) |
| 費用 | [結算](docs/settlement-contract.md) · [包間分攤](docs/room-settlement-contract.md) · [收付款](docs/finance-contract.md) |
| 身份與資料 | [身份與找回](docs/identity-contract.md) · [群組准入](docs/group-admission.md) · [對外 API](docs/public-api.md) |
| 興趣 | [成分存取](docs/music-access-policy.md) · [個人歌曲](docs/personal-songs.md) · [歌單匯入](docs/playlist-import.md) · [番劇](docs/anime-module.md) |

## server2 部署与保全

[服務分布](docs/service-map.md)記錄各服務實際版本、資料位置和維護入口。[發布紀錄](docs/releases/)保存每次切換的來源、核對結果與回退資訊。合併或推送 `main` 不會自動部署。

1. **界定範圍。** 修改前先讀[發布與相容性規則](docs/deployment-policy.md)。標明 `web`、`bot`、`both` 或 `none`。共用 schema、outbox、權限、深連結和設定變更要核對兩端。純文件屬於 `none`。
2. **固定來源。** 從最新 `main` 建立 `codex/*` 分支。驗證後合入 `main`，核對 [git.dan.tw](https://git.dan.tw/dan/jmusic-qgroup) 與 [GitHub](https://github.com/lyangjyehaur/jmusic-qgroup) 兩端的分支 SHA。`origin` 的抓取與發布來源維持 git.dan.tw。新 clone 需另行核對推送設定。
3. **先確認能回退。** 核對現行 web、bot、前端與資料庫相容性，保留已驗證的前一版包及 manifest。核對 `qgroup-backup.timer` 的成套備份、`.complete.json`、SQLite、圖片、刪除權威和檢查點。還原前套用最新刪除紀錄，禁止將刪除權威一起回退。
4. **建置和切換。** 指定遠端 `main` 已包含的完整提交，執行 `python3 deploy/check_release_source.py --commit <完整 SHA>`。通過後只在乾淨目錄建置該提交的封存。純 UI 依[前端獨立發布](docs/frontend-release.md)核對線上 API 版本與指紋，只切換靜態包。API 或 bot 依[原生 systemd 發布](docs/native-runtime.md)核對固定 Node、逐檔摘要及實際程序。
5. **核對結果。** 檢查公開 HTTPS 的 `/api/v2/health`、`/api/v2/version`、前端資源與受影響流程。確認僅有一個正式投遞者，保全待送、重試和結果不確定的工作。若須回退，先核對版本組合與資料相容性，再使用已保存的固定包。更新發布紀錄和服務分布。

| server2 上的項目 | 位置 |
| --- | --- |
| 原生服務版本包 | `/opt/qgroup-native/releases/` |
| 獨立前端 | `/opt/qgroup-frontend/current`。核對 manifest 和 PWA build ID，`/api/v2/version` 只用於辨識 API |
| 正式資料庫 | `/var/lib/qgroup-unified/data/kanban.sqlite3` |
| 刪除權威與固定檢查點 | `/var/lib/qgroup-erasure`、`/var/lib/qgroup-checkpoint` |
| 每日成套備份 | `/var/backups/qgroup-unified` |

在 server2 上唯讀檢查服務、計時器與最近十分鐘的日誌可用以下指令。健康檢查只說明程序狀態，仍須驗證實際操作和資料。

```sh
systemctl status qgroup-native@web.service qgroup-native@bot.service --no-pager
systemctl list-timers 'qgroup-native-health@*' qgroup-backup.timer --no-pager
journalctl -u qgroup-native@web.service -u qgroup-native@bot.service --since '10 min ago' --no-pager
```

成套還原限制見[統一版切換紀錄](docs/releases/2026-11-25-unified-rebuild.md)，舊包保留與退役見[版本清理規則](docs/release-cleanup.md)。

舊 Python、Docker 切換、歷史設定及早期操作紀錄可查[改版前的 README](https://github.com/lyangjyehaur/jmusic-qgroup/blob/3ada7d76993d5c2e6db232ec344972ac229041bd/README.md)。現行服務請依上方原生發布文件操作。
