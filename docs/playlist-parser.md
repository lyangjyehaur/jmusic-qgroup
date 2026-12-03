# server5 公開歌單解析

解析服務發布範圍 `web`（server5 獨立解析 API，server4 Spotify 私人轉送）；兩項服務均已部署，四平台即時公開歌單驗證通過，版本與量測見[發布紀錄](releases/2026-12-02-playlist-parser.md)。2026-12-03 網站已接入[個人與活動歌單匯入](playlist-import.md)，另按 `web`（frontend／api）發布，見[整合發布紀錄](releases/2026-12-03-playlist-import.md)；首次網站整合時未重啟 parser、Spotify relay 或 bot，schema 與 outbox 保留。

服務接收公開歌單 HTTPS 連結，回傳歌名、歌手、專輯／版本、來源 URL、封面與時長；提供網易雲、QQ 音樂、Spotify、Apple Music 四個 adapter。不接收帳號 cookies、密碼或使用者 token，不下載音訊，不使用資料庫。

目前 parser／網站來源為 `49b17e49867409a09eac98793c846b69aef2873f`，已加入有限重試、短效部分結果快取、Apple 網頁備援、安全診斷及兩個匯入入口的排查碼，見[穩定性發布紀錄](releases/2026-12-03-playlist-resilience.md)。server4 轉送仍使用原版本，沒有重啟。

## API

- `GET /health`：健康、完整來源 commit、處理／排隊數及快取用量。
- `GET /v1/platforms`：支援平台、歌曲上限與逾時。
- `GET /v1/diagnostics`：授權後取得本次啟動各平台結果、耗時、快取／備援與最近失敗，見[排查指南](playlist-parser-troubleshooting.md)。
- `POST /v1/parse`：JSON `{"url":"https://music.163.com/playlist?id=3778678","limit":500}`。

除了 health 外，所有請求都須帶 `Authorization: Bearer <服務金鑰>`。金鑰只存在私人 0600 環境檔，不送到使用者瀏覽器。正式只綁定 localhost 與核准的加密私人網路 IP，不公開監聽；整合時由 server2 後端呼叫。

回應包含 `platform`、`playlistId`、`name`、`url`、`artwork`、`total`、`returned`、`complete`、`limit`、`tracks`、`warnings`、`fetchedAt`、`cached`。`tracks` 每筆含 `id`、`name`、`artists`、`album`、`url`、`artwork`、`durationMs`、`available`，保留來源順序及重複項目。本人確認後才由網站寫入原有歌單；解析服務不持有本站身份或寫入端。

`complete=false` 表示數量上限、來源缺漏、未知總數或未取得完整資料，不可將它顯示為完整匯入。平台可讀取性與登入要求仍可能變動。HTTP 401 是服務授權失敗；404 是來源歌單不可見；422 是連結／參數錯誤；429 是本機排隊滿或逾時；502 是平台限制或格式變動；504 是解析超時。

## 資源與隔離

- 單一 API 程序、最多一個解析 subprocess，最多 8 個等待請求。解析 subprocess 最長 75 秒，等待最多 30 秒，請求 body 最多 4096 bytes／5 秒，平台單次回應最多 8 MiB。
- 預設 500 首、最多 2000 首。完整結果快取 15 分鐘，部分／Apple 網頁備援結果快取 60 秒；上限 128 筆／8 MiB，重啟清除；程序完成或逾時立即回收。
- 容器非 root、唯讀 rootfs、64 MiB tmpfs、512 MiB 記憶體／無額外 swap、1 CPU、64 PID；沒有本站資料、圖片、憑證或 QQ 掛載。
- 四個 adapter 都先使用 HTTP；SpotifyScraper 只安裝 core，不安裝 browser、登入、下載或 MCP extras。第三方授權與來源见 `deploy/playlist_parser/NOTICE`。
- 僅允許明確平台主機與歌單格式；短連結重新導向逐跳驗證，不接受任意 URL、私人 IP、附帶帳密或自訂端口。不記錄請求完整 URL、歌曲或金鑰。

## 建置與發布

