# 原群財務恢復前置進度：2026-12-13

實作範圍 `both`，本文件範圍 `none`。本輪財務草稿留在 `codex/multi-group-original-activity-access`，尚未提交應用、整合 main、推送或部署；固定正式版仍為 `4563395fff44e62e88a6292f73377dd904b68328`。本輪沒有正式寫入、QQ 投遞或新增監聽服務。

## 已完成的本機前置驗證

原 finance inspect／retry 恢復入口以私有原群 binding 讀寫業務資料，沿用既有解析、權限、revision、預覽及回執順序；帳號稱呼及 membership 暫停／離群後的原操作語意保持。新 business、global／group 回執、scope 與 operation metadata 在同一交易，frozen 原回執只讀取、不採用或重播。尚未作固定正式版＋最新清理副本的直接對照，以上為待封存草稿的測試結果。

`group-original-legacy-finance.test.ts`、`legacy-finance.test.ts`、`finance.test.ts` 共 **45 項通過**，runtime 與完整 rebuild 兩套型別檢查均通過。新成對案例檢查完整 HTTP headers／raw bytes、109 張原表與 rowid，涵蓋款項種類、report accept／reject／withdraw、原帳號稱呼、membership 暫停、close／reopen／bot／重啟、必要回執插入失敗回滾、optional bot failure、回執損壞、外群活動及 frozen source。

成對 unit reference 使用當前 schema 19 程式，不能當成固定正式 `4563395fff44e62e88a6292f73377dd904b68328` 的一致性證據。首輪 12 個失敗包含缺少相關財務人員、fixture revision／參數／群建立方式及未定義欄位；第二輪保留一個完整 12 種流程超過預設 5 秒的 timeout，以及 fixture 沒開啟活動 bot 的失敗。補齊原雙邊相同初始資料、revision、參數及 bot 狀態，為完整多步案例明確給 20 秒後重驗；沒有正規化或減少比較。三輪原 log 與 result 分別在 active 工作樹的 `bounded-stage-_3p95sbc`、`bounded-stage-spgcalrl`、`bounded-stage-qo_hxgon`。

## 未完成的發布門檻

財務實作仍需封存完整來源、更新 HTTP 權限來源 pins／契約依賴，並對固定正式版和最新一致性清理副本逐項比較。兩個 settlement 恢復入口、原 numeric JSON token、完整 invoice／通知／收款碼工作仍未完成本輪接入與對照。完整瀏覽器及未完成登入／PIN／QQ 授權、草稿、B01–B15、pending／retry／uncertain 投遞交接、schema 20 真實 startup、實際版本組合、含新寫入的切換／回退及最後全原群對照仍是硬性條件。

上一個人操作階段的固定正式對照 114,734／0 偏差證據保持，但不能用其結果覆蓋本輪財務草稿或上述缺項。`fullOriginalAcceptanceComplete:false`、`releaseEligible:false`、`permissionBindingsComplete:false` 保持，沒有解除 startup／release guard。

磁碟清理和還原證據另見[用途與引用複核](project-disk-reference-audit-20261213.md)；必要原生回退包、固定依賴、原失敗結果保持。每階段新增、壓縮與退役均計入全工作樹容量，測試結束的可重建快取立即清除。
