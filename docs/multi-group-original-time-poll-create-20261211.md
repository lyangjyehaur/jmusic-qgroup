# 原時間投票建立與恢復：2026-12-11

功能範圍 `both`，文件與本機封存範圍 `none`。固定功能候選 `34b1c5124634fdc788a834857bff80bcada17683`，固定正式對照 `4563395fff44e62e88a6292f73377dd904b68328`。本階段對照通過，完整原群無感上線驗收仍未完成，`releaseEligible:false`；沒有推送、合入 main、部署、正式業務寫入或 QQ 投遞。

## 實作與原群行為

原 `/api/v2/me/legacy-requests/time-poll-create/inspect`、`/retry` 及原生時間投票建立、列表、讀取、投票、管理使用不可變原群 binding。保持原帳號權限與稱呼、音樂門檻及解析順序、預設值、建立識別、原 UUID／signature／global 回執與結果、目前 owner 檢查、原 ID 亂數、時間戳、audit、通知網址及 `poll:<id>` dedupe。不要求原使用者重新選群、加入或提供群 scope。

global／group／scope／poll-operation 回執與業務同交易提交並回讀核對。切換前 frozen 回執須有來源證明及目前權限才能承接；原回執保持原文。原生投票的 ballot fence 計入合法舊回執，原生建立識別可辨識合法舊建立 alias，避免舊／新入口交錯重複建立；其他群的協議與授權不因此變更。無法辨識、損壞或錯群的回執仍拒絕，不補造結果或 revision。

## 固定正式版本與資料來源

2026-12-11 **22:34:05.982657（Asia/Taipei）** 唯讀核對正式 web／bot：兩個實際 native manifest 的 `commit`、發布 manifest、active 狀態及程序 exe／cwd 對應固定正式來源；Node v22.22.3 的實際 exe 摘要與各 native manifest 相符。此輪沒有重新遍驗兩包全部檔案，也未重核其他外部服務。

**22:36:35.376350（Asia/Taipei）** 取得新的唯讀一致性清理副本。117 個列入 manifest 的資料／刪除 ledger／媒體檔及 manifest 本身共 118 檔；81 帳號、38 活動、204 報名、4 投票、24 選項、40 選票、5 ballot、8 history。3 投票已刪除，1 個 date 投票仍 open。SQLite SHA 為 `48da8e0c7a656853d01b3892e33b096579eb3cdd1810f56b4af050641488ef0d`。

正式憑證、請求回執與 outbox 已清除，通知／外部投遞停用。副本上的新請求、切換前回執及會員資格變更是明確受控輸入；不能當成實際正式草稿、授權或待送交接的驗收。

候選在乾淨完整 SHA archive 內建置，核對 **2,724 Git blobs／17 份新 API-bot runtime 檔**，來源與 runtime 共 **49,542,918 bytes**。依賴由既有固定 provider 共用，各自保留 `@qgroup` 綁定；沒有重建前端或正式版本包。固定本機 Node v22.22.3 SHA 為 `5d9d3872911e2340a43b707962e68143de8a4e8d54628845c0c4f2de1fb7cd5c`。

## 對照結果

| 對照批次 | 直接觀測 | 完整 HTTP | 原表比較 | 偏差 |
| --- | ---: | ---: | ---: | ---: |
| 建立、舊／新交錯及原生 frozen 承接 | 111,445 | 1,028 | 110,417 | 0 |
| 預設值、授權、核對變更與舊 frozen 錯誤路徑 | 11,629 | 75 | 11,554 | 0 |
| 兩批合計 | **123,074** | **1,103** | **121,971** | **0** |

所有 HTTP body bytes 及全部 headers 直接比較；109 張原表按原欄位及 rowid 排序核對，包含 global 回執、通知與完整 outbox。只在產生資料前控制同一亂數，以及 Node 自動 HTTP Date 和未修改 rate-limit store 的時間輸入；沒有正規化回應。兩批結束核對固定來源、產物、副本不變，外部 fetch 0。觀測 gzip 又獨立串流重數及核對 logical／compressed SHA。

第一批逐一驗證81帳號的 exact／date、legacy／native 建立輸入；另有 **12 組** exact／date × active／suspended／left × 舊先／新先交錯，涵蓋避免重複、建立識別查詢、讀取、投票、舊核對、改答後 stale 拒絕、關閉、重建程序及精確重播。**2 組**原生 frozen 情境先由固定原版建立／投票／關閉，再遷移及承接，新 request key 不重做業務。報告的 legacy156／native156 含受控建立，不能全稱實際資料成功數。

