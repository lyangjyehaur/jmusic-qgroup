# 官方 Markdown 新人歡迎消息發布

本次發布範圍為 `bot`。server2 於 2026-12-01 12:54（Asia/Taipei）只切換正式 TypeScript bot；web API、獨立前端、schema、outbox 格式與 bot 設定 revision 均未變。

## 行為與相容性

- 官方 Bot OpenAPI 不接受舊客戶端／非官方協議的任意 XML 卡片。本版改用官方 `msg_type=2` 自訂 Markdown，並啟用官方群消息 keyboard。
- 歡迎卡以簡中顯示標題、提及新成員及三個操作入口：「查看活動」「發起活動」「群友成分」。按鈕分別跳到 `/activities`、`/activities/new`、`/people`；Markdown 內同時保留可點擊文字入口。
- 管理員設定的歡迎文字先移除 Markdown 語法再放入系統卡片；連結仍受既有允許域名檢查。Markdown 或 keyboard 未啟用、或富消息內容檢查未通過時，保留原純文字路徑。
- 平台拒絕或回應不確定時不自動重送純文字，避免新人收到重複歡迎。群政策、主動發言授權、模擬模式、勿擾、發送間隔、發送前二次檢查與一小時事件去重保持不變。
- TypeScript worker 與保留的 Python bot 使用相同卡片、按鈕及網址；沒有修改網站入口、資料庫 schema、outbox payload 或既有設定語意。新版 bot 已驗證可與線上未更新的 web／前端並行。

## 來源與產物

功能提交 `c926fb07c57e677103db30c23e99848eda36c4f9`、tree `2db1b3d22024d8e6a233ef6c34dd83664b850d99` 已快進整合並推送至 git.dan.tw 與 GitHub，兩邊 `main` 完整 SHA 一致。乾淨工作目錄通過 `deploy/check_release_source.py`，再由 `prepare-image.ts --purpose release` 只封存該提交。

正式 linux/amd64 映像為 `sha256:8882e2e785f3924ce5650f95fc0db68aaec8219b713fde5e1b6c8cb938ff5980`，非 root `qgroupsvc`，來源標籤為上述完整 SHA。映像 tar SHA-256 為 `35deeb89ddb25c2e95cb3f2b562c827468a6c3c2a0b5cd832336a9d98ee33878`；含 `release-source.json` 的來源 context tar SHA-256 為 `6f30fc4e11297efefad60682a05b1476edce1ed4b6ca735731a04e09ea23c291`。

| 項目 | 發布前 | 發布後 |
| --- | --- | --- |
| web API | `5bd82112408e3404cf495799430ea5b76c76d4fd`／`sha256:dcea2dee3acf0c2cd6fe1cae36be9ed78b7f2cdba5d13db45f7b5316b6a252e1` | 同左，容器未重啟 |
| 官方 bot | `5bd82112408e3404cf495799430ea5b76c76d4fd`／`sha256:dcea2dee3acf0c2cd6fe1cae36be9ed78b7f2cdba5d13db45f7b5316b6a252e1` | `c926fb07c57e677103db30c23e99848eda36c4f9`／`sha256:8882e2e785f3924ce5650f95fc0db68aaec8219b713fde5e1b6c8cb938ff5980` |
| 獨立前端 | `5bd82112408e3404cf495799430ea5b76c76d4fd-b468ba320937d91f` | 同左，未切換 |

## 驗證

