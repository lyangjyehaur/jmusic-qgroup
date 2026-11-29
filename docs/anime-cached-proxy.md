# 私人番劇資料快取反代

發布範圍 `web` 的資料出口。只替換 server4 獨立 `qgroup-anime-metadata.service`，沿用已驗證的私人網路、認證金鑰與固定來源／路徑。網站、bot、schema、群設定與投遞流程不變；不需要在 1Panel、DNS 或公開憑證新增設定。

## 行為

- 固定代理 Bangumi／AnimeThemes／Jikan 的公開唯讀操作與 Bangumi 海報，不接受使用者 Cookie／Authorization、任意來源、重新導向或寫入 API。外部搜尋 POST 是公開唯讀操作，快取鍵包含 method、標準化 query 及完整 canonical JSON body；不同搜尋不共用結果。
- 成功 JSON／圖片以 SQLite 保存到 systemd StateDirectory `qgroup-anime-metadata/public-cache.sqlite3`。搜尋／GraphQL 快取五分鐘，GET 作品／關聯／曲目／原圖一天。到期仍可用的成功舊資料立即返回並背景刷新：POST 最多一天、GET 最多七天。來源 403／404／429／5xx 或錯誤不覆蓋成功快取。
- 快取限九十六 MiB 的 response bytes、五千筆，按最近存取淘汰並清除超過七天資料，SQLite FULL auto-vacuum 回收刪除頁；總磁碟占用仍含索引／頁面 overhead。只保存公開資料、不備份私人憑證。
- 同請求合併成同一刷新工作，最多十六個不同等待工作、兩個 worker。每個來源主機啟動請求至少間隔一秒，並非 Bangumi 官方承諾的額度；server4 的其他應用仍可能共用出口 IP。429 保留 HTTP 狀態與 Retry-After，整個來源進入冷卻。已快取資料可繼續讀取。
- 使用標準庫 HTTPS 連線池重用 TLS，不每次重建連線。最多一次針對快速斷線／DNS／TLS／5xx／逾時的重試，限在現有八秒整組等待預算內；不追隨 redirect、不立即重試 429／403／404。上游單次最多六秒，來源讀取受剩餘時間限制。無舊資料且排隊逾時回 503，來源逾時回 504，其他錯誤回 502；不承諾首次查詢一定成功。
- 十六個 HTTP 處理 slot，加兩個來源 worker；超額連線直接關閉。服務仍限制 128 MiB／無額外 swap、半個 CPU、32 tasks，唯讀 rootfs／DynamicUser，僅 StateDirectory 可寫。

## 診斷與隱私

回應包含 `X-QGroup-Request-ID`、`X-QGroup-Cache: HIT|MISS|STALE`，錯誤另有 `X-QGroup-Error`。錯誤分為 rate_limited、dns_error、tls_error、connection_error、upstream_timeout、source_http_error、invalid_response、queue_full／queue_timeout。

journald 記錄請求結果、cache、耗時，來源日誌記錄 provider、操作分類、每次 attempt、上游 status 與錯誤類型。可辨識某次請求是否命中快取及來源失敗類型；不記錄完整 URL／搜尋字詞／query／body／Cookie／金鑰／IP／使用者身份。來源工作以不可逆雜湊前綴識別，相同公開查詢會有同一 job；請求 ID 不冒充上游 ID。日誌由既有 journald 管理輪替，不另寫無上限檔案。

目前正式首版網站對搜尋／歌曲來源失敗仍以 HTTP 200 加 available=false 表達，新反代日誌能辨識實際來源失敗。這次不藉由重啟網站改動 API 契約，亦不包含尚未部署的 schema 18 音樂／海報功能。

## 驗證與切換

測試涵蓋固定路徑／認證、禁止帳號憑證、POST body 快取區隔／JSON key 正規化、快取重開持久化、舊資料立即返回、並行去重、排隊上限、節奏控制、429 冷卻、Retry-After 日期格式、單次快速失敗重試、快取淘汰、TLS 連線重用，以及 timeout／TLS／DNS／HTTP／無效或超大回應分類。所有外部回應在單元測試均模擬，不接正式寫入。

先核准完整 main SHA 並只封存該提交，在 server4 loopback 影子服務使用獨立 cache 和同一公開 Bangumi API 做輕量實測，核對冷查／HIT／重啟持久命中與安全限制，再保存原程式指標／unit 後切換原私人埠。正式 server2 只做唯讀 metadata 檢查，網站／bot 容器與映像不變。

回退恢復保存的舊程式指標與 unit，restart 該服務即可。快取資料目錄可保留但舊程式不讀取；不變更網站資料庫、erasure authority／checkpoint、credentials 或 outbox。切換結果與確定映像／來源以發布紀錄為準。

2026-11-29 已正式部署並由 server2 驗證，實際版本、耗時、日誌與回退見[發布紀錄](releases/2026-11-29-anime-cached-proxy.md)。
