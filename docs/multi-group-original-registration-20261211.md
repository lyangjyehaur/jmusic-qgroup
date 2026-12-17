# 原群報名與安排確認：2026-12-11

實作發布範圍 `both`，本文件與本機維護範圍 `none`。原群無感切換目標仍進行中，未推送、合入 main、正式部署或真實 QQ 投遞。`releaseEligible:false`、`permissionBindingsComplete:false` 與正式 schema 20 startup 保護保持。

## 固定來源與資料

候選固定為 `14c5f552b2f89a93831ab9a875722088eaa7b1c7`，基準為正式 `4563395fff44e62e88a6292f73377dd904b68328`。在乾淨暫存目錄串流解開指定 Git SHA，核對 2,718 個 blob、mode 與建置後來源不變；17 個 API／bot 執行檔全數新建並核對依賴閉包及摘要。共用外部依賴，各 archive 的 `@qgroup` 連結仍指向自己的來源。固定 Node v22.22.3 及完整 exe SHA 保持，沒有重建前端或製作正式發布包。

資料來自 **2026-12-11 18:28:54.644425（Asia/Taipei）** 的最新清理一致性副本：81 帳號、38 活動、200 筆報名、103 份成分、109 張原表、117 個檔案。全部檔案摘要再次核對，副本 SQLite SHA 為 `0ed81481ba0651fefd681eb7e97e01bf31bf3edf681fad908eeedcdd3a7b6f6b`。保留刪除紀錄，正式登入／授權及待送工作已清除；測試身份只存於記憶體中的隔離資料庫。沒有正式資料寫入或外部呼叫。

沿用本輪開始前 18:28:51 的正式唯讀運行核對：web／bot／frontend 來源均為上述正式 SHA；此階段沒有再次刷新正式運行版本。直接對照使用同一副本與輸入，在 HTTP 標頭及 token 產生前控制相同時間／亂數；沒有正規化回應、排除欄位或改動限流規則。

## 修復與保全

原報名及條件確認的 optional bot hook 曾要求額外的 active 群資格，導致原本可操作的暫停／離群參加者漏掉私訊。改為在已完成原業務授權後，以私人 immutable source/request binding 限定原群的 query 與入列；沒有重建會員、加入授權或借用 scheduler／假 GroupContext。明確群入口保持自己的 sealed context 協議。

原恢復入口保留 method/path/body、原全域 key／signature、原預覽／recovery token 與回執優先順序；新增群欄位不進入原 raw recovery hash，其餘欄位順序不變。成功的業務、全域／群回執及操作 linkage 在同一 IMMEDIATE transaction 完成。保留帳號稱呼、原 `/?event=` 深連結、bot payload／dedupe、原時間格式、pending 入列與 optional savepoint 回退；群目的地不能借用其他群 binding。

首輪固定候選 `b39e5446a7ec516c3d10d9bbb0c0c6225890af38` 的舊請求對照完整執行 **875,351 個觀測、7 個偏差**。偏差都是原版先拒絕缺少成分，候選卻先回報截止、安排變更或結算鎖定。已在原恢復入口 preHandler 補回原成分門檻，限定同一 immutable 原群，保留其早於 body/domain 與 receipt lookup 的順序；其他群的政策不能影響原群。首輪失敗保持，不改記成功。

## 本階段結果

以下全部使用最終固定候選與相同最新副本：

| 直接對照 | HTTP | 原表比較 | 合計 | 偏差 |
| --- | ---: | ---: | ---: | ---: |
| 舊請求報名／安排恢復 | 7,929 | 867,422 | 875,351 | 0 |
| 新版報名／原回執／結果入口 | 3,445 | 235,222 | 238,667 | 0 |
| 新版成功修改及資格變動後安排確認 | 1,749 | 191,186 | 192,935 | 0 |
| 合計 | 13,123 | 1,293,830 | 1,306,953 | 0 |

完整比較 status、全部 headers、原 response bytes，以及 109 張原表的原欄位及 ORDER BY rowid 結果；群-owned 表只投影原群。原 bot queue 的內容及排序也包含在原表對照，沒有以新的群稱呼替代帳號稱呼。

受控寫入取自真副本中符合現有條件的 **35 個活動、159 位有效參加者**，不是 38／200 全部狀態都可成功寫入。原始未修改狀態另以 81 帳號核對，包含原拒絕。舊流程每種修改、確認、拆分、退出、退出審核及期限後退出申請各 159 次成功；35 次本人流程、35 次同行流程、477 次確認 no-op 均一致。正常／暫停／離群資格下接受與拒絕各 159 次成功，群會員狀態保持不變。

新版報名另保留 109 次成功報名、各 159 次成功修改／退出／審核／確認／拆分，及 5 份本機產生的切換前原回執、重啟／結果查回與部分候補。新版補驗中，每種成功備註修改、接受／拒絕及暫停／離群確認各 159 次成功，成功後同 UUID 重送不改資料庫 bytes；接受後新 UUID 的 no-op 不再新增 audit。這些是受控隔離待辦，不冒稱正式實際待送或授權交接。

相關 **8 檔／206 項**測試通過，涵蓋新增的成分門檻順序、已完成回執、外群政策、required receipt rollback 及其他群共享帳號的隔離反例。兩套 TypeScript、451 HTTP／227 瀏覽器契約檢查通過。當前候選完整 Vitest 回歸仍未完成，不能冒用較早 f9949b49 的 367 檔／5,373 項。

原 operation options 盤點為 **225／245**，20 個缺失、選項差異 0；它只盤點 metadata，不能證明功能完整。

## 證據儲存與剩餘阻擋

私人證據位於 active checkout 的 `artifacts/private/original-legacy-registration-20261211-v1/`；主要索引為 `stage-evidence-index-v3.json`。保留原成功、7 個偏差及每次工具失敗，不提交資料、身份或憑證。

舊請求第二輪實際重跑全部 875,351 個觀測，未重複保存 42.13 MiB 的首輪觀測包。按逐行相同 bytes 引用保留包，僅新增 **2,784 bytes／7 行**的差異包；獨立重建全部 **301,953,138 bytes**，完整 SHA 為 `445f4ccaca257b9259692d1a4327897cafd5bf65f36f041af4b42d4bcb001d18`，與本輪實際產生的觀測摘要一致。這是證據去重，沒有略過測試或正規化 HTTP。較早 b39e544 的 2,735 個來源／執行產物已完整壓縮並實際還原核對，再以逐 byte 可重建 tar/gzip 退役展開副本；重播舊驗證器前先按 `.packed.json` 還原，用完立即退役。

20 個缺失入口為 rooms、time-poll、time-poll-create、activity-create、activity、invitations、participants、personal、settlement、finance 的 inspect/retry 配對。下一階段先補齊這些原恢復入口並逐項對照。其他領域及管理資格變動、實際 checkpoint metadata／保留規則、快取前端／瀏覽器草稿／OAuth、完整 B01–B15／投遞與 sender 交接、實際版本組合、含後續寫入與刪除的切換／回退、最終刷新副本及最新完整回歸仍未驗收；任一項均阻擋正式切換。本階段通過不能稱為已達到全部原群無感上線。
