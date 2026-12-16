# 官方群組自動准入發布

## 範圍與行為

初次發布範圍 `both`（API、frontend、bot）；後續歷史備份相容性修正範圍 `web`（API 與配套 frontend），bot 保持運行。功能沿用 schema 21，沒有新增多群模型、端口或常駐服務。

正式模式為 `enforce`。入群事件以綁定 QQ APPID 下的 `union_openid` 對照首次 QQ 登入帳號；新人不必先註冊網站。缺少身份的 ADD 暫待後續可信群消息。退群或被踢的 REMOVE 回收面板與成分權限；晚到消息不覆蓋退出，需要更新的 ADD 才視為重入。拉黑優先，受限帳號的訪問沿用管理後台同一個「受限訪問紀錄」，永久保留並按分鐘合併計數。帳號關閉仍依現有規則清除網站身份、工作階段與訪問紀錄。

## 初次切換

2026-12-16 00:01:01（Asia/Taipei）啟動新版 bot，00:14:28 啟動新版 web 與配套 frontend。來源均為 `867e40008afbc4817bcfc62d06fa68cc080d096e`，已先雙邊推送 main 並通過固定 SHA 來源檢查。

| 產物 | manifest SHA256 |
| --- | --- |
| bot | `59a4c7d99a37f88c2f4c0d58605709042304646534af743912c3e524c30da0c3` |
| web | `680812b6cc6744a49938a246cba64175a9dbbc3baffbe1969b2026c87276de20` |
| frontend | `9b4996f0a78525a2f008974d34de0bce0af972cf40aae1d63c72bea4f0e2456b` |

初次前端 build ID `40e732feb874c968af5335b1a969c6676ddaa1c70f8a825fef6b9a6eb294be4e`。保全根目錄 `/opt/qgroup-releases/group-admission-867e40008afb` 保存原環境 bytes、版本 manifest、前後成套備份及獨立觀測副本；bot 切換前 579 條原事件逐列摘要核對保持。

## 備份相容性修正

首次啟用後網站配對備份被歷史 manifest 驗證阻擋：v2 schema enum 未包含線上既有 schema 20。修正為 `b0c0616250be5568246e2bd51459f0e14b0886f5`，只新增舊格式讀取相容性，不改寫舊包或資料庫。發布前既有 17 份 schema 19 與 13 份 schema 20 備份，不改寫原格式；既有 14 天／最多 30 份的備份輪替規則保持。

配套前端使用 `96e143d99088a8824ac48fd490ced9784c0242f4`，API pin 明確為上述 `b0c0616` 完整 SHA；差異是 HTTP contract 人工審核來源摘要，後端輸入指紋相同。應用來源與單次切換工具來源分開記錄，切換工具保持 `867e40008afbc4817bcfc62d06fa68cc080d096e`。

2026-12-16 05:27:32（Asia/Taipei）完成網站單邊切換，2026-12-16 05:28:33 唯讀核對通過：

| 服務 | 實際來源 | manifest SHA256 | PID |
| --- | --- | --- | --- |
| web | `b0c0616250be5568246e2bd51459f0e14b0886f5` | `2c71bd32c23b9046ee15d316b2efc1cfbcf06fffaff0b78eaf2b1acfdd329f1c` | 1511355 |
| bot | `867e40008afbc4817bcfc62d06fa68cc080d096e` | `59a4c7d99a37f88c2f4c0d58605709042304646534af743912c3e524c30da0c3` | 1391792（保持） |
| frontend | `96e143d99088a8824ac48fd490ced9784c0242f4`；API pin `b0c0616250be5568246e2bd51459f0e14b0886f5` | `6e1113ba065c459da5fce2d7da432bff50fff3296ee4855bca8fd72fda5a788d` | 靜態產物 |

前端 build ID `40e732feb874c968af5335b1a969c6676ddaa1c70f8a825fef6b9a6eb294be4e`。兩個服務均 active／healthy、restart 0，固定 Node 22.22.3；切換工具來源保持 `867e40008afbc4817bcfc62d06fa68cc080d096e`。修正保全在 `/opt/qgroup-releases/group-admission-867e40008afb/backup-compatibility-b0c0616250be`，含原環境、前後成套備份與版本 manifest。

