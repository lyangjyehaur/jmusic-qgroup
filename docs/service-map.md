# 服務分布與維護入口

網站／官方 bot 最後核對：2026-12-14 07:02:19（Asia/Taipei），以實際 systemd exe／cwd、固定原生包與完整摘要、schema 20、健康／版本 API、成套備份及公開 HTTPS 核對。本輪完成面板拉黑的公開成分可見性與受限畫面修正；其他直接依賴沿用既有版本，私人清單與原失敗／恢復紀錄保存在忽略版控目錄。
多群候選目前僅本機驗證，尚未正式發布。原群 webhook 與 `/api/public/v1` 延續、正常網站／bot 入口的 schema20 接線、指定啟動測試及剩餘原待送交接／成套 production／回退門檻見[本輪 runtime 進度](multi-group-runtime-continuation-progress-20261213.md)；線上仍以以下實際核對版本為準，文件範圍 `none`。

最新原生來源唯讀核對：2026-12-13 04:27:45.889588（Asia/Taipei），web／bot 各 8,442 個完整 native manifest 檔案、bytes／SHA／mode／內部 links、來源 `4563395fff44e62e88a6292f73377dd904b68328`、固定 Node v22.22.3、current 及程序 exe／cwd 核對一致，期間 PID 不變；SQLite 仍為 schema19（81 帳號／39 活動／211 報名／4 投票）。前端與外部服務未重新遍驗，沒有部署或重啟。見[財務／結算恢復階段證據](multi-group-original-financial-progress-20261213.md)。本文件範圍 `none`.

前次原生來源唯讀核對：2026-12-12 18:19:29.175518（Asia/Taipei），web／bot各8,442個完整native manifest項目、bytes／摘要／mode與內部連結、release-source、來源 `4563395fff44e62e88a6292f73377dd904b68328`、current、固定Node v22.22.3及程序exe／cwd核對一致，MainPID在核對期間不變；SQLite仍為schema19（81帳號／39活動／208報名／4投票）。未遍驗前端或外部服務，也沒有發布或重啟。私人核對見[參與者恢復階段證據](multi-group-original-participants-progress-20261212.md)。本文件範圍 `none`。

前次2026-12-12 16:48:59.841706核對為81帳號／39活動／207報名／4投票，來源及schema相同，見[邀請恢復階段證據](multi-group-original-invitations-progress-20261212.md)；數量是各自查核時的快照。

前一原生來源唯讀核對為2026-12-12 15:09:42.603505（Asia/Taipei），來源、schema及數量相同，見[活動恢復階段證據](multi-group-original-activity-patch-20261212.md)；不把較早紀錄冒稱最新狀態。

網站／官方 bot 版本與程序最後核對：2026-12-10 08:22:36（Asia/Taipei），固定版本包、逐檔摘要、實際 exe／cwd 與既有健康紀錄一致；前端 current／version／API pin 同步唯讀核對。完整配置／備份核對沿用 2026-12-09 13:17:10，公開 HTTPS 沿用 2026-12-09 13:21:22；本輪未重新核對這些項目。2026-12-09 正式發布活動發起與報名流程簡化，並恢復備份仍引用的固定 Python 工具。其他直接依賴版本沿用既有快照；本文涵蓋群聚看板及其直接依賴，私人清單保存於忽略版控目錄。

本次文件同步範圍 `none`；記錄已完成的[面板拉黑發布](releases/2026-12-14-panel-blacklist.md)，實際發布範圍 `both`（web API／frontend／官方 bot）。原活動、成分資料、權限與 bot 指令／投遞保留，服務位置、端口、限額與健康 timer 維持；文件同步不再次部署。

2026-12-08 20:05 完成[舊版本清理](releases/2026-12-08-old-release-cleanup.md)，範圍 `none`；移除過早的 Docker／原生／前端版本與重複部署包，保留目前及上一套已驗證的原生回退組合。網站與 bot 未重啟，磁碟可用約 15.7 GiB，使用率 58%。

