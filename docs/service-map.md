# 服務分布與維護入口

2027-01-02 16:26:31（Asia/Taipei）完成[微信活動預約／報名 1.0.5 整改](releases/2027-01-02-wechat-registration.md)發布後核對。API `726abe087c6ad61c087d57be5f6c51c96d6fccf2`（PID 537465），相容前端 `4ef2867081e3f3b6122acc58fe2398586761bbc4`，官方 bot `44ba51f5f6524f3d6295005f188b12c157348e39`（PID 588）保持。發布範圍 web（API＋前端版本標記），網站畫面来源保持；後台已核對體驗版 1.0.5，介紹掃碼、最終隱私及真機驗收／重新送審待完成。本次文件補充範圍 none。

2027-01-02 10:50:22（Asia/Taipei）完成[Beta 名單、搜尋與操作提示](releases/2027-01-02-beta-lists.md)發布後核對。前端 `7e64526202b7d338dfa80eaf10cad0e90099f535`，API `9b75271e818d7ebe56f2ff9f521c37668e9813da`（PID 344446），官方 bot `44ba51f5f6524f3d6295005f188b12c157348e39`（PID 588）。本次僅切換前端，兩個原生服務均持續運行。

前次於 2027-01-01T12:07:11.225980+00:00 完成[微信 1.0.4 API 與相容前端](releases/2027-01-01-wechat-submit.md)後續唯讀核對。API `9b75271e818d7ebe56f2ff9f521c37668e9813da`（PID 344446），前端 `13f5858a337f1d6b41becbfd89e6497739f432cd`，官方 bot `44ba51f5f6524f3d6295005f188b12c157348e39`（PID 588）保持。發布範圍 web，API 與相容前端；本次文件補充範圍 none。固定 manifest、實際 exe/cwd、健康、原設定／已完成投遞及前後備份通過。2027-01-01T11:28:05.929Z 自然週期產生新版配對備份，249 檔摘要及原群投影 integrity/FK 通過，監測完成。官方 CLI 已上傳小程序 1.0.4，後台已核對為體驗版並保存 UGC 聲明。最終隱私指引及審核表單已完成草稿，尚未提交；本次包真機驗收、附屬興趣類目與來源權利仍待確認。備案仍為管局審核中。原開發預覽保持。

[小程序 1.0.3](releases/2027-01-01-wechat-songs.md) 已於 2027-01-01 13:33:36（Asia/Taipei）上傳並核對為體驗版，新增歌曲搜尋／匯入、動畫會唱與活動歌單回覆；公共來源在 `clients/wechat/`。1.0.2 的管理員登入／保存驗收通過，1.0.3 新功能真機驗收尚待確認；可自行加入其他體驗成員。13:27:12 唯讀核對 API／前端／bot 的實際版本與上述紀錄相同；本輪 web／bot 發布範圍 none。沿用 server2 正常 HTTPS API、持久化業務 SQLite 與 `qgroup-native@web.service`，不新增常駐服務、端口或業務資料副本。新增私密檔 `/etc/qgroup-native/wechat-app-secret`、`wechat-session-secret`，服務帳號 0600，父目錄 root:qgroupsvc 0710；以獨立私密憑證流程保全，不放網站備份。本次啟動按未滿一小時的既有規則沿用配對備份，2027-01-01T04:12:52.195Z 自然週期再產生新備份，249 個檔案摘要及主庫／原群投影 integrity/FK 通過。微信後台備案「管局審核中」；管理員已回報手機登入、活動與喜好保存正常；正式版本審核仍未提交，見[小程序發布](miniprogram-release.md)。開發用 `/mini-preview` 與已登入記憶體預覽保持。

目前原生切換工具固定 `b6e390e5838a7a843e34a0c63e19711cbfc3798f`；備份 adapter 固定 `95354d39b8f267a3152cc2af4e94e4213f198f5e`，原 scoped verifier／固定 Node／配置／timer 沿用。前次應用、SQLite 暫存權限與多群交接證據分別見[退群標識](releases/2026-12-23-beta-roster-fix.md)、[暫存權限](releases/2026-12-21-native-tmp-permissions.md)與[多群切換](releases/2026-12-21-multi-group.md)。main 與文件提交不代替上述運行來源。

