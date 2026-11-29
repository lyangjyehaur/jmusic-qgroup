# Bot 記憶體優化發布

本文件與 README 狀態更新範圍為 `none`，記錄已完成的 `bot` 單邊發布。台北時間 2026-11-30 01:47:56 啟動新版，01:48:37 完成新心跳、通知輪詢與發布後備份驗證。web 與獨立前端維持原容器／版本，schema 18 沒有遷移。

## 實作與來源

縮寫服務改為首次需要時動態載入，敏感詞索引改用緊湊的 `Uint32Array`。保留三個 worker、全部 64,578 條禁用詞與 12 條例外詞，以及既有指令、回覆、續讀、群政策、限流、gateway 和投遞語意；詳見[實作與量測](../bot-memory-optimization.md)。API、schema、outbox、共用設定與網站入口契約沒有改動。

功能分支整合 main 後，git.dan.tw 與 GitHub main 均核對為 `d60b842302c9b3bc84385c4071addb058994b1d8`。乾淨工作目錄執行 `python3 deploy/check_release_source.py --commit 0a81e69669da573eea4f9a14164cd4cb4ae1f3f3` 通過，只封存這個功能提交，在新的私人目錄建置一次正式 `linux/amd64` 映像；source metadata 為 `origin-main`。

標籤 `qgroup-unified:bot-memory-20261130-0a81e69`。本機建置索引摘要 `sha256:ff77efca193d5cc243b7e9eb561c8fe76a4075cac5374b77523dc60813835fa7`，單平台 manifest／server2 實際 image ID 為下表新版 bot 摘要，config digest 為 `sha256:bdfe83e7447b70eb03987cef3f592dd048e99756e75941c7617be9cbfdcafb9a`。匯出／載入後逐項核對保存的 manifest、Config、RootFS、architecture 與來源；Compose 固定 server2 的實際 ID。

| 服務 | 發布前來源／實際映像 | 發布後來源／實際映像 |
| --- | --- | --- |
| bot | `790bca235a1fe05b6e5431f47ae677814855a45b`／`sha256:61c6f2bf5e0a8a34cea1b09f6e0e2ed133a9ec13a7f276efe285d0024f6eefac` | `0a81e69669da573eea4f9a14164cd4cb4ae1f3f3`／`sha256:29301e6ae7d2a46e86177c2432f6aa567411616b964540f0a823e2add98d3a1c` |
| web | `573107e44617bb458f43e6cff1b314efc07f1522`／`sha256:1aedebbfc0e101f7ca95ddf771778e36cd1b31813a0314593748efdf93e3d4c0` | 原來源與映像不變 |

新版 bot 容器 `53783ec1a6b65b0840104f08997192919a4cf9859bd79b73c130e54d30ae5e14`，StartedAt `2026-11-29T17:47:56.893761125Z`。web 容器 `27bfe5b9b5193a2943f689b3e07bff56c72606699750fd6ed0bede82e6c90bae`，StartedAt `2026-11-29T16:07:02.967007263Z` 均未變。兩服務 healthy、restartCount=0。

獨立前端來源 `91684b5e31a56fd39b8862cef8f7a3a5d53f47cf`，相容 API `573107e44617bb458f43e6cff1b314efc07f1522`；build ID `4654c636360491a8139fddd5924a92e9d3fe7362ada8b8d1e07f1c8a58232239`，manifest SHA-256 `d517bd3f5f05a29fea2a2818df4c36f927037acd8cfaf1123cc36b47cc9447b2`，目錄 `/opt/qgroup-frontend/releases/91684b5e31a56fd39b8862cef8f7a3a5d53f47cf-d517bd3f5f05a29f`，均未切換。

## 驗證

