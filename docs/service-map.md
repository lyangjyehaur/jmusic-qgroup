# 服務分布與維護入口

多群候選只在本機，尚未正式發布。新群22與單群21的指定遷移、原訪問查詢及20檔217項通過，完整原群切換驗收仍阻擋，見[目前資料格式進度](multi-group-current-schema-progress-20261214.md)。以下實際版本沿用最新正式發布的唯讀核對；main與本機候選不代表正式版本。本段文件範圍 `none`。

網站／官方 bot 最後核對：2026-12-16 01:04:21（Asia/Taipei），實際原生來源均為 `867e40008afbc4817bcfc62d06fa68cc080d096e`，完整原生檔案／manifest、固定 Node 及 systemd exe／cwd 已核對。此輪沒有重新核對 frontend、外部服務或真實入退群事件；本機候選及 main 不代表正式版本。

[群組自動准入候選](group-admission.md)已實作並通過隔離驗證，發布範圍 `both`（API、frontend、bot），尚未正式切換。沿用相同服務及資料位置，新增觀測 `status.json`、API 唯讀資格核對及網站配對備份 v3；沒有新端口。實际啟用後需另記錄版本、時間與備份引用。

本次文件同步範圍 `none`。server2 沿用既有官方 bot 服務，新增私人觀測 SQLite 與維運查詢，沒有新增端口或常駐服務；server5 QQ runtime、觀測及群名提醒保持。已確認的實際退群未被 server5 鏈路捕捉，該鏈路驗收失敗，不能作資格依據。

2026-12-08 20:05 完成[舊版本清理](releases/2026-12-08-old-release-cleanup.md)，範圍 `none`；移除過早的 Docker／原生／前端版本與重複部署包，保留目前及上一套已驗證的原生回退組合。網站與 bot 未重啟，磁碟可用約 15.7 GiB，使用率 58%。

另於 2026-12-08 改為 [server2 舊版本每週清理 cron](releases/2026-12-08-server-release-cleanup.md)，範圍 `none`（維護工具），每週日台北時間 04:00 執行；只刪除超過 14 天、完整驗證且無引用的原生／前端版本包，保留核准回退組合。20:54:21 正式 dry-run 通過六份保留包且無候選，20:56:46 同一條排程命令首次人工執行完成、零刪除、程序及 runtime manifest 不變；本機 Codex 排程於 20:56:21 停用，不再依賴管理者電腦。

## 主機分工

| 主機 | 本專案常駐服務 | 資料責任 |
| --- | --- | --- |
| server2 | 統一網站 API、官方 QQ bot、番劇海報 imgproxy；HTTPS 入口由既有 1Panel／OpenResty 提供 | 本站唯一正式業務 SQLite、使用者圖片、番劇原圖、刪除權威與檢查點；前端靜態產物與成套備份 |
| server4 | 番劇公開 metadata 快取轉送、Spotify 歌單 GET 轉送 | 番劇公開資料快取；Spotify 沒有資料庫或持久快取 |
| server5 | QQ 帳號 runtime、群名提醒、群成員被動觀測、公開歌單解析 API | QQ 登入資料、群名持有／人工暫停狀態及私人觀測紀錄；歌單解析僅有記憶體快取 |

下方功能清單共 9 個常駐服務，HTTPS 入口另沿用既有 OpenResty。另有 4 個防火牆設定單元，以及 server2 的備份／健康 timer 與一次性備份工作。server4 另有無常駐程序的私人建置環境，只供發布建置。防火牆單元的 `active (exited)` 表示規則已設定，沒有常駐處理程序；備份 service 平時 `inactive`、timer `active (waiting)` 是正常狀態。

## 呼叫關係

