# 2026-12-02 公開歌單解析服務

發布範圍：`web`，僅 server5 獨立解析 API 與 server4 Spotify 私人轉送。server2 網站、bot、資料庫、outbox、群設定與 QQ runtime 未修改。網站匯入介面尚未接入。本次補寫發布紀錄的提交範圍為 `none`，不因文件更新重新部署。

server5 新版於 2026-12-02 19:29:47（Asia/Taipei）啟動；server4 含私人網路放行規則的版本於 19:46:01 啟動。最終七份公開歌單於 19:50:03–19:50:24 擷取；server5／server4 的健康、資源及既有服務核對分別於 19:54:12／19:55:09 完成。

## 實際版本

| 服務 | 來源 commit | 實際運行映像／來源 |
| --- | --- | --- |
| server5 parser 更新前 | `f3941b3ce2ae854129c699a3dd161155619c0f11` | `sha256:0eb91472b2ef3644b9cd7ea340393a2d31c7efeca93276cf573692cc453f5c82` |
| server5 parser 更新後 | `cc21877c2e26526221ad1d60ba9b619d0ebcc8a2` | `sha256:cfe36ef53a95814e16a81b46f320e3b530aa61407c301cba0d7ff6c629e44b56` |
| server4 Spotify relay／access | `9e85b365b1753a18d9da76ba5c70c07faf639533` | 核准來源中的 Python 與 systemd 服務，無 Docker 映像 |
| server2 web，未更新 | `05c57a6505f30e4727ac37efe47aaa4c2ae2c077` | `sha256:0dc8572b05f779aa44bcada26c626bc66bd3c72fe6dda5fae7d7014137bea80b` |
| server2 bot，未更新 | `05c57a6505f30e4727ac37efe47aaa4c2ae2c077` | `sha256:0dc8572b05f779aa44bcada26c626bc66bd3c72fe6dda5fae7d7014137bea80b` |

兩次功能提交與 main 均先同步 git.dan.tw、GitHub，核對遠端完整 SHA；乾淨工作目錄執行 `deploy/check_release_source.py --commit <完整 SHA>` 通過。server5 只封存核准提交，在新暫存目錄建置一次 linux/amd64；本機與 server5 image ID、Config、RootFS layers、OCI revision、UID 皆一致。server4 只封存其核准提交的四個運行檔案，逐檔驗證摘要。

| 產物 | SHA-256 |
| --- | --- |
| server5 完整來源 tar | `339425f2e948e383b3284349a62e15d13999a58aab617d6e1d4e7fb9703fabe3` |
| server5 映像 tar | `1269e8fd8b20816b24a61a400206a0316806550de89b7ba3e580386966e3b6e4` |
| server5 image Config 摘要 | `34835db3627b4d2a3e60bf8621bb815087f8146d5186970660da896a06246638` |
| server4 來源 tar | `e2230a8b9f68d78b7dbbf1c1338ca26067042a855d6ebff3443212056b1b03de` |
| server4 relay service | `cfaa9e934a6ec54d3c2aec0c8cc26a069a71675b4574437d7ccc82088a4623e5` |
| server4 access service | `7faef402f10ec4318ca180ac11ab368fb746616c68631a5c0ce6fb07393ca558` |

server5 manifest 位於 `/opt/qgroup-playlist-parser/release-manifest.json`，release 位於 `/opt/qgroup-playlist-parser/releases/cc21877c2e26526221ad1d60ba9b619d0ebcc8a2`。只綁 `127.0.0.1:8796`、ZeroTier `192.168.192.31:8796`，原 parser 服務金鑰保留。

server4 manifest 位於 `/opt/qgroup-spotify-relay/release-manifest.json`，release 位於 `/opt/qgroup-spotify-relay/releases/9e85b365b1753a18d9da76ba5c70c07faf639533`。`current` 指向 release 的 `source`。只綁 `192.168.192.136:8797`；新防火牆規則只放行 `ztr4nsuinc` 的 server5 `192.168.192.31/32` 到此私人地址／端口，核對 INPUT 僅新增此一條規則。轉送金鑰獨立，更新時保留；憑證、私人環境檔與資料不入版控。

## 驗證與限制

