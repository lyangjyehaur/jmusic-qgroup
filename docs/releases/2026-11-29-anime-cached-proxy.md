# server4 番劇資料快取反代

本文件提交範圍 `none`。實際發布範圍 `web` 的獨立資料出口，於 `2026-11-29T15:03:28.246088+00:00`（Asia/Taipei 2026-11-29 23:03）完成切換。網站與 bot 容器、前端、共用 schema、資料庫、群設定和投遞工作未變；沒有向 QQ 發送測試消息。

## 版本與來源

快取反代來源 `f9beea45fffa6b4e03aaddc213643f3fac84c857` 已整合 origin 與 GitHub main，兩邊 SHA 核對一致；乾淨工作目錄通過 `python3 deploy/check_release_source.py --commit f9beea45fffa6b4e03aaddc213643f3fac84c857`。正式僅解包該提交的三個 deploy 檔案，沒有上傳未提交程式。程式 SHA-256 `a88666e795af24e3b55d6299cc5837ee61b15c42beb6cb43b21c29e48d2b9dbc`，unit SHA-256 `64cba5cdb273ed0bbd4dfbd7164a17bfa7ec2344a7f9ac0302f22de5e49d0c86`。

前後網站與 bot 均維持來源 `04e3ddabc0a2f1e66b22fd76c3ebc452b3bf8b7e`、映像 `sha256:ced22526567891c0070fe861860ed4add66e003040fb922e80e494d5d0999bf3`、schema 17。網站容器 `d937135b92ffaa3703a5a0dc99f14acaff6ecc7e5fa4a2a6fa767c3724167bfc`，bot `3c454941fa7977cf538c4721470704b7b94c7e455eee3a982ba2bae0c000dcf2`，切換前後 ID／映像／來源及 healthy 狀態完全相同。前端仍為同一 04e3dda 靜態包；本次不包含尚未正式發布的 schema 18 音樂／本機原圖功能。

server4 服務仍為 `qgroup-anime-metadata.service`，沿用私人位址／埠、原有金鑰與 `qgroup-anime-metadata-access.service`。新 current 指向 `/opt/qgroup-anime-metadata/releases/f9beea45fffa6b4e03aaddc213643f3fac84c857/source`。成功快取存於 `/var/lib/qgroup-anime-metadata/public-cache.sqlite3`；DynamicUser／0700 StateDirectory，128 MiB／無額外 swap、半個 CPU、32 tasks。

## 功能與驗證

[反代行為與限制](../anime-cached-proxy.md)包含持久快取、過期成功資料立即讀取並背景刷新、相同查詢合併、每來源一秒請求節奏、最多十六個等待工作／兩個 worker、TLS 連線重用、一次有限快速重試及 429／Retry-After 冷卻。日誌分辨 DNS／TLS／連線／上游逾時／HTTP／無效資料／排隊錯誤，不記錄搜尋文字、完整網址、Cookie、金鑰或 IP。

十六項隔離 Python 測試通過，涵蓋來源邊界、認證、POST 快取隔離、SQLite 重開、舊資料回退、並行合併／上限、節奏、限速冷卻、日期格式、快速重試、快取淘汰、TLS 重用與錯誤分類。

先在 server4 loopback 8795 使用影子 unit／獨立快取驗證實際作品、關聯、曲目與搜尋。最初 helper 在 systemd 回報 active 後過早連線、以及 restart 後過早連線，收到 connection refused；helper 改成等候 socket 就緒，程式未更改，完整影子流程通過。四個請求再次讀取均 HIT、重啟後持久 HIT、四個並行快取讀取通過。影子 unit 已停止並移除，快取保留作私人驗證證據。

正式切換先保存舊 unit／current 指標，重新核對影子證據、固定來源與私人介面設定。只 restart 此資料出口服務；作品首次實際 MISS 約 107 毫秒，server4 HIT／重啟 HIT 均約 3 毫秒。server2 經私人網路驗證作品、關聯、曲目、搜尋全部返回 200，第二次均 HIT，耗時 26／47／26／49 毫秒。首次關聯 116 毫秒、曲目 878 毫秒、搜尋 1894 毫秒。

新日誌確實記錄搜尋首次 source attempt `connection_error`，第二次 attempt 200；沒有觀察到此次驗證 429。這只能證明本次遇到的連線失敗已成功恢復，不能回溯斷定先前缺乏來源日誌的每個失敗原因。服務 active、NRestarts=0，實際記憶體約 16 MiB；公開網站／bot 仍 healthy。

## 回退

保存的舊指標為 `releases/26c41e35efb444b9af31d04663c627a7bdf9500c/source`，舊 unit 與切換證據位於本版 release 目錄。遇到服務錯誤時，恢復原 unit／指標、daemon-reload 並 restart 該服務，再由 server2 驗證公開 metadata。新 StateDirectory 快取可以保留，舊程式不讀取；不用修改網站資料庫或任何 erasure authority／checkpoint。網站和 bot 不需要為此重啟。

來源偶發故障仍可能使全新冷查失敗；快取不能替代 Bangumi，出口 IP 仍受到上游政策限制。現在可依實際錯誤日誌診斷，不宣稱所有首次請求永不失敗。
