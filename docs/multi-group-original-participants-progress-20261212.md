# 原群參與者恢復：局部對照與發布限制

日期 2026-12-12。實作發布範圍 `both`，文件及本機維護 `none`。功能候選為 `c770e89e39661473d0b714fc6f27fc6314028e32`。本階段接回原群 participants inspect／retry；尚未推送、合入 main、部署、正式資料寫入或 QQ 投遞。

## 保留的操作語意

原群私有 binding 限定活動、名冊、認領、付款來源、同意紀錄、通知及 outbox 的所有群資料查詢／寫入。保留原帳號稱呼及原管理員權限，不要求原群使用者重新加入或選群；一般分群路由的權限規則保持獨立。

涵蓋認領邀請建立、本人申請、批准／拒絕／撤銷、五種出席狀態及現場補錄。批准維持原名額、排隊、付款責任及同意狀態；批准後原管理人失去管理權時，只能查核自己的精確既有回執，不能因此取得新決定權限。申請回執持續反映過期狀態，不授予活動存取權。

原 review token 保留原 event、people、claims、付款來源及 bot policy 的完整內容、順序與帳號身份。既有 frozen 回執核對來源摘要後仍唯讀，不採用或重播；新 global／scoped 回執與 scope、必要業務同一交易提交。必要儲存失敗回退，optional bot savepoint 失敗不丟失必要業務。

## 目前驗證與原失敗

首輪 6 檔／299 項全部通過，新增原群 HTTP／資料表直接比較 129 項。使用相同初始狀態、輸入、取時與亂數，比較 status、全部 headers、raw bytes，及原表的原欄位、明確 rowid、排序與 BigInt 精確整數；這是最小隔離資料的 current createApp 對照，尚非固定正式來源／最新線上副本驗收。

兩套型別、451 HTTP 契約及227 browser 綁定檢查通過。首次契約檢查因 group-original-administration／participants 來源改變而拒絕，私人診斷確認需更新人工權限審核；逐項審核新增 registrar、私有業務／回執依賴及條件後更新固定摘要，原拒絕、診斷與成功結果分別保留。`permissionBindingsComplete:false`、`openapiComplete:false` 保持。

第二輪6檔／307項為306通過、1失敗：追加fixture嘗試跨群重用全域不可變根ID，schema在執行業務前正確拒絕。原結果與完整測試來源壓縮保留；改為核對身份重用被拒絕，並建立合法另一群資料，確認原群入口不能讀／改它。應用程式未為此改動。最後該檔 **137／137通過**（含78組操作／membership／通知目的地、重送／重啟、frozen及失敗回退）；其餘5檔170項有首輪通過結果，沒有把第二輪失敗改記為整輪成功。修改後的TypeScript檢查亦通過。

私人來源、計畫、各次相關測試／型別／契約、原失敗與 runner 位於 active checkout 的 `artifacts/private/original-legacy-participants-20261212-v1/`；全部私人副本及身份資料不提交。成功runner：首輪 `bounded-stage-rhiht9kp`、137項重驗 `bounded-stage-1wcilbor`、型別／契約 `bounded-stage-i1lb9hdn`、修正fixture後型別 `bounded-stage-x4zgzw1n`；原307項失敗 `bounded-stage-zcol6h4v`，契約拒絕及診斷 `bounded-stage-484n_ax0`／`bounded-stage-mtbfzp8n` 均保留。

## 固定來源、入口預檢與即時退役

以候選完整 SHA 的乾淨 Git archive 建置，核對 **2,744 Git blobs／mode、17 個全新 API／bot runtime 檔**，來源及 runtime 共50,018,002 bytes。各 workspace 綁定指向該隔離來源，依賴沿用固定 provider、Node v22.22.3及其摘要；未建置前端或正式版本包。建置時 HEAD 僅另有文件提交，應用來源與候選相同，沒有封存任意 HEAD 或未提交工作目錄。

使用空的隔離schema19資料庫遷移後，對照固定正式來源的原 HTTP options：**239／245、6 缺失、0 選項偏差**；缺少 personal、settlement、finance 各 inspect／retry。這是固定候選的註冊metadata預檢，HTTP請求0、外部呼叫0、資料庫不變，未用線上副本，不能證明功能或正式待辦的保全。

來源／runtime **2,761檔**全部實際還原，核對全部內容、必要mode／目錄權限及獨立inode；原tar/gzip完整bytes／SHA／mode亦重建核對後，立即退役展開副本與重複原包。來源退役子階段全專案配置區塊淨減 **53,772,288 bytes（約51.3 MiB）**；4份終止報告另透明壓縮，原路徑／內容／metadata保持，淨減815,104bytes。新增唯一證據、引用、文件及私人索引另計，不把兩步減量當成整輪淨回收。結束約 **3.39 GiB／2.53 GiB artifacts／0快取**。

私人固定來源checkpoint、metadata預檢、實際還原／退役及摘要seal均保留。來源使用前依 `legacy-participants-fixed-source-v1-archive.packed.json` 按需還原，驗證後再退役；目的為此固定候選的未完成正式版對照，新候選取代或完整驗收完成後另核對退役條件。建置、metadata及退役成功runner分別為 `bounded-stage-bnn2ghny`、`bounded-stage-5ypcmbxz`、`bounded-stage-mlesoh7t`，報告壓縮為 `bounded-stage-d6_xpvwu`。不能因「驗收」名稱永久保留所有歷史payload。

## 尚未完成的發布條件

此候選已完成乾淨固定 SHA 建置，但尚未取得新一致性清理副本或完成固定正式 `4563395fff44e62e88a6292f73377dd904b68328` 的逐項直接對照及該副本實際還原退役。邀請候選 32f93df 的136,773觀測與237／245盤點只屬前一版本，不能移作本候選驗收。

personal、settlement、finance inspect／retry，以及完整 browser／登入／PIN／QQ、B01–B15、待送／重試／不確定投遞交接、實際版本組合、checkpoint、遷移／切換／回退含後續寫入及最新完整回歸仍須完成。正式 schema20 startup 守衛保持，演練 bootstrap 不等於正式啟動能力。`fullOriginalAcceptanceComplete:false`、`releaseEligible:false`；依[原群單群一致性驗收](multi-group-single-group-parity.md)繼續驗證。
