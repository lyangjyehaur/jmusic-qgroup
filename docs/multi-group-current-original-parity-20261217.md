# 最新正式副本的原群對照（2026-12-17）

2026-12-18 管理續驗：修正原PIN／成分關聯入口並固定於 `7ce137f3edfa13f4c2de27f67b47c77998e11919`。206情境的PIN／關聯／壁紙及109份成分刪除／三種身份RESET完整對照、獨立重算通過；原管理19項、outbox／bot41項及兩套型別通過。救援／設定134情境與bot管理182情境另外保留95a來源，不能冒稱最新提交全部重跑。具體已關閉與尚未驗收操作見[管理逐項對照](multi-group-current-original-management-parity-20261218.md)，`releaseEligible:false`。

2026-12-18 續驗：12月17日23:33擷取的清理副本的原群帳號管理及成功回執通過，7,474次HTTP／837,200次原表比較，加上回執續驗5,200次HTTP／582,512次原表比較，0指定偏差；433組重播、重啟及成功回執均核對，兩套獨立重算通過。這是帳號管理指定範圍，仍未完成全部原群／在途／bot／Linux／回退，`releaseEligible:false`。見[本輪來源、原失敗與剩餘工作](multi-group-current-original-admin-parity-20261218.md)。

本輪驗證及文件發布範圍 `none`；多群產品整體按 `both` 驗收。只在本機分支 `codex/multi-group-main-20261217-v4` 整合、修正測試工具與隔離核對，未推送、合入 main、部署、重啟正式服務或進行真實 QQ 投遞。

## 固定來源與副本

兩個遠端 main 在本輪唯讀核對均為 `9dca664f1359473a5783b0c656fb8ce795801ee7`。v4 合併提交 `69e15b119cceb9832cfde93cfedf37a353091552` 累計承接 31 個 main 提交；保留 Beta 交接、設計與動效，以及磁碟規則、原群操作保全和已捕獲群的路由。唯一 AGENTS 衝突已聯集處理；服務分布表恢復前端維護路徑，避免自動整合帶入舊版號。

固定產品／API 編譯來源為 `ab07caf72cab048737d073311c6ee29dc6e2c45a`，新增首頁案例及 fixture 修正後的測試來源為 `28b036c49b681e4ee186854035943634e6964015`。後者只修改測試 fixture；464 個已編譯的候選應用來源 blob 全部一致。文件後續提交不改應用或測試來源。

2026-12-17 **19:44:17（Asia/Taipei）** 唯讀核對實際正式 API `8931990f72714353c3c3a30d6a4fa91dc0f57db7`、bot `867e40008afbc4817bcfc62d06fa68cc080d096e`、frontend `b748704d2ffea4631b2d561a1d15f79f886ba3d3`。web／bot 各 4,921 個 native 項目的 bytes、mode、內部連結、manifest、Node、實際 exe／cwd／PID 一致；前端 675 檔、build ID、API pin 及 loopback 版本一致。未重新遍驗外部服務。

本輪一致性副本擷取於 **19:58:51**，成員觀測副本於 **19:58:52** 完成：89 個帳號、48 場活動、254 筆報名。正式資料庫只讀 backup；清除正式登入／QQ／PIN 憑證與真實待送工作，停用通知及外部投遞。99 個業務表的 typed 值、rowid、排序，schema、自增序列、刪除 ledger 與實際 enforce 設定均核對；沒有 VACUUM。資料副本及身份資料只留在忽略版控的私人目錄。

## 本輪完成的指定驗證

| 項目 | 結果與範圍 |
| --- | --- |
| 固定 Git 記憶體編譯 | 正式／候選各 5 個模組；正式四個 API 運行模組與線上 SHA 逐 byte 相同。不執行正式 start、不複製來源或依賴。 |
| 財務與結算 | 44 場成功記帳、11 場非空結算；681 次 HTTP、76,384 次原表投影比較，0 偏差。 |
| 重播與重啟 | 55 組成功操作的同 key 重播及重啟後回執／結果核對；沒有重複寫入。另保留衝突、失效 scope 與 CSRF 拒絕案例。 |
| 獨立重算 | 完整觀測字典與 SHA、682 個檢查點、兩份最終 SQLite 的 224 項表投影，以及 752 個固定 Git 來源輸入通過。 |
| TypeScript | `rebuild`、`runtime` 兩套通過，來源固定於上述測試提交。 |
| 新首頁 Beta 入口 | 新增 1 個瀏覽器案例通過；原入口及 A／B 群的真實 anchor、目的地和群 API 均保持正確範圍。使用最小隔離 fixture。 |