另於 2026-12-08 改為 [server2 舊版本每週清理 cron](releases/2026-12-08-server-release-cleanup.md)，範圍 `none`（維護工具），每週日台北時間 04:00 執行；只刪除超過 14 天、完整驗證且無引用的原生／前端版本包，保留核准回退組合。20:54:21 正式 dry-run 通過六份保留包且無候選，20:56:46 同一條排程命令首次人工執行完成、零刪除、程序及 runtime manifest 不變；本機 Codex 排程於 20:56:21 停用，不再依賴管理者電腦。

## 主機分工

| 主機 | 本專案常駐服務 | 資料責任 |
| --- | --- | --- |
| server2 | 統一網站 API、官方 QQ bot、番劇海報 imgproxy；HTTPS 入口由既有 1Panel／OpenResty 提供 | 本站唯一正式業務 SQLite、使用者圖片、番劇原圖、刪除權威與檢查點；前端靜態產物與成套備份 |
| server4 | 番劇公開 metadata 快取轉送、Spotify 歌單 GET 轉送 | 番劇公開資料快取；Spotify 沒有資料庫或持久快取 |
| server5 | QQ 帳號 runtime、群名提醒、公開歌單解析 API | QQ 登入資料與群名持有／人工暫停狀態；歌單解析僅有記憶體快取 |

下方功能清單共 8 個常駐服務，HTTPS 入口另沿用既有 OpenResty。另有 3 個防火牆設定單元，以及 server2 的備份／健康 timer 與一次性備份工作。server4 另有無常駐程序的私人建置環境，只供發布建置。防火牆單元的 `active (exited)` 表示規則已設定，沒有常駐處理程序；備份 service 平時 `inactive`、timer `active (waiting)` 是正常狀態。

## 呼叫關係

```mermaid
flowchart LR
  browser[使用者瀏覽器] --> ingress[server2 HTTPS 入口]
  ingress --> web[server2 網站 API 與前端]
  web --> db[(server2 業務 SQLite)]
  official[server2 官方 bot] --> db
  official --> qqofficial[QQ 官方機器人 API]
  web --> images[server2 imgproxy]
  web --> anime[server4 番劇 metadata 轉送]
  anime --> sources[Bangumi／Jikan／AnimeThemes 等公開來源]
  web -->|簽名刷新訊號| reminder[server5 群名提醒]
  reminder -->|公開活動唯讀 API| web
  reminder --> account[server5 QQ 帳號 runtime]
  account --> groups[QQ 群名]
  web -->|公開歌單解析| parser[server5 歌單解析]
  parser --> music[網易雲／QQ 音樂／Apple Music]
  parser --> spotify[server4 Spotify 轉送]
  spotify --> spotifyup[Spotify 公開歌單資料]
```

官方 bot 與 QQ 帳號 runtime 是不同的連線、身份與投遞方式。官方 bot 使用本站 outbox；群名提醒讀取公開活動並透過本機 OneBot 改群名。個人與活動歌單匯入已接入 server5 parser；server2 只轉送公開歌單網址，金鑰留在私人服務環境，不交給瀏覽器。

## 服務清單

| 主機／服務 | 管理名稱 | 入口與依賴 | 記憶體限制 |
| --- | --- | --- | --- |
| server2 網站 | systemd `qgroup-native@web.service` | `127.0.0.1:8791`；共用業務 SQLite、前端父目錄、imgproxy、番劇轉送、群名刷新接收端、server5 歌單解析 | 512 MiB |
| server2 官方 bot | systemd `qgroup-native@bot.service` | 無 HTTP 入口；共用 SQLite／outbox、QQ 官方 API | 512 MiB |
| server2 番劇圖片處理 | Docker `qgroup-anime-images-imgproxy-1` | `127.0.0.1:8794`；HMAC 簽名、本機原圖唯讀掛載 | 128 MiB |
| server4 番劇資料出口 | systemd `qgroup-anime-metadata.service` | 私人 `192.168.192.136:8793`；固定公開來源、服務金鑰、本機 SQLite 快取 | 128 MiB |
| server4 Spotify 轉送 | systemd `qgroup-spotify-relay.service` | 私人 `192.168.192.136:8797`；僅供 server5 讀取固定 Spotify playlist GET，獨立金鑰 | 128 MiB |
| server5 QQ 帳號連線 | Docker `qq-account-bot` | OneBot `127.0.0.1:3001`；私人登入資料、QQ 帳號連線 | 1 GiB |
| server5 群名提醒 | systemd `qgroup-group-name-reminder.service` | 私人刷新接收埠 `3002`；server2 公開活動 API、HMAC 刷新、OneBot；另有定期輪詢 | 128 MiB |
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

