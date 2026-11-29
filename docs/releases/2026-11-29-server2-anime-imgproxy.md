# server2 本機 imgproxy

發布範圍：`web` 的圖片處理基礎服務。2026-11-29 已在 server2 部署獨立 imgproxy，正式網站／bot、前端與 schema 尚未切換；API／bot 仍為 `04e3ddabc0a2f1e66b22fd76c3ebc452b3bf8b7e`、映像 `sha256:ced22526567891c0070fe861860ed4add66e003040fb922e80e494d5d0999bf3`、schema 17。兩個容器 ID 在部署前後一致。

來源設定 `463969db3317ff5ba1c08b12b27e75bd3dfd0ef9` 已整合並核對 origin／GitHub main，乾淨工作目錄通過 `deploy/check_release_source.py --commit`，只封存該 SHA 的 Compose／設定範例。實際 Compose SHA-256 `677c30f43b13f7b86073d1da45e36b03d811d5f2a85be7e38994a713e228b6e0`。

imgproxy 4.0.5，固定上游 digest 與實際 image ID 均為 `sha256:0ee51c8f1fe8eb81089f795228d92d0f330bb505084bb2a81d3315965f2cb836`，amd64。服務 `qgroup-anime-images-imgproxy-1` 使用 `/opt/qgroup-releases/anime-imgproxy-20261129-463969d/anime-imgproxy-compose.yaml`，獨立私有環境檔同目錄，權限 0600；不重用 server4 或其他站點的密鑰。

只監聽 `127.0.0.1:8794`、僅允許 HMAC 簽名的 `local:///` 原圖，唯讀掛載 `/var/lib/qgroup-unified/data/anime-posters` 到 `/posters`。UID 994／GID 992、唯讀 rootfs、cap_drop ALL／禁止提權、128 MiB／無額外 swap、0.5 CPU／64 PID、一次一張圖片，日誌限制 5 MB × 2。無公網圖片代理入口、無 R2 寫入、無私人收款圖或資料庫掛載。

部署在同一部署鎖內核對映像、原網站／bot 容器、資源和埠。health 為 healthy，實際簽名本機測試圖成功轉 WebP，錯誤簽名返回 403，確認只監聽 loopback。測試圖隨即移除，海報目錄尚未匯入正式作品。

應用端的[本機原圖保存與廣泛音樂關聯](../anime-music-posters.md)尚未正式部署。下次應用發布必須注入同一私有簽名設定、遷移 schema 18、更新正式備份 wrapper 使用新版 `deploy/backup.py`，並驗證與實際 bot 的版本組合，不能只因 imgproxy healthy 就宣稱海報流程已正式切換。

回退此基礎服務只需使用同一 Compose／私有 env `down`，原圖目錄保留，正式 web／bot 不受影響。啟用應用後的回退須另外依 schema、資料與原圖引用相容性審核，不能刪除海報或以舊庫覆蓋新寫入。
