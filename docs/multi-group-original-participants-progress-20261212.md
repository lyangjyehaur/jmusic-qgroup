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

## 尚未完成的發布條件

此候選尚未完成乾淨固定 SHA 建置、新一致性清理副本、固定正式 `4563395fff44e62e88a6292f73377dd904b68328` 的逐項直接對照、入口 options 重盤點及來源／副本實際還原退役。邀請候選 32f93df 的136,773觀測與237／245盤點只屬前一版本，不能移作本候選驗收。

personal、settlement、finance inspect／retry，以及完整 browser／登入／PIN／QQ、B01–B15、待送／重試／不確定投遞交接、實際版本組合、checkpoint、遷移／切換／回退含後續寫入及最新完整回歸仍須完成。正式 schema20 startup 守衛保持，演練 bootstrap 不等於正式啟動能力。`fullOriginalAcceptanceComplete:false`、`releaseEligible:false`；依[原群單群一致性驗收](multi-group-single-group-parity.md)繼續驗證。