## 程式、配置與資料在哪裡

| 主機／服務 | 運行與版本入口 | 私人配置／憑證入口 | 持久資料 |
| --- | --- | --- | --- |
| server2 web／官方 bot | `/opt/qgroup/release-manifest.json`；`/opt/qgroup-native/<web或bot>/current` 指向固定版本包，工具 `/opt/qgroup-native/tools` | `/etc/qgroup-native/web.env`、`bot.env`（root 0600），保留原私人配置 | `/var/lib/qgroup-unified/data` 掛到私人 namespace `/var/lib/qgroup`，含 SQLite、圖片與 bot 狀態；健康紀錄 `/var/lib/qgroup-native-health` |
| server2 前端 | `/opt/qgroup-frontend/current` 指向 `releases/<commit>-<manifest摘要前16位>`；唯讀掛載父目錄到 web | 無瀏覽器服務金鑰 | 不可變靜態 releases、manifest 與 activation receipt |
| server2 刪除保全 | release manifest 的 authority／checkpoint 紀錄 | 獨立保全配置 | `/var/lib/qgroup-erasure`、`/var/lib/qgroup-checkpoint`；恢復業務資料不得回退最新刪除權威 |
| server2 imgproxy | `/opt/qgroup-releases/anime-imgproxy-20261129-463969d/anime-imgproxy-compose.yaml` | 同目錄 `imgproxy.env` | 唯讀原圖 `/var/lib/qgroup-unified/data/anime-posters` |
| server2 備份 | `/etc/systemd/system/qgroup-backup.service` 與 `unified.conf`；`/opt/qgroup-releases/unified-20261125-54107b8/backup-unified.py`；圖片工具 `anime-media-20261129-790bca2/backup.py`，來源 `790bca235a1fe05b6e5431f47ae677814855a45b` | root 權限及私人保全設定；依賴 `unified-20261125-54107b8/source/tools` 的固定 `54107b8a3c07444b1a3bd31188824bcfadaad4a8` Python 工具與原 preparation receipt，清理時須保留 | `/var/backups/qgroup-unified`；`.complete.json` 才是完整備份成功憑據 |
| server4 原生建置 | `/opt/qgroup-build-runtimes/node-v22.22.3-npm10.9.8`；來源 `/var/lib/qgroup-native-builder/repo` | 無正式資料或憑證；`qgroupbuild`（995:991）只執行一次性建置 | 私人 npm cache／輸出在 `/var/lib/qgroup-native-builder`，runtime root 所有且不可寫 |
| server4 番劇轉送 | `/opt/qgroup-anime-metadata/current` 指向 `releases/<SHA>/source` | `/etc/qgroup-anime-metadata.env` | `/var/lib/qgroup-anime-metadata/public-cache.sqlite3`，公開資料可重建快取 |
| server4 Spotify 轉送 | `/opt/qgroup-spotify-relay/release-manifest.json`；`current` 指向 `releases/<SHA>/source` | `/etc/qgroup-spotify-relay/runtime.env`、`relay-token`；systemd LoadCredential 讀取金鑰 | 沒有資料庫；保全 releases、unit 與配置 |
| server5 QQ runtime | `/data/data1/qq-account-bot/compose.yaml` | 同目錄 `napuketto.toml`，只掛給此容器 | `/data/data1/qq-account-bot/data` 掛到 `/app/.napuketto`；含私人 QQ 登入資料 |
| server5 群名提醒 | `/opt/qgroup-group-name-reminder/current` 指向 `releases/<SHA>` | `/etc/qgroup-group-name-reminder/config.json`；systemd LoadCredential | `/var/lib/qgroup-group-name-reminder`，含持有／人工暫停、檢查與 webhook 去重狀態 |
| server5 歌單解析 | `/opt/qgroup-playlist-parser/release-manifest.json`；`current` 指向 `releases/<SHA>`，Compose 在其 `source/deploy/playlist_parser/`，編排環境 `runtime.env` | `/etc/qgroup-playlist-parser/parser.env`，包含 parser 與 Spotify relay 的獨立金鑰 | 無業務資料庫；記憶體快取重啟清除，releases 保存固定映像與回退配置 |