- `npm run typecheck:rebuild` 通過；歡迎投遞、worker 邊界、官方 API payload 與設定協議 Vitest 46 項通過，Python Markdown／群事件 38 項通過。
- bot Vitest 批次為 143／144 通過；唯一失敗為既有完整縮寫測試的 5 秒逾時，單獨重跑 12／12 通過。Python `test_bot_*.py` 為 314／315 通過；唯一錯誤是既有 bot 設定預覽 fixture 缺少 `duration_hours`，與本次路徑無關。
- 全套重構測試另有兩個既有 `import-snapshot` 舊斷言失敗：仍預期 schema 15，且少算現存的兩個刪除觸發器。本次沒有修改導入、schema 或觸發器，不把全套測試記為通過。
- 通用映像驗證器因 main 現有正式模式要求 imgproxy 設定而無法啟動其 web 測試容器。針對本次 `bot` 範圍，改以同一候選映像在無網路、只讀 rootfs、512 MiB／1 CPU／128 PID 限額下建立隔離 SQLite，實際穿過 worker 邊界產生一則 stub 歡迎；確認 `msg_type=2`、新人 mention、三個 keyboard 按鈕及三個核准網址。沒有連接 QQ 或正式資料。

## 正式切換與驗收

發布鎖內核對原 web／bot 映像、候選映像、schema 18 及 `sending=0`，完成正式備份後才修改既有 runtime 的 bot 映像引用，並把 `KANBAN_BOT_MARKDOWN=1`、`KANBAN_BOT_KEYBOARD=1` 原子寫入 bot 環境。先正常停止原 bot，確認退出及沒有 `sending` 工作，再只重建 bot；失敗回退保護未觸發。

- web 容器 ID `1b0fbaa50b622296245897048f8817c9755642d38a3a42b4a3973066931e77cc`、映像、啟動時間與 restart count 前後完全相同。新 bot 容器 ID 為 `aff59625f2a9dfbec0e7f4e3bbcce2c535a4081b876976ba43e0b1089ba94e0b`，healthy、restart count 0。
- 新 bot 回報核准來源 SHA，已取得新的 WebSocket READY、heartbeat ACK 與持續 poll；設定 revision 7 已載入，`gateway_connected=true`、`policy_resolved=true`、`reconnects=0`。啟動後日誌沒有 error／fatal／traceback／rejected。
- schema 18、SQLite `integrity_check=ok`、外鍵錯誤 0、`sending=0`。切換後 outbox 為 pending 11、sent 188、skipped 12；新 bot 啟動後的初始輪詢均 `claimed=0`，沒有以正式群製造驗收消息。兩筆 sent 增量發生在停止原 bot 前的正常排程窗口，不是歡迎測試或重播。
- 正式群歡迎設定維持 revision 7：兩個已配置群中只有既有廣播群啟用歡迎，mention 保持開啟。沒有更改群 OpenID、歡迎開關或其他通知設定。
- 發布前備份為 `/var/backups/qgroup-unified/kanban-20261201-045410-624667.complete.json`，marker SHA-256 `a91be3699e3d1b3b23e3fa02bfcfce53eba495df3fc28e1a6f9331a5514db37d`；發布後為 `/var/backups/qgroup-unified/kanban-20261201-045607-725075.complete.json`，marker SHA-256 `d4eec38bdaa51fd37a44ea672059906a868e631052b4c2de1fc1f229e01a2fe5`。刪除權威與 checkpoint 摘要前後一致，備份 timer active。
- 實際 manifest、切換前設定、來源 context、映像 tar、備份證據與回退資料保存在 `/opt/qgroup-releases/bot-welcome-markdown-20261201-c926fb0`。

目前尚未發生可供本輪驗收的真人入群事件，因此不宣稱官方 QQ 客戶端已實際渲染這張歡迎卡；功能會在下一次正式新人事件到達時使用新格式。

## 回退

如需回退，先取得部署鎖並完成新備份，只停止 bot；把 bot 映像恢復為 `sha256:dcea2dee3acf0c2cd6fe1cae36be9ed78b7f2cdba5d13db45f7b5316b6a252e1`，並從發布包的 `bot.env.before` 恢復鍵盤開關狀態，再只重建 bot。web／前端保持不變，要求回退 bot 有新的 healthy、READY、ACK 與 poll。schema、outbox 及設定相容，不回退或覆蓋正式資料庫、刪除權威或 checkpoint。