- 50 項隔離 pytest 通過，涵蓋連結／header／固定 query 限制、來源與服務授權、GET 限制、併發、逾時回收、回應上限、快取及分頁。有一項上游 TestClient／httpx 相容性棄用警告。
- 實際 amd64 映像在本機以資源限制容器驗證七份即時公開歌單，Spotify 經 SSH 測試通道使用 server4 relay；全部完整取得。正常停止時收到 shutdown complete，容器 ExitCode 為 143，沒有記為 0。
- 最終 server5 API 重新擷取以下公開資料，七份皆 `cached=false`、`complete=true`，歌曲名稱與順序資料可讀；另驗證快取命中與上限 5 首時明確回傳 `complete=false`。

| 平台 | 公開歌單 | 實際取得／來源總數 |
| --- | --- | --- |
| 網易雲 | 熱歌榜 `3778678` | 200／200 |
| QQ 音樂 | `7843129912` | 8／8 |
| QQ 音樂 | `7826021440` | 100／100 |
| Spotify | Today’s Top Hits | 50／50 |
| Spotify | Chill Hits | 130／130，包含第二頁 |
| Apple Music | Today’s Hits | 50／50 |
| Apple Music | 2000s Hits Essentials | 100／100 |

server5 parser 與 server4 relay 的匿名受保護請求皆為 401；拒絕私人主機、額外 cookie 欄位等輸入。server5 到 server4、server2 到 server5 的私人連線通過；server2 對 parser 匿名平台列表為 401。最終 parser healthy、restart count 0；relay active、NRestarts 0，access unit active。

| 量測 | 當時用量 | 此次觀察峰值 | 設定上限 |
| --- | --- | --- | --- |
| server5 parser cgroup | 40,710,144 bytes（38.8 MiB） | 79,949,824 bytes（76.2 MiB） | 512 MiB、1 CPU、64 PID、無額外 swap |
| server4 relay cgroup | 12,898,304 bytes（12.3 MiB） | 14,094,336 bytes（13.4 MiB） | 128 MiB、50% CPU、16 tasks、無 swap |
| 本機實際映像測試 | docker stats 約 87 MiB | 210,202,624 bytes（200.5 MiB） | 512 MiB、1 CPU、64 PID、無額外 swap |

兩個正式 cgroup 的 memory.events 均無 OOM／OOM kill。量測僅代表此次公開樣本；最大 2000 首與平台後續改版仍受既有 deadline／回應上限約束，不宣稱所有私人、登入受限或地區受限歌單皆可讀。

沒有資料庫或本站資料掛載，沒有 schema 遷移、outbox 改動或外部群通知。本次相容性依據為獨立服務邊界及既有版本保全：parser 不匯入 `qgroup_core`，只處理公開 metadata；server4 不接收本站身份或 QQ 工作。沒有使用正式資料庫作測試，也未將本次公開樣本測試稱為本站使用者歌單效果驗收或 B01–B15 重新驗收。

server2 全部既有容器的 image／StartedAt／restart count／health 與部署前相同。server4 全部既有 Docker runtime 與原 running systemd 服務的開始時間相同。server5 所有既有映像未變，除已存在的 Hindsight 自行重啟外，其他既有容器 runtime 未變。Hindsight 部署前已累積 109628 次重啟，19:54 觀察為 109653；未對它修改或操作，不將它記為 parser 部署造成或已修復。

初次 server4 安裝因 `current` 連到 release 而非 `source`，CHDIR 失敗後停止新增服務；修正連結再啟動成功。初次 server5 轉送測試因 server4 既有防火牆阻擋而失敗，補上核准來源中的獨立 access unit 後，最終七份驗證成功。保留兩次失敗證據，不以健康檢查取代平台功能驗收。

## 回退

server5 release 保存 `previous-manifest.json`、0600 `previous-parser.env` 及原映像；更新失敗的安裝流程會還原原環境檔並僅重建 parser。人工回退須先保全當前 manifest，核對舊完整 SHA／image ID，還原原 env，再使用舊 manifest 的 Compose／runtime.env 啟動 parser，核對健康與既有服務。沒有資料庫回退需求。

舊 parser 映像的 Spotify 直連仍會遇到已確認的 server5 出網問題；它是可恢復 API 與其他平台的歷史版本，不能稱為已驗證四平台完整回退。server4 也保存前一版 manifest、runtime.env 與 service；回退須同時核對 access unit 的指定 interface／peer 設定與服務啟動依賴，不能刪除放行規則後仍宣稱 Spotify 可用。目前保全本次完整通過的兩服務版本組合，不追隨 main 或可變映像標籤。

私人的原始 logs、live proof、manifest、逐檔摘要與量測保存在忽略版控的 `artifacts/private/server5-playlist-parser-20261202/`，不公開分享憑證或完整請求內容。