先前 Beta 整合驗收的臨時服務使用 `127.0.0.1:5099`，以 2026-12-20 09:23:04（Asia/Taipei）的最新清理一致性副本逐場景核對，服務已停止，成功場景展開副本已退役；原失敗、擷取包及結果保留。這些是本機驗收與發布準備，不是正式版本。詳見[整合紀錄](beta-integration-development.md)，服務文件範圍 `none`。

本機 Beta 預覽另沿用 `http://127.0.0.1:5098/__preview`，只使用清理副本，停用通知、外部投遞與背景排程，不啟動 bot。本輪保留預覽與資料／依賴；其實際來源、程序及狀態以 `artifacts/private/beta-hosted-drafts-20261220/preview-status.json` 與 `artifacts/private/beta-integration-20261220` 的私人紀錄為準，不冒用正式版本。

2026-12-27 [Beta 整合預覽](beta-handoff.md) 使用 `http://localhost:5101/beta/activities`，直接進入選定活動仍用 `/__preview`。來源在 `.rebuild-data/beta-personal-20261220`，啟動腳本為主工作目錄私人 `artifacts/private/beta-my-anime-20261222/preview.ts`。2026-12-27 01:48（Asia/Taipei）核對本機前端與 API 來源為 `510aad843d7a1ab1c490c18fc42a05e9d319f906`，本輪變更為 `web`（frontend）。來源與逐檔摘要見 `artifacts/private/beta-participation-p1-20261227-0131/source-manifest.json`，預覽頁面驗證由同目錄 `live.stage` 指向的 `smoke.json` 追溯。實際 PID、靜態產物和資料庫沿用 `artifacts/private/beta-activity-rooms-playlist-20261221/preview-status.json` 記錄。保留 2026-12-21 19:01:51（台北時間）的清理副本及本機修改。僅 loopback，固定為本機活動發起人。名冊、費用與結算可在本機預覽，提交限制保持。開放指定活動分房／歌單、個人稱呼／成分／歌單／番劇標記、標記已讀和本機直播設定。登入裝置只讀。[興趣與同好](beta-discovery-handoff.md)及[Beta 詳情](beta-discovery-details.md)沿用相同資料庫；[我的番劇](beta-my-anime-development.md)的功能測試與資料驗證保留在 `artifacts/private/beta-my-anime-20261222`，[載入與更新提示](beta-design.md#載入與更新提示)更新與離線恢復驗證見 `beta-participation-20261226-2052`，舊浮動提示驗證保留在 `artifacts/private/beta-floating-update-20261222`；原骨架驗證保留在 `beta-feedback-20261222`；前一輪探索證據保留在 `beta-discovery-details-20261222`；實際 SHA 仍讀取上述預覽狀態。番劇海報由同源端點讀取已按摘要核對的本機唯讀素材。私人 `poster-refs.json` 記錄與 `fixture-content` 共用的不可變檔案，停用預覽前保留，退役時核對來源和 inode 後只移除預覽連結。限制外部請求，僅直播來源使用公開 Bilibili 介面。正式資料、bot、通知投遞與排程保持隔離。

`http://127.0.0.1:5108` 仍由 `artifacts/private/beta-me-live-20261222/live.mts` 提供監控和舊版對照，狀態見 `artifacts/private/beta-live-preview-20261220/preview.json`，`active-stage.json` 指向含獨立直播庫的隔離資料目錄。5101 使用相同的直播庫與唯一的 5108 監控程序，沒有另一個輪詢者。停止 5108 會使狀態過期。退役時先核對兩個程序、依賴與使用者修改，再退役資料與可重建產物。5098／5099 對照保持。本輪只更新本機預覽。

## 主機分工

| 主機 | 本專案常駐服務 | 資料責任 |
| --- | --- | --- |
| server2 | 統一網站 API、官方 QQ bot、番劇海報 imgproxy；HTTPS 入口由既有 1Panel／OpenResty 提供 | 本站唯一正式業務 SQLite、獨立直播 SQLite、使用者圖片、番劇原圖、刪除權威與檢查點；前端靜態產物與成套備份 |
| server4 | 番劇公開 metadata 快取轉送、Spotify 歌單 GET 轉送 | 番劇公開資料快取；Spotify 沒有資料庫或持久快取 |
| server5 | QQ 帳號 runtime、群名提醒、群成員被動觀測、公開歌單解析 API | QQ 登入資料、群名持有／人工暫停狀態及私人觀測紀錄；歌單解析僅有記憶體快取 |

下方功能清單共 9 個常駐服務，HTTPS 入口另沿用既有 OpenResty。另有 4 個防火牆設定單元，以及 server2 的備份／健康 timer 與一次性備份工作。server4 另有無常駐程序的私人建置環境，只供發布建置。防火牆單元的 `active (exited)` 表示規則已設定，沒有常駐處理程序；備份 service 平時 `inactive`、timer `active (waiting)` 是正常狀態。

## 呼叫關係

```mermaid
flowchart LR
  browser[使用者瀏覽器] --> ingress[server2 HTTPS 入口]
  mini[微信小程序] --> ingress
  ingress --> web[server2 網站 API 與前端]
  web --> db[(server2 業務 SQLite)]
  official[server2 官方 bot] --> db
  web --> live[(server2 獨立直播 SQLite)]
  web --> bilibili[Bilibili HTTP／WSS]
  official --> live
  official --> qqofficial[QQ 官方機器人 API]
  official --> officialevents[(私人官方成員觀測 SQLite)]
  official --> officialstatus[私人資格 status]
  web -->|每請求唯讀核對| officialevents
  web -->|前後一致與 heartbeat| officialstatus
  web --> images[server2 imgproxy]
  web --> anime[server4 番劇 metadata 轉送]
  anime --> sources[Bangumi／Jikan／AnimeThemes 等公開來源]
  web -->|簽名刷新訊號| reminder[server5 群名提醒]
  reminder -->|公開活動唯讀 API| web
  reminder --> account[server5 QQ 帳號 runtime]
  account --> groups[QQ 群名]
  account -->|OneBot 自然事件| observer[server5 群成員觀測]
  observer --> observations[(私人觀測 SQLite)]
  web -->|公開歌單解析| parser[server5 歌單解析]
  parser --> music[網易雲／QQ 音樂／Apple Music]
  parser --> spotify[server4 Spotify 轉送]
  spotify --> spotifyup[Spotify 公開歌單資料]
```

官方 bot 與 QQ 帳號 runtime 是不同的連線、身份與投遞方式。官方 bot 使用本站 outbox；群名提醒讀取公開活動並透過本機 OneBot 改群名。個人與活動歌單匯入已接入 server5 parser；server2 只轉送公開歌單網址，金鑰留在私人服務環境，不交給瀏覽器。

已發布的[官方成員觀測](official-membership-observation.md)沿用 server2 `qgroup-native@bot.service`；私人事件／待關聯身份存於 bot 日誌目錄下的 `membership-observation/events.sqlite3`，啟動時有兩次官方唯讀權限查詢。角色接口回傳普通成員，名單接口尚未開放（`11253`）。事件永久保留，私人初始副本已保全。網站每小時配對備份 v3 保存獨立 `membership.sqlite3`，不直接恢復資格；每日 systemd 成套備份仍沿用原契約，不宣稱它直接納入觀測庫。

## 服務清單

| 主機／服務 | 管理名稱 | 入口與依賴 | 記憶體限制 |
| --- | --- | --- | --- |
| server2 網站 | systemd `qgroup-native@web.service` | `127.0.0.1:8791`；共用業務 SQLite、獨立直播 SQLite／Bilibili HTTP與WSS、前端父目錄、私人觀測 SQLite／status 唯讀核對、imgproxy、番劇轉送、群名刷新接收端、server5 歌單解析 | 512 MiB |
| server2 官方 bot | systemd `qgroup-native@bot.service` | 無 HTTP 入口；共用 SQLite／outbox、獨立直播 SQLite／直播工作、獨立私人觀測 SQLite、QQ 官方 API | 512 MiB |
| server2 番劇圖片處理 | Docker `qgroup-anime-images-imgproxy-1` | `127.0.0.1:8794`；HMAC 簽名、本機原圖唯讀掛載 | 128 MiB |
| server4 番劇資料出口 | systemd `qgroup-anime-metadata.service` | 私人 `192.168.192.136:8793`；固定公開來源、服務金鑰、本機 SQLite 快取 | 128 MiB |
| server4 Spotify 轉送 | systemd `qgroup-spotify-relay.service` | 私人 `192.168.192.136:8797`；僅供 server5 讀取固定 Spotify playlist GET，獨立金鑰 | 128 MiB |
| server5 QQ 帳號連線 | Docker `qq-account-bot` | OneBot `127.0.0.1:3001`；私人登入資料、QQ 帳號連線 | 1 GiB |
| server5 群名提醒 | systemd `qgroup-group-name-reminder.service` | 私人刷新接收埠 `3002`；server2 公開活動 API、HMAC 刷新、OneBot；另有定期輪詢 | 128 MiB |
| server5 群成員觀測 | systemd `qgroup-group-membership-observer.service` | Docker bridge 私人 `3003`；普通帳號 OneBot 上報與本機唯讀名單；不控制網站權限 | 96 MiB |
| server5 歌單解析 | Docker `qgroup-playlist-parser-parser-1` | `127.0.0.1:8796`、私人 `192.168.192.31:8796`；服務金鑰、三平台直連與 server4 Spotify 轉送 | 512 MiB |

上述數字是設定上限，不是實際常駐用量。最近一次解析驗收量測見[穩定性發布紀錄](releases/2026-12-03-playlist-resilience.md)。私人接收端的允許來源與金鑰保存在各自私人配置；不對公網提供通用代理。

| 主機 | 非常駐配套單元 | 用途 |
| --- | --- | --- |
| server2 | `qgroup-native-health@web.timer`、`@bot.timer` | 每 30 秒核對來源及健康，探測失敗不額外重啟 bot |
| server2 | `qgroup-backup.timer`、`qgroup-backup.service` | 每日成套備份，包含獨立直播一致副本；timer 為 UTC 19:20 加 0–5 分鐘延遲，即台北次日 03:20–03:25，實際時間以 list-timers 為準 |
| server2 | `/etc/cron.d/qgroup-release-cleanup` | 每週日台北 04:00；固定來源工具 `/opt/qgroup-maintenance/releases/<SHA>`；完整結果 `/var/lib/qgroup-release-cleanup`；依賴 cron、root 程序／掛載查詢及原有健康 timers，本機 Codex 排程已停用 |
| server4 | 一次性 `qgroup-native-build`（`qgroupbuild`） | 固定 Node／npm 與下載 cache，按原生指南限額建置，完成後無 daemon |
| server4 | `qgroup-anime-metadata-access.service` | 只放行網站主機到番劇私人端口 |
| server4 | `qgroup-spotify-relay-access.service` | 只放行 server5 經 ZeroTier 到 Spotify 私人端口 |
| server5 | `qgroup-group-name-webhook-access.service` | 限制群名刷新接收埠的來源 |
| server5 | `qgroup-group-membership-observer-access.service` | 只放行指定 Docker bridge／QQ runtime 到私人 TCP 3003；1Panel 規則重載或 Docker 網路變更後須核對 |

## 程式、配置與資料在哪裡

| 主機／服務 | 運行與版本入口 | 私人配置／憑證入口 | 持久資料 |
| --- | --- | --- | --- |
| server2 web／官方 bot | `/opt/qgroup/release-manifest.json`；`/opt/qgroup-native/<web或bot>/current` 指向固定版本包，工具 `/opt/qgroup-native/tools` | `/etc/qgroup-native/web.env`、`bot.env`（root 0600），保留原私人配置 | `/var/lib/qgroup-unified/data` 掛到私人 namespace `/var/lib/qgroup`，含業務 `kanban.sqlite3`、直播 `live-monitor.sqlite3`（0600）、圖片與 bot 狀態；官方成員觀測在 `bot-logs/membership-observation/events.sqlite3` 與同目錄 `status.json`（私人 0700／0600），web 與 bot 使用相同 owner 讀取；網站配對備份在 `paired-backups`；健康紀錄 `/var/lib/qgroup-native-health` |
| server2 前端 | `/opt/qgroup-frontend/current` 指向 `releases/<commit>-<manifest摘要前16位>`；唯讀掛載父目錄到 web | 無瀏覽器服務金鑰 | 不可變靜態 releases、manifest 與 activation receipt |
| server2 刪除保全 | release manifest 的 authority／checkpoint 紀錄 | 獨立保全配置 | `/var/lib/qgroup-erasure`、`/var/lib/qgroup-checkpoint`；恢復業務資料不得回退最新刪除權威 |
| server2 imgproxy | `/opt/qgroup-releases/anime-imgproxy-20261129-463969d/anime-imgproxy-compose.yaml` | 同目錄 `imgproxy.env` | 唯讀原圖 `/var/lib/qgroup-unified/data/anime-posters` |
| server2 備份 | `/etc/systemd/system/qgroup-backup.service` 與 drop-in；`/opt/qgroup-native/backup-tools/95354d39b8f267a3152cc2af4e94e4213f198f5e-daa45cae8a24a47a/backup_unified.py`；原 scoped verifier 保留在 C1 工具目錄 | root 私人 0600 配置 `/etc/qgroup-native/backup.json`；依賴固定 web 包的 Node／production modules、獨立 authority／checkpoint 與 ledger | `/var/backups/qgroup-unified`；`.complete.json` 才是完整備份成功憑據 |
| server4 原生建置 | `/opt/qgroup-build-runtimes/node-v22.22.3-npm10.9.8`；來源 `/var/lib/qgroup-native-builder/repo` | 無正式資料或憑證；`qgroupbuild`（995:991）只執行一次性建置 | 私人 npm cache／輸出在 `/var/lib/qgroup-native-builder`，runtime root 所有且不可寫 |
| server4 番劇轉送 | `/opt/qgroup-anime-metadata/current` 指向 `releases/<SHA>/source` | `/etc/qgroup-anime-metadata.env` | `/var/lib/qgroup-anime-metadata/public-cache.sqlite3`，公開資料可重建快取 |
| server4 Spotify 轉送 | `/opt/qgroup-spotify-relay/release-manifest.json`；`current` 指向 `releases/<SHA>/source` | `/etc/qgroup-spotify-relay/runtime.env`、`relay-token`；systemd LoadCredential 讀取金鑰 | 沒有資料庫；保全 releases、unit 與配置 |
| server5 QQ runtime | `/data/data1/qq-account-bot/compose.yaml` | 同目錄 `napuketto.toml`，只掛給此容器 | `/data/data1/qq-account-bot/data` 掛到 `/app/.napuketto`；含私人 QQ 登入資料 |
| server5 群名提醒 | `/opt/qgroup-group-name-reminder/current` 指向 `releases/<SHA>` | `/etc/qgroup-group-name-reminder/config.json`；systemd LoadCredential | `/var/lib/qgroup-group-name-reminder`，含持有／人工暫停、檢查與 webhook 去重狀態 |
| server5 群成員觀測 | `/opt/qgroup-group-membership-observer/current` 指向 `releases/<SHA>`；access unit 只設定精確規則 | `/etc/qgroup-group-membership-observer/config.json`；systemd LoadCredential；同目錄 `access.env`；QQ runtime 的私人 OneBot 上報配置 | `/var/lib/qgroup-group-membership-observer`，包含私人 HMAC salt、SQLite 成員事件／名單差異與 `status.json` |
| server5 歌單解析 | `/opt/qgroup-playlist-parser/release-manifest.json`；`current` 指向 `releases/<SHA>`，Compose 在其 `source/deploy/playlist_parser/`，編排環境 `runtime.env` | `/etc/qgroup-playlist-parser/parser.env`，包含 parser 與 Spotify relay 的獨立金鑰 | 無業務資料庫；記憶體快取重啟清除，releases 保存固定映像與回退配置 |

早期日期的編排目錄仍沿用，但內容與映像引用已更新；目錄日期不是目前運行版號。系統 `current` 的指向規則也不同：server4 兩個轉送指向 `source`，server5 提醒、觀測及解析服務指向 release 本身。配置與憑證原文不得加入倉庫或貼到日誌；本站資料副本只放忽略版控的私人目錄。

## 目前已核對版本

這是上述核對時間的快照；main 更新不等於服務更新。完整映像／來源、相容組合及回退證據由各主機 manifest 與[發布紀錄](releases/)保存。

| 服務 | 實際來源／版本 | 不可變版本包／映像指標 |
| --- | --- | --- |
| server2 web API | `726abe087c6ad61c087d57be5f6c51c96d6fccf2`，schema 22，activity-plans-v1 已啟用，直播 schema 2 | `releases/web-726abe087c6ad61c087d57be5f6c51c96d6fccf2-80bcb79852c5d5e7` |
| server2 官方 bot | `44ba51f5f6524f3d6295005f188b12c157348e39`；原群綁定／指令／投遞保全，直播封面與直達按鈕 | `releases/bot-44ba51f5f6524f3d6295005f188b12c157348e39-7499c1c3a3ececb5` |
| server2 前端 | `4ef2867081e3f3b6122acc58fe2398586761bbc4`，API pin `726abe087c6ad61c087d57be5f6c51c96d6fccf2`，預設 Beta | `releases/4ef2867081e3f3b6122acc58fe2398586761bbc4-47c575553c91dd9a` |
| server2 imgproxy | 部署設定 `463969db3317ff5ba1c08b12b27e75bd3dfd0ef9`，上游 imgproxy 4.0.5 | `sha256:0ee51c8f1fe8eb81089f795228d92d0f330bb505084bb2a81d3315965f2cb836` |
| server4 番劇轉送 | `f9beea45fffa6b4e03aaddc213643f3fac84c857` | `current → releases/<上述SHA>/source` |
| server4 Spotify 轉送／access | `9e85b365b1753a18d9da76ba5c70c07faf639533` | `current → releases/<上述SHA>/source` |
| server5 群名提醒 | `9f5981e40e6eedcd99fab03b5405735bf4017478` | `current → releases/<上述SHA>` |
| server5 群成員觀測／access | `8c74d0ee56455807d929bb3dad8fe54e8b21febe` | `current → releases/<上述SHA>`；Python 標準庫及 systemd unit，逐檔 manifest |
| server5 QQ runtime | Napuketto CLI 0.15.1，上游 revision `c823c7d8c8190bc9b9361a8f53a302f94bfdb471` | `sha256:3266d0f29e00f069eb1428d2062ebffdd69201d7586c37b564759d519444ffb5` |
| server5 歌單解析 | `49b17e49867409a09eac98793c846b69aef2873f` | `sha256:0b99a464657bf789de3243bf6fb30416be9266f8d6eb8f6c1c4140c6420f261b` |

web、bot 與前端於 2027-01-02T08:26:31.222292+00:00 唯讀核對。其他列沿用各自發布紀錄。備份與回退見[微信 1.0.5 整改發布](releases/2027-01-02-wechat-registration.md)。調查資料保全仍依[調查啟用紀錄](releases/2026-12-28-beta-survey-activation.md)辦理。

## 先查什麼

官方成員事件與身份計數查詢見[觀測指南](official-membership-observation.md)，使用固定發布工具進入正在運行 bot 的 mount namespace，以服務 uid／gid 唯讀查詢。群事件本身使用此維運入口，沒有新增網站群事件頁；受限帳號的網站訪問則在管理後台同一個「受限訪問紀錄」查詢。

目前 web／bot 的固定版本包、發布工具與單邊更新見[原生發布](native-runtime.md)。可用回退組合及早期 Docker 退役情況見[舊版本清理](releases/2026-12-08-old-release-cleanup.md)；[首次切換紀錄](releases/2026-12-06-native-systemd.md)保留歷史狀態。

下列都是唯讀檢查，不會重新發送消息、改群名或切換版本。

```sh
ssh server2 'docker ps -a --filter name=qgroup --format "{{.Names}} {{.Status}}"'
ssh server2 'systemctl show qgroup-native@web.service qgroup-native@bot.service --property=ActiveState,MainPID,NRestarts'
ssh server2 'readlink -f /opt/qgroup-native/web/current /opt/qgroup-native/bot/current'
ssh server2 'systemctl list-timers "qgroup-native-health@*" --no-pager'
ssh server2 'curl -fsS http://127.0.0.1:8791/api/v2/version'
ssh server2 'curl -fsS http://127.0.0.1:8791/frontend-version.json'
ssh server2 'systemctl list-timers qgroup-backup.timer --no-pager'
ssh server4 'systemctl is-active qgroup-anime-metadata.service qgroup-anime-metadata-access.service qgroup-spotify-relay.service qgroup-spotify-relay-access.service'
ssh server4 'readlink -f /opt/qgroup-anime-metadata/current'
ssh server4 'readlink -f /opt/qgroup-spotify-relay/current'
ssh server4 'curl --noproxy "*" -fsS http://192.168.192.136:8797/health'
ssh server5 'docker ps --filter name=qq-account-bot --format "{{.Names}} {{.Status}}"'
ssh server5 'systemctl is-active qgroup-group-name-reminder.service qgroup-group-name-webhook-access.service'
ssh server5 'readlink -f /opt/qgroup-group-name-reminder/current'
ssh server5 'systemctl is-active qgroup-group-membership-observer.service qgroup-group-membership-observer-access.service'
ssh server5 'python3 /opt/qgroup-group-membership-observer/current/deploy/qq_group_membership_observer.py --state-directory /var/lib/qgroup-group-membership-observer --status'
ssh server5 'curl -fsS http://127.0.0.1:8796/health'
```

需要日誌時使用 `docker logs --since 10m <上表容器名稱>` 或 `journalctl -u <上表unit> --since "10 min ago" --no-pager`。不要列印完整 Docker inspect、Compose config 或私人 env／config 原文。parser 受保護 API 的匿名 401 是正常授權拒絕；health 成功只證明 API 可連，不能取代真實歌單解析驗證。網站排查碼、平台錯誤對照及不列印金鑰的診斷命令見[故障排查](playlist-parser-troubleshooting.md)。

| 問題 | 優先檢查 | 影響範圍 |
| --- | --- | --- |
| 網站或登入入口不可用 | server2 OpenResty 上游、web、`/api/v2/health` | 網站及公開活動 API；群名提醒保留原狀態等待重讀 |
| 已入群帳號仍被拒絕 | server2 官方 bot 的連線／status heartbeat、觀測庫與網站同 APPID 範圍；重連後需新群消息再刷新 | 網站與成分准入；完整名單接口未開放，不從 server5 名單猜測資格 |
| 直播列表空白或狀態未知 | 正式後台名單／啟用狀態、web 監控租約與 Bilibili HTTP／WSS、獨立直播庫；通知另核對後台開關與 bot 工作 | 名單初始空白，狀態過期不等於下播，不以重啟第二個監控者處理 |
| 官方 bot 沒有回覆／通知 | server2 官方 bot、其健康與 outbox 日誌 | 官方消息與通知；不以重啟 server5 QQ runtime 代替排查 |
| 番劇或曲目冷查失敗 | server4 番劇轉送、access、來源錯誤／快取紀錄 | 外部檢索；已存詞條與本機原圖仍保留 |
| 番劇縮圖失敗 | server2 imgproxy、本機原圖與簽名配置 | 海報縮圖請求；原圖與業務資料不應因此刪除 |
| 群名未跟活動變化 | server5 群名提醒、webhook access、server2 公開 API、OneBot、人工暫停狀態 | 群名刷新；官方 bot 是另一條投遞鏈路 |
| 群成員觀測沒有事件 | server5 觀測服務、普通帳號 OneBot 上報及 `status.json` | 先辨識上報連通與自然事件是否已發生；名單刷新錯誤不代表全群退出，也不變更網站資格 |
| 只有 Spotify 解析失敗 | server5 到 server4 私人網路、Spotify relay／access、平台回應 | Spotify 解析；其他三平台不依賴此轉送 |
| 四平台解析或網站預覽失敗 | server2 web 的 parser 配置、server2 到 server5 私人網路、parser 健康、服務授權、排隊與 deadline | 個人與活動歌單匯入；已保存歌曲保留，仍可搜尋／自訂 |
| 備份缺少成功憑據 | server2 backup timer／service、`.complete.json` 與配套檔案 | 成套恢復能力；不要只拿單份 SQLite 當完整備份 |

多群交接已完成。每日備份使用 `/opt/qgroup-native/backup-tools/95354d39b8f267a3152cc2af4e94e4213f198f5e-daa45cae8a24a47a/backup_unified.py` 與固定 C1 scoped verifier，私人配置為 `/etc/qgroup-native/backup.json`，依賴固定 web 包的 Node／production modules。遷移與 checkpoint 工具在 `/opt/qgroup-native/migration-tools/c87c3a2d164aa858cb8cdbc994d5ac643186851d`。原 timer、原業務成套格式與 14 份／14 天保留策略保持；直播快照及離線還原見[最新發布紀錄](releases/2026-12-23-beta-access-live.md)。

## 更新、停用與回退入口

| 對象 | 操作依據 | 必須保全／核對 |
| --- | --- | --- |
| server2 API／官方 bot | [發布政策](deployment-policy.md)、[server2 保全流程](../README.md#server2-部署与保全) | 先確定 web／bot／both，固定來源與版本包 manifest／Node 摘要，驗證 schema／outbox、前端綁定及實際未更新服務的組合；不並行啟動兩個投遞者 |
| server2 前端 | [前端獨立發布](frontend-release.md)、[本輪實際版本](releases/2027-01-02-beta-lists.md) | 核對靜態 manifest／逐檔摘要與 API pin，保留舊分頁 assets 及必要回退包；純前端修改不重啟 API／bot |
| server2 imgproxy | [海報指南](anime-music-posters.md)、[基礎發布紀錄](releases/2026-11-29-server2-anime-imgproxy.md) | 原圖目錄、私人簽名配置、固定上游映像；僅操作其獨立 Compose |
| server4 番劇轉送 | [番劇模組資料出口](anime-module.md#私人網路資料出口)、[快取轉送紀錄](releases/2026-11-29-anime-cached-proxy.md) | 原 unit／current、金鑰、access；公開快取不等同本站業務資料 |
| server4 Spotify／server5 parser | [解析服務指南](playlist-parser.md)、[實際發布與回退](releases/2026-12-03-playlist-resilience.md)、[故障排查](playlist-parser-troubleshooting.md) | 兩個 manifest、固定來源／映像、私人金鑰與網路規則；舊 parser 的 Spotify 直連仍有已知出網問題，不能稱為四平台完整回退 |
| server5 群名提醒 | [群名提醒指南](bot-group-name-reminder.md)、[即時刷新紀錄](releases/2026-12-01-group-name-webhook.md) | 持有／人工暫停與去重狀態、私人群配置；停用不自動恢復或覆蓋群名，不重播舊改名 |
| server5 群成員觀測 | [觀測指南](group-membership-observation.md)、[實際發布與待驗證項目](releases/2026-12-14-group-membership-observation.md) | 私人 SQLite／salt、原成功及失敗結果、QQ 配置原件；停用恢復上報配置及精確 access 規則，不回退網站資料 |
| server5 QQ runtime | 原 `/data/data1/qq-account-bot` 私人 Compose／部署紀錄 | QQ 登入資料、固定映像、本機端口；帳號連線切換須另行安排，不跟著 parser 或提醒程式更新 |

server2 的 `qgroup-unified-web-1`、`qgroup-unified-bot-1`、`qgroup-web`、`qgroup-music`、`qgroup-bot` 及舊映像已於 2026-12-08 退役移除；舊 Python systemd 服務仍停用。舊 `/var/lib/qgroup`、`/var/lib/qgroup-music` 資料保留；目前回退只使用已保存的原生組合，不可拿舊 Compose 或舊 systemd 指令啟動正式站。`127.0.0.1:5098/me/songs` 是本機隔離預覽，不是第四個正式服務入口。

## 本機互動預覽

2026-12-22 個人入口開發版使用 `http://localhost:5099/__preview`，來源樹為 `.rebuild-data/beta-access-login`（個人中心分支），目前由私人 `artifacts/private/beta-me-live-20261222/personal.ts` 啟動，相鄰 `personal-manifest.json` 記錄來源與驗證結果。實際程序、資料庫與擷取時間記於 `artifacts/private/beta-settings-20261220/preview-status.json`，先前狀態保留在 `beta-personal-20261220/`。新的預覽沿用原資料庫及使用者修改，已驗證前端位於私人驗證階段的 `web/`，由狀態檔指向，不再從工作樹的 `.rebuild-dist` 讀取。與原 `127.0.0.1:5098` 預覽並行，hostname 分開以隔離 cookie，使用獨立清理副本。只監聽 loopback，停用 bot、通知、外部投遞與背景排程。預覽結束先核對狀態及私人資料用途，再清理產物；詳見[個人入口開發紀錄](beta-personal-development.md)及[稱呼與外觀](beta-settings-development.md)。本次服務文件範圍 `none`，不改正式服務。

2026-12-07 活動核心流程的隔離預覽在開發者本機運行，入口為 `http://127.0.0.1:5217/activities`，管理入口為此工作樹的 `artifacts/private/activity-core-20261207/preview.ts`。使用同目錄 `runtime/` 的正式資料副本及僅本機生效的登入；私人資料與憑證留在忽略版控目錄。對外 TCP、群通知、排程與投遞均停用，不能作為正式 bot 的投遞者。

效果驗收另使用 `127.0.0.1:5234`、`simple-preview.ts` 及獨立 `simple-runtime/`；驗收結束後停止此臨時程序。停止時先以 `lsof -nP -iTCP:<端口> -sTCP:LISTEN` 核對 PID 與上述入口，再向該程序送出 SIGTERM。重跑驗收只重建 `simple-runtime/`，不要覆蓋供使用者操作的 `runtime/`。

本項文件同步範圍為 `none`；正式服務、依賴及核對版本沿用上方紀錄。

## 文件維護

新增、移動、停用服務，或變更端口、依賴、資料／憑證位置時，同步更新本文相應列與呼叫圖。發布後更新核對日期、實際運行版本及發布紀錄連結；歷史完整 SHA、摘要與驗證結果保留在 `docs/releases/`。主機唯讀清單與私人配置原文留在忽略版控目錄。main 提交、health 成功、政策文件存在，均不能代替實際部署或相容性驗證。