早期日期的編排目錄仍沿用，但內容與映像引用已更新；目錄日期不是目前運行版號。系統 `current` 的指向規則也不同：server4 兩個轉送指向 `source`，server5 兩個服務指向 release 本身。配置與憑證原文不得加入倉庫或貼到日誌；本站資料副本只放忽略版控的私人目錄。

## 目前已核對版本

這是上述核對時間的快照；main 更新不等於服務更新。完整映像／來源、相容組合及回退證據由各主機 manifest 與[發布紀錄](releases/)保存。

| 服務 | 實際來源／版本 | 不可變版本包／映像指標 |
| --- | --- | --- |
| server2 web API | `658f448db47a5e22fcca4b48e16dda5d754e37b2`；schema 20；全 API 帳號拉黑及公開成分可見性限制 | `releases/web-658f448db47a5e22fcca4b48e16dda5d754e37b2-768429c0516083bd` |
| server2 官方 bot | `658f448db47a5e22fcca4b48e16dda5d754e37b2`；schema 20 相容；排行排除已拉黑人員，保留既有指令與投遞 | `releases/bot-658f448db47a5e22fcca4b48e16dda5d754e37b2-4192fd5e6331be18` |
| server2 前端 | source／API pin `658f448db47a5e22fcca4b48e16dda5d754e37b2`；拉黑後卸載面板功能及受限畫面調整 | `releases/658f448db47a5e22fcca4b48e16dda5d754e37b2-251354855e02029e` |
| server2 imgproxy | 部署設定 `463969db3317ff5ba1c08b12b27e75bd3dfd0ef9`，上游 imgproxy 4.0.5 | `sha256:0ee51c8f1fe8eb81089f795228d92d0f330bb505084bb2a81d3315965f2cb836` |
| server4 番劇轉送 | `f9beea45fffa6b4e03aaddc213643f3fac84c857` | `current → releases/<上述SHA>/source` |
| server4 Spotify 轉送／access | `9e85b365b1753a18d9da76ba5c70c07faf639533` | `current → releases/<上述SHA>/source` |
| server5 群名提醒 | `9f5981e40e6eedcd99fab03b5405735bf4017478` | `current → releases/<上述SHA>` |
| server5 QQ runtime | Napuketto CLI 0.15.1，上游 revision `c823c7d8c8190bc9b9361a8f53a302f94bfdb471` | `sha256:3266d0f29e00f069eb1428d2062ebffdd69201d7586c37b564759d519444ffb5` |
| server5 歌單解析 | `49b17e49867409a09eac98793c846b69aef2873f` | `sha256:0b99a464657bf789de3243bf6fb30416be9266f8d6eb8f6c1c4140c6420f261b` |

本次 web／官方 bot 均 active／healthy，PID 369607／369922，restart 0；實際 exe／cwd、固定包完整 manifest／逐檔摘要、設定／終態 outbox 保全、前端 API pin、公開 HTTPS 和新版成套備份 marker 核對通過。部署工具來源 `b6e390e5838a7a843e34a0c63e19711cbfc3798f`，schema 20 維持。備份引用的 20 份固定 Python 工具沿用首次發布的恢復保全；本次最終備份成功，完整結果及回退限制見本輪發布紀錄。其他依賴版本沿用原核對快照。

