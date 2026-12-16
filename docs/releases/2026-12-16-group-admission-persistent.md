# 群組放行資格長期保存

發布範圍 `web`（API、frontend）。原本已保存的成員事件會因 bot 重啟或連線世代更換而失去放行效力；本版改用首次啟用准入的固定起點，正常重啟、READY、重連及序號缺口不清除資格。收到退群／被踢 REMOVE 才回收群資格；晚到消息不覆蓋退出，須有更新的 ADD 才重新入群。拉黑、帳號關閉與身份衝突仍拒絕。

bot 離線或 heartbeat 失效時，受保護功能暫停核對；後台仍顯示可安全讀取的已保存名單並提示核對暫停。恢復後無须重新發消息。首次啟用以前的歷史事件不放行；固定 `REBUILD_GROUP_ACCESS_SINCE=2026-12-15T16:01:11.168Z` 取自原啟用證據（台北 2026-12-16 00:01:11.168），不是本次啟動時間。原生工具初次升級明確設定，後續發布及停用再啟用保留原值，拒絕意外變更。

## 實際版本

2026-12-16 07:18:23（Asia/Taipei）啟動新版網站，07:18:42 完成切換；07:19:06 公開 HTTPS 與 07:19:24 完整內部唯讀核對通過。兩個遠端 main／功能分支完整 SHA 一致，來源檢查通過後從乾淨 Git archive 建置。

| 產物 | 來源 commit | manifest SHA256 | 實際程序 |
| --- | --- | --- | --- |
| API | `de164f7e892df9c1932ecb89c9a445020d1bf6e3` | `7906c8672dad45ec84c238050038f6820c901edc019824e836b735d6b2857d05` | PID 1552673 |
| frontend | `de164f7e892df9c1932ecb89c9a445020d1bf6e3`；API pin 同 SHA | `fca6198c3bb2a67bde78916e900914e969c4b245cb5d11dceea0b445d7823afb` | 靜態產物 |
| 官方 bot | `867e40008afbc4817bcfc62d06fa68cc080d096e` | `59a4c7d99a37f88c2f4c0d58605709042304646534af743912c3e524c30da0c3` | PID 1391792（保持） |

前端 build ID `bd434cef351e5ec3cfe5a19374ed3c5aa9bba90fc1f5e7c513f5214fdd665fae`。本次切換工具來源也是 `de164f7e892df9c1932ecb89c9a445020d1bf6e3`，使用獨立固定工具目錄，不更換全域工具指標。固定 Node v22.22.3、schema 21、服務 active／healthy、restart 0；完整 manifest／bytes、exe／cwd／current 與唯一 bot 投遞者核對通過。沒有修改 bot、schema、outbox 或共用核心；沿用已驗證的網站／bot 組合。

## 驗證

72 項 API／群資格／bot 觀測／前端 HTTP 及工作階段測試、4 項原生部署設定測試、完整 TypeScript／API／frontend 建置通過。涵蓋真正重建 MemberObservation 與網站實例、READY／缺口／重連、離線查詢、固定起點、所有裝置回收、晚到消息、重入、衝突、不安全檔案、拉黑及管理員恢復。

效果驗收使用 2026-12-16 06:57:05 的正式一致性副本：87 帳號、44 活動、237 報名。移除正式憑證與待送工作，停用投遞；87 帳號以獨立事件計算逐項核對，18 個放行、4 個拉黑。重建 bot／API 前後全部資格與確認時間一致，原 events／members／identities 摘要保持，未新增群消息。桌面、手機與離線名單頁通過；沒有對正式 bot 發送測試消息或重啟。

線上唯讀核對有 18 個符合長期放行條件的網站帳號、836 條事件及 27 個已觀測身份。當前連線世代沒有新放行證據，固定起點後已有 257 條可信證據，資格仍保留。原 579 條事件摘要、實測 ADD 350／REMOVE 363 與退出狀態保持，heartbeat 0.10 秒。六個匿名面板／成分入口仍為 403，准入名單查詢匿名 403；公開頁面僅 shell，版本與健康通過。既有 06:27:42 配對備份 v3 的 membership bytes／SHA／integrity 通過，不冒稱本次新備份。

正式全群名單 API 仍為 `11253`；離線期間漏收的退群事件無法補回，不能保證這些成員已回收。名單是已對照網站帳號，不是完整群名冊。正常重啟沿用正式觀測庫；人工還原歷史觀測副本須另行核對，不能直接覆蓋正式資料。

私人索引 `artifacts/private/group-admission-persistent-20261216/stage-index.json` 保留原成功／失敗、來源、配置起點與相容性引用。正式副本兩輪還原核對後退役展開資料，保留壓縮包；重複 builder／staging 包在正式完整核對後退役，保留 manifest／來源摘要，原 gzip 已不可本機還原。正式目前與必要上一版執行包保持。

## 回退

保全目錄 `/opt/qgroup-releases/group-admission-867e40008afb/admission-persistent-de164f7e892d`。必要上一版 API／frontend `9995e01e9df8de9dad69f9f6f1d3518483a5faf3` 及 bot `867e40008afbc4817bcfc62d06fa68cc080d096e` 原生包保持，frontend API pin 成套核對。回退舊網站會恢復舊的世代資格限制，需告知成員；不得覆蓋正式資料庫、永久訪問紀錄、outbox、刪除權威或觀測庫。原环境 bytes 已保全。
