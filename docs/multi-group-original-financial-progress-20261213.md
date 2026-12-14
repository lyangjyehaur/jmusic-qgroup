# 原群財務／結算恢復進度：2026-12-13

實作範圍 `both`，文件與清理範圍 `none`。本機候選固定為 `949943b24a2a30003db5b79e67ace8003d9a7420`，分支 `codex/multi-group-original-activity-access`；沒有合入 main、推送、部署、正式資料寫入或 QQ 投遞。固定正式版本仍為 `4563395fff44e62e88a6292f73377dd904b68328`。

## 本階段固定對照

2026-12-13 04:23:30.177439（Asia/Taipei）取得最新一致性清理副本，含 81 帳號、39 活動、211 報名，manifest 列出 117 個資料檔。正式憑證與待送工作已清除、通知與外部投遞停用，刪除紀錄保持。候選以完整 SHA 的乾淨 Git archive 建置，核對 2,761 個來源 blobs／mode、7 個自己的 workspace 綁定及 17 份全新 runtime 產物；依賴沿用固定 provider，沒有完整複製。

使用固定正式 oracle、同一副本、相同初始狀態、輸入、設定及時間，直接比較演練 HTTP 組裝的完整 status／headers／raw bytes，以及 109 張原表的原欄位、明確 rowid 與順序。財務／實際資料 v3 兩檔 17 項通過，結算 v4 另 17 項通過，合計 **25,622 比較／0 偏差**：6,656 完整 HTTP、18,966 原表比較。這是三個指定檔案的結果，沒有把失敗的 v3 整個 runner 改記通過。

- 實際 39 活動 × 81 帳號 × 財務／結算 inspect 共 6,318 對，兩側資料均不變。
- 實際活動原管理者的 78 個 finance／settlement 案例，36 次財務、5 次結算成功發布；其餘原拒絕的完整回應一致。已核對提交後回執、重播、原表及重啟後重試。受原狀態限制的案例不冒稱成功發布。
- 補充控制案例覆蓋各款項種類、申報 accept／reject／withdraw、close／reopen、membership 暫停／離群與原帳號稱呼、merchant／包間、圖片／收款碼及繼承／改發布者、無變更版本、frozen 回執、scope／operation／version 損壞、必要回執插入失敗及 optional bot savepoint。

原 finance／settlement 四個恢復入口使用私有原群 binding；業務查詢限定 group_id，沿用原計算、授權、解析／錯誤順序與 numeric JSON 憑證，不增加選群、membership 或 music gate 要求。原帳號稱呼和 global 收款碼庫保持；frozen 原回執只讀、不採用、不重播。新 journal／invoice／audit／通知、global／group 回執、scope 及 operation linkage 同交易提交；settlement 使用實際版本，保留完整通知 facts、group_notice 圖片工作與原 dedupe。

7 檔 171 項相關回歸、451 個 HTTP 契約、227 份瀏覽器綁定及 runtime／完整 rebuild 型別檢查均通過。原 245 個入口的註冊與 metadata 全部對上，0 缺失、0 option 偏差；metadata 只證明入口配置，不能替代操作驗收。

## 原失敗與證據保全

前一財務草稿的兩輪失敗與 45 項通過保持。本階段新結算前兩輪有缺必填店家、不可變／外鍵 guard 與錯誤 fixture 欄位，修正相同初始資料及控制注入後重驗；相關 171 項首次完整執行只有一個既有 Python 多步案例超過 5 秒，再以 20 秒通過，斷言保持。

固定對照 v1 因不合適的時間 preload 啟動設定而未執行測試。v2 原有五項失敗保留：完整財務多步案例超過 20 秒，在該超時案例觀察到 200／500；另四項是補充斷言未限定控制活動，讀到了副本中其他既有結算。按實際資料量增加私人對照時限並限制這些補充查詢，不改候選應用、固定正式版、HTTP 或逐表斷言。v3 財務／實際資料兩檔通過，結算檔因私人驗證器 SQL 引號錯誤未載入；原來源、結果與 log 保持，結算改由獨立 v4 完整重驗通過。

私人索引在 active 工作樹 `artifacts/private/original-legacy-financial-20261213-v1/stage-evidence-index-v1.json`；保留各版驗證器、原成功／失敗、gzip 觀測、來源／資料 manifest、完整 SHA 與必要還原引用。來源和副本結束後逐份實際還原核對並退役展開，結束索引另記結果，不覆寫原 run。

04:27:45.889588 正式唯讀核對，web／bot 各 8,442 個 native manifest 檔案、摘要／mode／links、來源、固定 Node、current 與程序 exe／cwd 一致，仍為固定 4563395／schema19。未重新遍驗前端與外部服務。

## 尚未完成的發布條件

本輪是選定恢復範圍的固定對照，沒有宣稱所有財務／結算邊界或全部原群操作已驗完。完整瀏覽器、未完成登入／PIN／QQ 授權與草稿、B01–B15、pending／retry／uncertain 投遞交接、實際新舊服務組合、schema20 正式 startup、含新寫入的切換／回退、最新版完整回歸及最後刷新副本的全原群逐項對照仍阻擋發布。

上一個人操作 114,734／0 偏差的固定證據保持，不能取代本輪或剩餘缺項。`fullOriginalFinancialAcceptanceComplete:false`、`fullOriginalAcceptanceComplete:false`、`permissionBindingsComplete:false`、`releaseEligible:false` 保持，未解除 startup／release guard。磁碟用途與實測見[用途和引用複核](project-disk-reference-audit-20261213.md)，5 GiB 是上限，不能把全部歷史 artifacts 稱為必要容量。