## 先查什麼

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
| 只有 Spotify 解析失敗 | server5 到 server4 私人網路、Spotify relay／access、平台回應 | Spotify 解析；其他三平台不依賴此轉送 |
| 四平台解析或網站預覽失敗 | server2 web 的 parser 配置、server2 到 server5 私人網路、parser 健康、服務授權、排隊與 deadline | 個人與活動歌單匯入；已保存歌曲保留，仍可搜尋／自訂 |
| 備份缺少成功憑據 | server2 backup timer／service、`.complete.json` 與配套檔案 | 成套恢復能力；不要只拿單份 SQLite 當完整備份 |

## 更新、停用與回退入口

| 對象 | 操作依據 | 必須保全／核對 |
| --- | --- | --- |
| server2 API／官方 bot | [發布政策](deployment-policy.md)、[server2 保全流程](../README.md#server2-部署与保全) | 先確定 web／bot／both，固定來源與版本包 manifest／Node 摘要，驗證 schema／outbox、前端綁定及實際未更新服務的組合；不並行啟動兩個投遞者 |
| server2 前端 | [前端獨立發布](frontend-release.md) | immutable 靜態包、manifest、activation receipt 與相容 API；純前端切換不重啟 API／bot |
| server2 imgproxy | [海報指南](anime-music-posters.md)、[基礎發布紀錄](releases/2026-11-29-server2-anime-imgproxy.md) | 原圖目錄、私人簽名配置、固定上游映像；僅操作其獨立 Compose |
| server4 番劇轉送 | [番劇模組資料出口](anime-module.md#私人網路資料出口)、[快取轉送紀錄](releases/2026-11-29-anime-cached-proxy.md) | 原 unit／current、金鑰、access；公開快取不等同本站業務資料 |
| server4 Spotify／server5 parser | [解析服務指南](playlist-parser.md)、[實際發布與回退](releases/2026-12-03-playlist-resilience.md)、[故障排查](playlist-parser-troubleshooting.md) | 兩個 manifest、固定來源／映像、私人金鑰與網路規則；舊 parser 的 Spotify 直連仍有已知出網問題，不能稱為四平台完整回退 |
| server5 群名提醒 | [群名提醒指南](bot-group-name-reminder.md)、[即時刷新紀錄](releases/2026-12-01-group-name-webhook.md) | 持有／人工暫停與去重狀態、私人群配置；停用不自動恢復或覆蓋群名，不重播舊改名 |
| server5 QQ runtime | 原 `/data/data1/qq-account-bot` 私人 Compose／部署紀錄 | QQ 登入資料、固定映像、本機端口；帳號連線切換須另行安排，不跟著 parser 或提醒程式更新 |

server2 的 `qgroup-unified-web-1`、`qgroup-unified-bot-1`、`qgroup-web`、`qgroup-music`、`qgroup-bot` 及舊映像已於 2026-12-08 退役移除；舊 Python systemd 服務仍停用。舊 `/var/lib/qgroup`、`/var/lib/qgroup-music` 資料保留；目前回退只使用已保存的原生組合，不可拿舊 Compose 或舊 systemd 指令啟動正式站。`127.0.0.1:5098/me/songs` 是本機隔離預覽，不是第四個正式服務入口。

2026-12-09 15:43:00–15:43:09（Asia/Taipei）追加唯讀核對：server2 web／bot 仍為上方 `4563395fff44e62e88a6292f73377dd904b68328` 固定版本包。兩邊各 8,442 檔 inventory／摘要／mode、實際程序 exe digest／cwd、active/running 及既有健康 timer 紀錄一致，Node v22.22.3。發布工具來源仍獨立記為 `b6e390e5838a7a843e34a0c63e19711cbfc3798f`。此輪沒有觸發健康服務、重啟、發布或 QQ 投遞，其他依賴核對時間沿用上方紀錄。隔離開發與核對證據見[隔離進展](multi-group-isolation-progress.md#p4p5-接入進展舊操作原稿與自動成團)。

2026-12-09 22:44–22:45（Asia/Taipei）再次唯讀核對：web／bot 仍為上述固定來源，兩邊各 8,442 檔 inventory／摘要／mode、實際 exe／cwd、Node 與既有健康紀錄一致。前端 current／version／API pin 仍為 `4563395fff44e62e88a6292f73377dd904b68328`；本輪未另遍驗其全部靜態檔。沒有新增、移動、重啟或部署服務。22:45:13 取得新的清理一致性副本，僅供本機單群對照，詳見[本輪驗證](multi-group-single-group-parity-20261209.md)。其餘外部依賴核對時間沿用原紀錄，不能當成本輪重新核對。

2026-12-10 08:22:36（Asia/Taipei）唯讀核對，web／bot 仍為上述 `4563395` 固定來源，各 8,442 檔 inventory／摘要／mode、Node v22.22.3、實際 exe／cwd 及既有健康紀錄一致。前端 current／version／API pin 一致，未另遍驗全部前端靜態檔。08:22:37 取得新的清理一致性副本，完成本機記憶體單群 API 對照，沒有新增監聽服務或改動正式版本；詳見[最新原群驗證](multi-group-single-group-parity-20261210.md)。其他依賴核對時間沿用原紀錄，文件範圍 `none`。

## 本機互動預覽

2026-12-07 活動核心流程的隔離預覽在開發者本機運行，入口為 `http://127.0.0.1:5217/activities`，管理入口為此工作樹的 `artifacts/private/activity-core-20261207/preview.ts`。使用同目錄 `runtime/` 的正式資料副本及僅本機生效的登入；私人資料與憑證留在忽略版控目錄。對外 TCP、群通知、排程與投遞均停用，不能作為正式 bot 的投遞者。

效果驗收另使用 `127.0.0.1:5234`、`simple-preview.ts` 及獨立 `simple-runtime/`；驗收結束後停止此臨時程序。停止時先以 `lsof -nP -iTCP:<端口> -sTCP:LISTEN` 核對 PID 與上述入口，再向該程序送出 SIGTERM。重跑驗收只重建 `simple-runtime/`，不要覆蓋供使用者操作的 `runtime/`。

本項文件同步範圍為 `none`；正式服務、依賴及核對版本沿用上方紀錄。

2026-12-09 多群組裝驗收使用本機 `127.0.0.1:5098`；私人入口 `artifacts/private/group-legacy-20261209-7h9nfrb9/serve-composition-copy-v7.ts`，資料、媒體與驗收報告在同目錄 `candidate-browser-v7/`。使用 14:38:48（Asia/Taipei）的正式唯讀清理副本、僅本機登入與共用 HTTP／群服務演練組裝；外部 fetch、群通知、投遞及背景業務排程停用，HTTP 限流保持。42 頁、切群、單群進入、自行降權及實際舊活動原稿的唯讀恢復驗收通過。完成後已核對 PID、端口與 v7 入口，SIGINT 正常停止（退出 0）；私人副本及報告保留、忽略版控。完整正式入口仍拒絕 schema 20，預覽不作為發布模式。此文件變更範圍為 `none`，沒有正式服務或版本變更。

2026-12-09 舊活動查看邀請的副本頁面驗收入口為本機 `127.0.0.1:5099`，私人腳本 `artifacts/private/group-legacy-20261209-7h9nfrb9/serve-access-copy-v1.ts`、候選與報告目錄 `candidate-access-browser-v1/`。沿用 14:38:48 清理來源，在隔離 schema 19 副本由原 API 產生本機接受回執，再遷移群 schema 20；這不是正式待確認操作。僅本機新登入，保留 HTTP 限流，停用外部 fetch、bot 投遞、通知與背景排程；完整正式入口的群 schema 守衛保持。建置後頁面的導入、唯讀核對、canonical 連結及確認封存已通過，業務表不變、無外部請求或接受邀請重播。已核對端口及入口後 SIGINT 正常停止（退出 0），私人證據保留。本段文件範圍 `none`，不更動正式服務。

2026-12-09 未分群原稿恢復的隔離驗收使用本機 `127.0.0.1:5100`，私人入口 `artifacts/private/group-legacy-20261209-7h9nfrb9/serve-inventory-copy-v1.ts`、副本與報告 `candidate-inventory-browser-v1/`。沿用 14:38:48 清理副本及隔離原 API 產生的接受回執；只在新副本輪換活動 token，驗證無須原邀請頁的收件匣入口。前端為 `50a715871675f8c242f9afab4b30a0ca8161161e` 的獨立工作目錄建置，API 使用保存的 `6de25c5524a03b6aa3830829d01591cdab501939` 演練組裝；本機登入、外部 fetch／通知／投遞與背景業務排程停用，HTTP 限流保持。建置後頁面驗收通過，沒有 token 頁請求或業務表變更；已核對 PID 及端口後 SIGINT 正常停止（退出 0）。不代表正式服務新增或正式版本變更；文件範圍 `none`。

同日原稿清單 v2 沿用 `127.0.0.1:5100`，入口 `serve-inventory-copy-v2.ts`、候選 `candidate-inventory-browser-v2/`（同一私人目錄）；前端與演練 API 均固定 `68155a66b9534cfeaf5469644f39e922a0be33e5`。最新保存清理來源、入口保全／唯讀核對／歷史封存及來源 outage 驗收通過，服務已核對 PID 後正常停止。v1 原證據保留，兩者不是正式入口。

同日分群成分找回副本使用 `127.0.0.1:5101`，私人入口 `serve-music-recovery-copy-v1.ts` 至 `serve-music-recovery-copy-v7.ts`，各自建立新的 `candidate-music-recovery-v*/`，不覆寫舊候選。v4 前端與演練 API 固定 `c9c8c7bd06f737f2978c3f47dc361e83684eb5df`，沿用 14:38:48 清理來源；僅在副本設定 synthetic PIN／QQ provider，停用外部 fetch、bot 通知／投遞與背景排程，HTTP 限流保持。v4 的遺失關聯回應、reload／唯讀恢復及原 bytes 歷史保存通過，B 群與無關業務不變；v1–v3 及 v5 失敗紀錄保留，不計成功。各程序停止前核對端口、PID 與完整入口，SIGTERM 正常停止（退出 0）。v6／v7 前端與演練 API 均固定 `3eb23fd762126a4ccc616307fb06095c89b181f4`，分別補驗正常成功後立即編輯及遺失回應後精確原稿封存，均通過；兩輪服務均正常停止，唯讀核對 5101 已無 listener。另有新的私人離線 `candidate-legacy-claim-gap-v1/`，只重現 synthetic 舊 pending claim 缺少群 authority 而 unavailable，不啟動任何服務，不能作正式授權承接證明。範圍 `none`；正式服務、憑證、群配置與運行版本不變，詳見[找回驗收](multi-group-isolation-progress.md#原稿恢復完整回歸與分群成分找回)。

## 文件維護

2026-12-11 **22:34:05.982657（Asia/Taipei）** 唯讀核對 server2 web／bot：各實際 native manifest 的 `commit`、發布 manifest、active狀態、程序 exe／cwd 及固定 Node v22.22.3摘要皆對應 `4563395fff44e62e88a6292f73377dd904b68328`。此輪未重驗兩包全部檔案、前端全部靜態檔或其他外部依賴。22:36:35.376350取得新一致性清理副本，僅在本機記憶體注入請求；沒有新listener／端口、正式服務／配置變動、重啟或部署。文件範圍 `none`，詳見[原時間投票建立階段](multi-group-original-time-poll-create-20261211.md)。

新增、移動、停用服務，或變更端口、依賴、資料／憑證位置時，同步更新本文相應列與呼叫圖。發布後更新核對日期、實際運行版本及發布紀錄連結；歷史完整 SHA、摘要與驗證結果保留在 `docs/releases/`。主機唯讀清單與私人配置原文留在忽略版控目錄。main 提交、health 成功、政策文件存在，均不能代替實際部署或相容性驗證。

## 尚未發布的多群服務變更

2026-12-07 本機實作，變更範圍 `both`；不改上方運行快照，也未新增／移動／重啟正式服務。詳見[多群群名服務契約](bot-group-name-reminder.md#多群版本本機實作尚未發布)與[隔離進展](multi-group-isolation-progress.md)。完整 schema 20 runtime 和正式發布限制保持。

| 主機／管理名稱 | 規劃中的依賴或資料變更 | 維護影響 |
| --- | --- | --- |
| server2 `qgroup-native@web.service` | 群服務 `/api/public/v2/groups/{groupId}`；`partner_read`／`group_name` grant；私人 `REBUILD_GROUP_NAME_SCOPED_CONFIG` 指定配置檔及每群 stateFile | grant 與 HMAC 分群核准，配置檔 0600、state 目錄 0700；範例 `/etc/qgroup-native/group-name-scoped.json`、`/var/lib/qgroup-unified/group-name-notifications/` 尚未建立於正式機。原 v1 共用 webhook 配置不能與新配置混用 |
| server5 `qgroup-group-name-reminder.service` | 每 source_group_id 綁定唯一 numeric QQ group_id、窄快照 URL 與本群憑證；同 StateDirectory 新增 scoped-state／scoped-status／scoped-webhook-state JSON | 原 v1 持有、可能改名與 dedupe 檔案保留，不自動採用；換綁、來源／帳號改動與回退須先保全對帳。範例配置為未發布 v2，不能直接套用正式群 |
| server5 `qgroup-group-name-webhook-access.service` | 私人 3002 入口保持，body／HMAC secret 依來源群驗證 | 原 IP allowlist 與 loopback OneBot 依賴保持；需驗證 v2 發送者／接收端的實際版本組合，不因文件更新重載防火牆 |

2026-12-10 後續原群拒絕回應驗證使用獨立工作樹 `codex/multi-group-parity-denials` 的固定 `f568db671f40811cd50b3bb615843501d82fedda`。API 僅以記憶體副本注入請求，沒有新增監聽服務、端口、正式資料／憑證位置或變更正式運行版本。活動原始讀取 1,260 個及門檻開／關 240 個觀測一致；此階段完整回歸有逾時，後续原期限單檔重驗已通過；整輪失敗與未完成驗收仍阻擋發布。本機驗證與建置產物保存於私人目錄，範圍 `none`；正式版本及核對時間仍以上述唯讀紀錄為準。

同日後續原群驗證固定 `0d567a66608a3dd6d193417651279de2dbfe0ace`：一般讀取 100／100、活動讀取 1,260／1,260、公開 query 240／240、投票延續與 72 張群表投影 95／95 一致。僅記憶體副本注入請求，未新增 listener／端口／正式資料位置。較早完整回歸兩個 timeout 的原期限單檔重驗通過，最新版全套及其他發布阻擋仍待驗。正式來源與核對時間仍沿用 08:22:36 紀錄；文件範圍 `none`，詳見[最新原群驗證](multi-group-single-group-parity-20261210.md)。

同日主工作樹整合固定 `a758c3b77a478d37ec9bea08349ab2067b9c0181`，标准設定 205 項及相同實際副本直接對照通過；僅本機記憶體驗證，沒有新 listener 或正式服務變更。API／bot 驗證產物依全部建置入口與引用核對，排除本機歷史分塊，不視為正式原生發布包。正式版本仍以上述 08:22:36 唯讀紀錄為準；文件範圍 `none`。

2026-12-13 財務／結算恢復候選 `949943b24a2a30003db5b79e67ace8003d9a7420`，最新 04:23:30 清理副本的指定範圍完成 25,622／0 偏差，三個獨立檔案 34 項及相關 171 項通過，原 245 個入口 metadata 無缺失／偏差。沒有新增 listener、端口、服務或正式資料／憑證位置；只以上述唯讀核對更新正式快照，未改版本。應用 `both`、文件／清理 `none`，未推送或部署，完整發布門檻保持。詳見[財務／結算恢復進度](multi-group-original-financial-progress-20261213.md)。