第二批有6次舊建立預設值／無識別／任意舊識別成功；另核對錯 origin／CSRF／account scope／session、方法／路徑／body／建立識別不支援、音樂門檻先於應用 body 驗證、核對後帳號名稱或 bot 設定變更的拒絕。6種由原版建立後遷移的舊回執為完整、已刪除、owner 轉移、JSON 損壞、錯結果及 signature 衝突，均包含重建程序重播。

第一批 gzip **5,433,149 bytes**，logical SHA `1245a8112fba5a749da09c9db6f07d71b90fff5452f043789b5a69b594695778`，compressed SHA `dee6ccbbaccdf2ed6a679b1c523702676ad68741ae53523e725eebb3d221df49`。第二批 gzip **542,518 bytes**，logical SHA `dca2fa9dc045c0127d1e58b1d253c9ddb23f55d3f93469faed22cd40b948bbb3`，compressed SHA `a0bba044a24acc212eb9835ca724f97536ce85abf0379fa3b799dc2cea2c17e5`。

## 相關檢查與原失敗

新增檔案最後 **30 項測試通過**，包含 required insert 忽略時的交易回退及 frozen／ballot 交互。第一輪30項中的4失敗是測試 setup 猜錯 durable key 及漏掉結果的 `vote_revision`，已依實際 `createIntentKey()`／契約修正後完整重驗，原失敗保留。前一批 **10檔／318項**相關測試已有通過結果；此後新增7項及調整審核 metadata，不把兩批冒稱一次325項回歸。

兩套 TypeScript 與 **451 HTTP／227 browser binding** 檢查通過。補充 verifier 首次缺 `--expose-internals`，在 Node preload 啟動時失敗、未開始應用觀測；加入既有時鐘工具所需參數後重驗通過，兩輪 log 各自保留。

## 磁碟保全與還原

本階段來源及 runtime **2,741 檔**實際還原並核對 bytes／SHA／mode、目錄權限及獨立 inode，原 tar/gzip 也實際重建完整 bytes／SHA／mode，再退役展開來源與原實體包。新副本 **118 檔**另實際還原全部內容、權限、uid／gid、mtime／xattrs 及獨立 inode，再退役展開樹。來源、資料共用既有內容儲存，固定 provider、全部既有 Git HEAD／狀態及原成功／失敗證據保持。

封存退役階段含新增引用與私人結果前的全專案淨減量為 **64,147,456 bytes（約61.2 MiB）**。結束容量另計文件與最後私人紀錄，不把此減量當作整個功能階段淨減量；本階段新增了唯一資料及觀測。剩餘 artifacts 並未全部證明長期必要，不能稱為應用運行需求。自動清理與5／3 GiB、128 MiB快取上限見 [AGENTS.md](../AGENTS.md)及[清理紀錄](project-disk-cleanup-20261211.md)。

私人證據根為 active checkout 的 `artifacts/private/original-legacy-time-poll-create-20261211-v1/`。舊 verifier 直接讀取原路徑前須先按 `time-poll-create-fixed-source-v1-archive.packed.json` 及 `snapshot-v1.packed.json` 還原；來源還原工具會暫時重建原 tar/gzip，使用完即退役。原 checkpoint／inputs／報告／gzip／失敗及獨立 seal 均保留，不提交私人資料。

## 仍阻擋無感切換

原入口 metadata 實際為 **229／245**、**16缺失**、0 option偏差；只證明註冊及限流／body limit／HEAD設定，不替代功能驗收。缺失為 rooms、activity-create、activity、invitations、participants、personal、settlement、finance 的 inspect／retry。

其餘原群逐項與瀏覽器／快取草稿操作、登入／PIN／QQ授權延續、完整B01–B15及待送／重試／不確定投遞交接、真 checkpoint／版本組合、schema遷移／切換／回退含後續寫入、最新候選完整回歸與最終刷新副本仍未完成。schema20僅由隔離 rehearsal 啟動，正式 startup guard 保持。下一功能階段繼續補齊剩餘恢復入口，不能以本階段通過宣稱可正式上線。