網站於台北 05:27:41 實際產生配對備份 v3：`20261215-212741-1b4d4ab492ac4f70acf1a51cc259e7ce`，manifest `ce2672040b09a349171a44ae6b80290ceb5fe3a3604f3b8544c8c80de7f9086c`，`membership.sqlite3` 摘要 `e9e40cdb2361727d73fe20a6d50238e1b24d01ee54d212ca121586a4c72bd325`，bytes／SHA／SQLite integrity 核對通過。採樣時保存 824 事件、26 身份、失敗 0；原 579 事件與 ADD 350／REMOVE 363 保持，測試身份 absent。status 前後一致、heartbeat 距更新 4.08 秒，連線正常；仍有 gap／reconciliation，當時新世代有 7 條可信事件，不能把歷史身份數當成目前可放行人數。

## 驗證與證據

原功能 95 項、精確時間邊界 31 項、Python 15 項、前端 18 項、完整 TypeScript 檢查及前端建置通過。備份修正 34 項通過，包含 schema 20 完整歷史副本在記憶體升級至 21 後建立新備份，原 bytes 與 manifest 保持；HTTP contract 審核 248 個操作通過。

隔離效果驗收使用 2026-12-15 23:19:38 擷取的最新一致性副本，移除正式憑證／待送工作並停用外部投遞。該時副本 87 個 QQ 身份為 21 allowed／66 pending，此數量不是目前線上資格。使用正式 ADD 350 與 REMOVE 363 驗證先入群後註冊放行、退出回收、六入口拒絕及同一訪問表六個 bucket；沒有建立正式測試帳號或人工發送測試消息。

使用者確認測試期間 bot 一直為普通成員。實際同一身份於 12 月 15 日 22:26:35 ADD、22:36:31 被管理員踢出 REMOVE，兩事件均含 `union_openid`；ADD 早於網站帳號與首條消息，REMOVE 後成員狀態 absent。這是實際事件驗證，不能推廣為所有事件都含身份。

初次及最終正式唯讀核對包括兩個服務的完整 manifest、固定 Node 22.22.3、程序 exe／cwd、唯一 bot 投遞者、schema 21／foreign keys、原事件摘要、六個匿名入口 403 `GROUP_ACCESS_REQUIRED`、session 與公開 HTTPS。私人結果在 `artifacts/private/group-membership-access-20261215`，包括初次 activation、live verification、實際資料副本驗收及後續 backup-compatibility 結果；原失敗／容量中止結果保持，不改記為通過。

## 限制與回退

官方全群名單 API 仍返回 `11253`，全域 gap／reconciliation 保持，沒有全量補漏保證。bot 重啟、斷線、READY 或序號缺口會更換資格世代，舊資格失效；舊成員需在群內發新消息後刷新，或由新 ADD 確認。網站每請求及成功回應送出前唯讀核對 SQLite 與前後一致的 status；heartbeat 超過 15 秒即拒絕。全部儲存寫入失效時，最後 healthy 標記最長需等待 15 秒到期。已下載到裝置的資料不能遠端回收。

網站每小時配對備份 v3 保存獨立 `membership.sqlite3`，標記 `independent_non_authoritative`；不能直接覆蓋線上觀測庫或恢復資格。每日 systemd 成套備份仍沿用既有契約，不宣稱它直接納入獨立觀測資料庫。網站 erasure 也不宣稱刪除獨立 bot 身份。server5 鏈路曾漏掉實際退群，不作准入權威，本輪保持原服務與配置。

備份修正可單邊回退到初次 `867e400` web／frontend，bot 保持；回退後舊 schema 20 備份問題會再現。准入功能原始回退組合為 web／frontend `f88bd09f7cb2c5af45a55f287e91380816a6ac7d` 與 bot `394406a9225caffd8de4c74f470b401f3576fa4c`，固定包與原環境已保存。回退前核對版本組合及 schema 21 相容性；回退舊 bot 前先停用准入或回退 web。不得覆蓋業務 DB、outbox、永久訪問紀錄、刪除權威或 observer。已驗證安裝後的 builder／staging 重複 payload 退役，保留 manifest、來源與成功／失敗紀錄並明示 payload 不可本機還原；目前與必要回退原生包保持。