```mermaid
flowchart LR
  browser[使用者瀏覽器] --> ingress[server2 HTTPS 入口]
  ingress --> web[server2 網站 API 與前端]
  web --> db[(server2 業務 SQLite)]
  official[server2 官方 bot] --> db
  official --> qqofficial[QQ 官方機器人 API]
  official --> officialevents[(私人官方成員觀測 SQLite)]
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

已發布的[官方成員觀測](official-membership-observation.md)沿用 server2 `qgroup-native@bot.service`；私人事件／待關聯身份存於 bot 日誌目錄下的 `membership-observation/events.sqlite3`，啟動時有兩次官方唯讀權限查詢。角色接口回傳普通成員，名單接口尚未開放（`11253`）。事件永久保留，私人初始副本已保全，每日成套備份尚未納入此資料庫。

## 服務清單

| 主機／服務 | 管理名稱 | 入口與依賴 | 記憶體限制 |
| --- | --- | --- | --- |
| server2 網站 | systemd `qgroup-native@web.service` | `127.0.0.1:8791`；共用業務 SQLite、前端父目錄、imgproxy、番劇轉送、群名刷新接收端、server5 歌單解析 | 512 MiB |
| server2 官方 bot | systemd `qgroup-native@bot.service` | 無 HTTP 入口；共用 SQLite／outbox、獨立私人觀測 SQLite、QQ 官方 API | 512 MiB |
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
| server2 | `qgroup-backup.timer`、`qgroup-backup.service` | 每日成套備份；timer 為 UTC 19:20 加 0–5 分鐘延遲，即台北次日 03:20–03:25，實際時間以 list-timers 為準 |
| server2 | `/etc/cron.d/qgroup-release-cleanup` | 每週日台北 04:00；固定來源工具 `/opt/qgroup-maintenance/releases/<SHA>`；完整結果 `/var/lib/qgroup-release-cleanup`；依賴 cron、root 程序／掛載查詢及原有健康 timers，本機 Codex 排程已停用 |
| server4 | 一次性 `qgroup-native-build`（`qgroupbuild`） | 固定 Node／npm 與下載 cache，按原生指南限額建置，完成後無 daemon |
| server4 | `qgroup-anime-metadata-access.service` | 只放行網站主機到番劇私人端口 |
| server4 | `qgroup-spotify-relay-access.service` | 只放行 server5 經 ZeroTier 到 Spotify 私人端口 |
| server5 | `qgroup-group-name-webhook-access.service` | 限制群名刷新接收埠的來源 |
| server5 | `qgroup-group-membership-observer-access.service` | 只放行指定 Docker bridge／QQ runtime 到私人 TCP 3003；1Panel 規則重載或 Docker 網路變更後須核對 |

## 程式、配置與資料在哪裡

| 主機／服務 | 運行與版本入口 | 私人配置／憑證入口 | 持久資料 |
| --- | --- | --- | --- |
| server2 web／官方 bot | `/opt/qgroup/release-manifest.json`；`/opt/qgroup-native/<web或bot>/current` 指向固定版本包，工具 `/opt/qgroup-native/tools` | `/etc/qgroup-native/web.env`、`bot.env`（root 0600），保留原私人配置 | `/var/lib/qgroup-unified/data` 掛到私人 namespace `/var/lib/qgroup`，含 SQLite、圖片與 bot 狀態；官方成員觀測在 `bot-logs/membership-observation/events.sqlite3`（私人 0700／0600）；健康紀錄 `/var/lib/qgroup-native-health` |
| server2 前端 | `/opt/qgroup-frontend/current` 指向 `releases/<commit>-<manifest摘要前16位>`；唯讀掛載父目錄到 web | 無瀏覽器服務金鑰 | 不可變靜態 releases、manifest 與 activation receipt |
| server2 刪除保全 | release manifest 的 authority／checkpoint 紀錄 | 獨立保全配置 | `/var/lib/qgroup-erasure`、`/var/lib/qgroup-checkpoint`；恢復業務資料不得回退最新刪除權威 |
| server2 imgproxy | `/opt/qgroup-releases/anime-imgproxy-20261129-463969d/anime-imgproxy-compose.yaml` | 同目錄 `imgproxy.env` | 唯讀原圖 `/var/lib/qgroup-unified/data/anime-posters` |
| server2 備份 | `/etc/systemd/system/qgroup-backup.service` 與 `unified.conf`；`/opt/qgroup-releases/unified-20261125-54107b8/backup-unified.py`；圖片工具 `anime-media-20261129-790bca2/backup.py`，來源 `790bca235a1fe05b6e5431f47ae677814855a45b` | root 權限及私人保全設定；依賴 `unified-20261125-54107b8/source/tools` 的固定 `54107b8a3c07444b1a3bd31188824bcfadaad4a8` Python 工具與原 preparation receipt，清理時須保留 | `/var/backups/qgroup-unified`；`.complete.json` 才是完整備份成功憑據 |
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
| server2 web API | `f88bd09f7cb2c5af45a55f287e91380816a6ac7d`；schema 21；永久訪問紀錄與全帳號管理員查詢 | `releases/web-f88bd09f7cb2c5af45a55f287e91380816a6ac7d-73d3fdc949706c74` |
| server2 官方 bot | `394406a9225caffd8de4c74f470b401f3576fa4c`；schema 21 相容；私人官方成員觀測，保留既有指令與投遞 | `releases/bot-394406a9225caffd8de4c74f470b401f3576fa4c-5146371b7ddfe5d6` |
| server2 前端 | source／API pin `f88bd09f7cb2c5af45a55f287e91380816a6ac7d`；管理後台統一查詢拉黑訪問歷史 | `releases/f88bd09f7cb2c5af45a55f287e91380816a6ac7d-a4ded70cdb9955e5` |
| server2 imgproxy | 部署設定 `463969db3317ff5ba1c08b12b27e75bd3dfd0ef9`，上游 imgproxy 4.0.5 | `sha256:0ee51c8f1fe8eb81089f795228d92d0f330bb505084bb2a81d3315965f2cb836` |
| server4 番劇轉送 | `f9beea45fffa6b4e03aaddc213643f3fac84c857` | `current → releases/<上述SHA>/source` |
| server4 Spotify 轉送／access | `9e85b365b1753a18d9da76ba5c70c07faf639533` | `current → releases/<上述SHA>/source` |
| server5 群名提醒 | `9f5981e40e6eedcd99fab03b5405735bf4017478` | `current → releases/<上述SHA>` |
| server5 群成員觀測／access | `8c74d0ee56455807d929bb3dad8fe54e8b21febe` | `current → releases/<上述SHA>`；Python 標準庫及 systemd unit，逐檔 manifest |
| server5 QQ runtime | Napuketto CLI 0.15.1，上游 revision `c823c7d8c8190bc9b9361a8f53a302f94bfdb471` | `sha256:3266d0f29e00f069eb1428d2062ebffdd69201d7586c37b564759d519444ffb5` |
| server5 歌單解析 | `49b17e49867409a09eac98793c846b69aef2873f` | `sha256:0b99a464657bf789de3243bf6fb30416be9266f8d6eb8f6c1c4140c6420f261b` |

本次 web／官方 bot 均 active／healthy，PID 746156／1320139，restart 0；實際 exe／cwd、固定 Node／manifest 與 web API 來源核對。單次發布工具來源 `394406a9225caffd8de4c74f470b401f3576fa4c`；全域原健康工具指標維持，schema 21 未遷移。啟動時 bot 角色為普通成員，完整名單接口未開放；2026-12-15 21:04:47 已保存 47 條正式群消息、11 位身份全部匹配，真實入退群仍未驗收。server5 runtime／觀測／提醒 PID 3602895／3066202／4024456 及原版本保持。成套備份、獨立初始觀測副本、原環境與回退包見本輪發布紀錄。其他依賴沿用原核對快照。

## 先查什麼

官方成員事件與身份計數查詢見[觀測指南](official-membership-observation.md)，使用固定發布工具進入正在運行 bot 的 mount namespace，以服務 uid／gid 唯讀查詢。這是維運入口，尚未新增網站事件管理頁。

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
| 官方 bot 沒有回覆／通知 | server2 官方 bot、其健康與 outbox 日誌 | 官方消息與通知；不以重啟 server5 QQ runtime 代替排查 |
| 番劇或曲目冷查失敗 | server4 番劇轉送、access、來源錯誤／快取紀錄 | 外部檢索；已存詞條與本機原圖仍保留 |
| 番劇縮圖失敗 | server2 imgproxy、本機原圖與簽名配置 | 海報縮圖請求；原圖與業務資料不應因此刪除 |
| 群名未跟活動變化 | server5 群名提醒、webhook access、server2 公開 API、OneBot、人工暫停狀態 | 群名刷新；官方 bot 是另一條投遞鏈路 |
| 群成員觀測沒有事件 | server5 觀測服務、普通帳號 OneBot 上報及 `status.json` | 先辨識上報連通與自然事件是否已發生；名單刷新錯誤不代表全群退出，也不變更網站資格 |
| 只有 Spotify 解析失敗 | server5 到 server4 私人網路、Spotify relay／access、平台回應 | Spotify 解析；其他三平台不依賴此轉送 |
| 四平台解析或網站預覽失敗 | server2 web 的 parser 配置、server2 到 server5 私人網路、parser 健康、服務授權、排隊與 deadline | 個人與活動歌單匯入；已保存歌曲保留，仍可搜尋／自訂 |
| 備份缺少成功憑據 | server2 backup timer／service、`.complete.json` 與配套檔案 | 成套恢復能力；不要只拿單份 SQLite 當完整備份 |

## 更新、停用與回退入口

| 對象 | 操作依據 | 必須保全／核對 |
| --- | --- | --- |
| server2 API／官方 bot | [發布政策](deployment-policy.md)、[server2 保全流程](../README.md#server2-部署与保全) | 先確定 web／bot／both，固定來源與版本包 manifest／Node 摘要，驗證 schema／outbox、前端綁定及實際未更新服務的組合；不並行啟動兩個投遞者 |
| server2 前端 | source／API pin `f88bd09f7cb2c5af45a55f287e91380816a6ac7d`；管理後台統一查詢拉黑訪問歷史 | `releases/f88bd09f7cb2c5af45a55f287e91380816a6ac7d-a4ded70cdb9955e5` |
| server2 imgproxy | [海報指南](anime-music-posters.md)、[基礎發布紀錄](releases/2026-11-29-server2-anime-imgproxy.md) | 原圖目錄、私人簽名配置、固定上游映像；僅操作其獨立 Compose |
| server4 番劇轉送 | [番劇模組資料出口](anime-module.md#私人網路資料出口)、[快取轉送紀錄](releases/2026-11-29-anime-cached-proxy.md) | 原 unit／current、金鑰、access；公開快取不等同本站業務資料 |
| server4 Spotify／server5 parser | [解析服務指南](playlist-parser.md)、[實際發布與回退](releases/2026-12-03-playlist-resilience.md)、[故障排查](playlist-parser-troubleshooting.md) | 兩個 manifest、固定來源／映像、私人金鑰與網路規則；舊 parser 的 Spotify 直連仍有已知出網問題，不能稱為四平台完整回退 |
| server5 群名提醒 | [群名提醒指南](bot-group-name-reminder.md)、[即時刷新紀錄](releases/2026-12-01-group-name-webhook.md) | 持有／人工暫停與去重狀態、私人群配置；停用不自動恢復或覆蓋群名，不重播舊改名 |
| server5 群成員觀測 | [觀測指南](group-membership-observation.md)、[實際發布與待驗證項目](releases/2026-12-14-group-membership-observation.md) | 私人 SQLite／salt、原成功及失敗結果、QQ 配置原件；停用恢復上報配置及精確 access 規則，不回退網站資料 |
| server5 QQ runtime | 原 `/data/data1/qq-account-bot` 私人 Compose／部署紀錄 | QQ 登入資料、固定映像、本機端口；帳號連線切換須另行安排，不跟著 parser 或提醒程式更新 |

server2 的 `qgroup-unified-web-1`、`qgroup-unified-bot-1`、`qgroup-web`、`qgroup-music`、`qgroup-bot` 及舊映像已於 2026-12-08 退役移除；舊 Python systemd 服務仍停用。舊 `/var/lib/qgroup`、`/var/lib/qgroup-music` 資料保留；目前回退只使用已保存的原生組合，不可拿舊 Compose 或舊 systemd 指令啟動正式站。`127.0.0.1:5098/me/songs` 是本機隔離預覽，不是第四個正式服務入口。

## 本機互動預覽

2026-12-07 活動核心流程的隔離預覽在開發者本機運行，入口為 `http://127.0.0.1:5217/activities`，管理入口為此工作樹的 `artifacts/private/activity-core-20261207/preview.ts`。使用同目錄 `runtime/` 的正式資料副本及僅本機生效的登入；私人資料與憑證留在忽略版控目錄。對外 TCP、群通知、排程與投遞均停用，不能作為正式 bot 的投遞者。

效果驗收另使用 `127.0.0.1:5234`、`simple-preview.ts` 及獨立 `simple-runtime/`；驗收結束後停止此臨時程序。停止時先以 `lsof -nP -iTCP:<端口> -sTCP:LISTEN` 核對 PID 與上述入口，再向該程序送出 SIGTERM。重跑驗收只重建 `simple-runtime/`，不要覆蓋供使用者操作的 `runtime/`。

本項文件同步範圍為 `none`；正式服務、依賴及核對版本沿用上方紀錄。

## 文件維護

新增、移動、停用服務，或變更端口、依賴、資料／憑證位置時，同步更新本文相應列與呼叫圖。發布後更新核對日期、實際運行版本及發布紀錄連結；歷史完整 SHA、摘要與驗證結果保留在 `docs/releases/`。主機唯讀清單與私人配置原文留在忽略版控目錄。main 提交、health 成功、政策文件存在，均不能代替實際部署或相容性驗證。