- strict TypeScript、139 項／14 檔 bot 測試及 13 項／4 檔通知生產端與政策回歸通過。全部 64,590 個詞庫／例外段落輸出與原建置產物相同；正式副本的 625 次公開指令結果相同。
- 最終正式映像的 264 個 runtime 檔案與已測演練映像逐位元組一致。與實際線上 web 映像的 API、database、outbox、public 及 maintenance bundle 一致，保留現有跨服務契約。
- 最終映像使用台北時間 2026-11-30 01:37:38 擷取的最新正式一致性副本，再驗證一般查詢、首次縮寫、完整遮蔽、快取、gateway、poll 與正常關閉。副本有 21 場活動、117 筆報名與 65 個帳號；憑證與待送工作清除、通知停用，刪除 ledger／媒體摘要／完整性核對通過。
- 最終映像匯入實際原 web 的 database bundle，原生 smoke 驗證 inert imports、回覆 token、按鈕 ACK、ownership、未確認／模擬投遞、續讀、心跳、Resume、恢復阻擋及 SIGTERM 通過。上述完整驗證在本機隔離容器執行：非 root、唯讀 rootfs、無外部網路、1 GiB／無額外 swap、2 CPU／128 PID。資料 volume 已清理。
- B01–B15 依既有 bot 回歸、通知生產端、公開查詢和原生 smoke 核對；沒有向真實 QQ 群注入驗收指令。上線後驗證的是實際 gateway、新 ACK、policy resolved、通知輪詢及無錯誤事件，不宣稱已完成本輪真實 QQ 指令回覆驗收。

## 線上觀測與資料保全

Docker stats 的 bot 容器用量在切換前為 **211.5 MiB**；台北時間 01:53:41–01:54:46 四次讀值為 **99.83、97.35、103.6、103 MiB**，容器限制保持 512 MiB。這是切換後閒置運行的短期觀測，與原長時間運行版本的快取狀態不同，未注入縮寫負載；不能將全部差額視為受控比較的優化收益，也不能替代長期用量或高水位量測。本機受控前後比較另見[量測紀錄](../benchmarks/2026-11-30-bot-memory.json)。

觀測結束時 `bot_started` 一次、`poll_completed` 82 次、`heartbeat_ack` 11 次，無 error／fatal 或失敗事件，gateway／policy resolved 正常。web 的容器、映像、啟動時間與 restart count 不變，API／前端版本和 schema 18 一致。

取得部署鎖，保存原 runtime.env、manifest 與原 bot 資訊，備份後只更改 `QGROUP_BOT_IMAGE`。先正常停止原 bot，再確認沒有 `sending` 工作，啟動新版，確保單一投遞者。只有新 StartedAt 之後的 ACK 和 poll 才接受為驗收，最多等待 150 秒；本次無回退。

切換前後所有 166 筆 outbox 的完整資料列摘要與 bot_settings 均相同：3 筆 pending、153 筆 sent、10 筆 skipped。沒有修改／重播待送工作、群設定或憑證，也沒有覆蓋正式資料庫。前後備份的刪除權威 manifest 與固定 checkpoint 摘要一致。

完整備份 marker：

- 發布前 `/var/backups/qgroup-unified/kanban-20261129-174754-326586.complete.json`。
- 發布後 `/var/backups/qgroup-unified/kanban-20261129-174836-682804.complete.json`。

兩份 database／images 摘要及 retained 存在核對通過，backup timer active。正式產物與私人證據位於 `/opt/qgroup-releases/bot-memory-20261130-0a81e69`；實際版本組合寫入 `/opt/qgroup/release-manifest.json`，本機私人副本不進版控。

## 回退

固定回退 bot 到表中原映像 `sha256:61c6f2bf5e0a8a34cea1b09f6e0e2ed133a9ec13a7f276efe285d0024f6eefac`，web／前端維持目前版本。原映像與 schema 18、現有設定和 outbox 相容，仍已保存。取得部署鎖、備份、正常停止 bot，恢復已保存的 bot 映像引用，以 README 的相同 Compose／override 只啟動 bot，再核對實際映像、新 ACK／poll、兩邊健康與 manifest。不得回退資料庫、刪除權威或 checkpoint，也不得啟動第二個投遞者。私人部署腳本的失敗處理同樣等待回退版本的新健康並記錄新容器身份；本次未觸發此分支。