server5 的 Spotify 出網使用 server4 獨立服務 `qgroup-spotify-relay.service`。只綁 server4 ZeroTier `192.168.192.136:8797`，只接受 server5 `192.168.192.31` 與本機的連線；`GET /health` 提供來源，`POST /v1/get` 要求獨立 Bearer 金鑰。POST 是內部轉送封裝，上游只有 HTTPS GET：固定 playlist embed 路徑及 `fetchPlaylist` persisted query，驗證 playlist ID、分頁與固定 hash，不接受 cookies、任意主機、寫入 API 或重新導向。Spotify 匿名短效 token 只傳給 pathfinder，上游 TLS 正常驗證。

server4 不使用資料庫或快取，最多 4 個處理連線／2 個上游請求，body 12 KiB／5 秒，上游 8 MiB／25 秒，128 MiB 記憶體、無 swap、50% CPU、16 tasks，DynamicUser 與唯讀系統。金鑰使用 `LoadCredential` 讀取 `/etc/qgroup-spotify-relay/relay-token`；runtime.env 僅含來源版本、綁定地址及允許來源 IP。`qgroup-spotify-relay-access.service` 只允許指定 ZeroTier interface 上的 server5 `/32` 到 server4 私人地址 TCP 8797，停用時刪除同一條帶註解的規則；runtime.env 須指定 `SPOTIFY_RELAY_INTERFACE=ztr4nsuinc`、`SPOTIFY_RELAY_PEER=192.168.192.31`。不修改既有 anime metadata relay。

server5 私人 parser.env 新增 `SPOTIFY_RELAY_URL=http://192.168.192.136:8797` 與獨立 `SPOTIFY_RELAY_TOKEN`，保留原有 `PLAYLIST_PARSER_TOKEN`。轉送金鑰供解析子程序讀取，parser 服務金鑰仍排除。沒有設定轉送時維持原本 SpotifyScraper 直連。轉送失敗回傳平台錯誤，最多一次短暫重試，仍受 parser 75 秒期限約束。

server4 的 `current` 指向核准 release 的 `source` 目錄，供 systemd 的 `WorkingDirectory=/opt/qgroup-spotify-relay/current/deploy` 使用；server5 的 `current` 則指向 release 目錄，Compose 放在其 `source/deploy/playlist_parser/`。更新 server4 時保全金鑰與原服務檔案，只啟動新的 access unit、切換核准來源並重啟 Spotify relay；不重啟 server5 parser。

先從最新 main 建立功能分支、驗證、雙遠端整合 main。乾淨工作目錄執行 `python3 deploy/check_release_source.py --commit <完整 SHA>`，只從核准 SHA archive 在乾淨暫存目錄建置一次 linux/amd64，指定 `--build-arg SOURCE_COMMIT=<完整 SHA>` 與 `deploy/playlist_parser/Dockerfile`。基底映像固定 digest，所有 runtime wheels 固定版本與 SHA-256。

在本機驗證實際映像、四平台公開歌單、授權、錯誤、快取、資源與正常停止後，傳到 server5 再核對 archive SHA-256、image ID、OCI 來源、架構與 UID。私人 release 目錄保存來源、逐檔摘要、映像與 Compose；首次產生獨立服務金鑰，後续保全原金鑰。

Compose 输入：`PLAYLIST_PARSER_IMAGE` 為實際不可變 image ID，`PLAYLIST_PARSER_ENV_FILE` 為私人 env 路徑，`PLAYLIST_PARSER_PRIVATE_IP` 為已核准私人地址。使用該 release 的 Compose，僅啟動 parser，核對 localhost／私人網路健康、匿名拒絕、公開歌單完整性與已有服務前後 image／StartedAt／restart count。

回退只使用已保存並驗證的 parser 映像／來源與私人 env，保留現有服務金鑰；不改動 server2 或 QQ runtime。初次部署若無歷史版本則停止新增 parser。快取可清除，沒有資料庫迁移或業務資料回退。

## 驗證

`python -m pytest tests/playlist_parser -q`（需 runtime lock 中的套件與 pytest）；測試使用最小隔離 fixture，不連接正式資料庫或 QQ。效果驗收另使用即時公开歌單：網易雲熱歌榜、QQ 公開歌單、Spotify Today’s Top Hits／Chill Hits、Apple Music Today’s Hits／2000s Hits Essentials；保存擷取時間與數量於私人證據。這些是音樂平台公開資料，不是本站個人歌單資料副本。