財務對照採同一副本、輸入、觀測時鐘和實際准入設定，尚未新增其他群；注入的本機 session 只作用於兩份隔離資料庫。每一步比較回應 status／body、指定穩定 headers，以及全部 112 個原表的原欄位、精確 integer、rowid、順序。原 `request_results` 對照候選 `group_request_results` 的原欄位及 rowid。最終資料庫另檢查 integrity／FK；沒有外部 fetch 或真實投遞。這不是全部原群操作或全部 HTTP headers 的驗收。

首頁案例初次在 13 MiB 預留下被容量監測中止，實測取樣高峰 14,733,312 bytes；原失敗、未完成 trace 與瀏覽器資料保持。後續只將 Playwright 的私人原始 `.trace` append／write／copy 及 ZIP 讀取改為記憶體傳輸，保持原 SerializedFS 排程、案例、設定、環境、斷言和期限；不修改依賴檔或應用檔。先以 176,081 bytes（包含多位元組文字）的標準檔案／ZIP與記憶體／ZIP完整內容比對通過，再執行原案例。案例 1 PASS／0 FAIL／0 skipped／0 flaky，產生 23,737,900 bytes 原始 trace 記憶體資料，8 MiB runner 取樣高峰 3,162,112 bytes。成功時沿用原 retain-on-failure 丟棄語意；中止時保全已有 bytes，失敗時保留完整標準 ZIP。

本輪財務 16 MiB runner 取樣高峰 14,606,336 bytes，正常結束。較早的 18 MiB 預檢拒絕、擷取容量估計錯誤，以及封存工具的初次容量／Darwin xattr／群組權限失敗與稀疏檔還原超額中止保持原結果；未將中止或失敗改記為通過。歷史重複不可變模組／CSS逐 byte 核對後去重；停用的編譯副本及中止瀏覽器資料以完整 bytes／metadata、兩次實際獨立還原核對後退役展開檔；Chrome profile 的四個 runtime links 亦保全，還原以目錄群組繼承及稀疏零區塊寫入保持原 logical bytes、權限與完整 metadata，不改產品測試。共用 CSS 的原取得時間另依原稽核記錄做兩次完整獨立還原；trace 封存的 13／15 MiB 預檢拒絕亦保留，依實測新增量及停用編譯模組封存後重新預檢。清理副本的還原／退役順序另有更正核對，原 capture 結果保持。

## 尚未完成的操作與發布條件

最新管理續驗已關閉PIN／關聯／壁紙及刪除／RESET，並分別保留救援／設定與bot管理來源；不能再將這些已完成操作概括成「未驗證」。其餘原業務的同一最新副本對照、持久備份還原、全部瀏覽器／草稿／在途授權／PWA、最終bot版本組合與Linux交接、A／B／C負載、checkpoint／升級／保留新寫入的回退，以及最終完整回歸／main雙邊同步均未完成。逐項接受條件見[管理逐項對照](multi-group-current-original-management-parity-20261218.md)。

P6 仍在進行、P7 尚未開始，`fullOriginalAcceptanceComplete:false`、`releaseEligible:false`。前輪 35 檔／991 項、5 檔／39 項與 51 個瀏覽器案例保留其原固定來源；不冒稱 v4 完整回歸。原群全部操作一致和跨群隔離仍是正式切換硬性條件，依[原群一致性驗收](multi-group-single-group-parity.md)。

私人增量入口為 `artifacts/private/current-final-original-parity-20261217-v1/`：來源、最新 runtime、capture、編譯、完整財務觀測、獨立重算、首頁與型別、原失敗及精確還原／退役引用分開記錄，不嵌入完整 previousEvidence 或重複來源／依賴。容量以該階段最新取樣與最後 clean／check 為準；不宣稱所有歷史產物長期必要。
