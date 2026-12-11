# 原群無感切換：2026-12-11 驗證進度

全部原群操作一致才可正式切換；任何偏差或未驗證項目仍阻擋發布。依[原群单群一致性驗收](multi-group-single-group-parity.md)執行，不能用單元測試或入口盤點取代逐項對照。

## 磁碟清理

發布範圍 `none`。嚴格空間規則與按需還原方式已寫入 [AGENTS.md](../AGENTS.md)，新增三個 maintenance 工具；Vitest 停用持久模組快取，不變更測試期限與斷言。

相同配置區塊盤點的專案與 Codex 工作樹為 **19.461 → 9.059 GiB**，減少 **10.403 GiB**。另有未變更的 WorkBuddy 工作樹 0.333 GiB；全部登記工作樹 9.383 GiB、artifacts 7.602 GiB、快取 0、磁碟可用 12.123 GiB，預算檢查通過。配置區塊差額不等於 APFS 實際釋放量。

移除可重建快取、未使用的重複依賴與下載種子；不可變產物逐檔去重／壓縮。29 份舊來源以完整 bytes／mode／links 封存；33 份歷史 Docker 包保留精確解壓 tar，原 gzip 外包裝只保留來源摘要。正式原生壓縮包與必要回退包保留。

獨立核對 v33 全部 **20,970** 筆證據、29 份來源封存、33 份 Docker tar 還原、最新 2,697 Git blobs／17 份原生產物及原 117 檔資料副本。私人清理紀錄位於 `artifacts/private/disk-cleanup-20261211-v1`，不提交資料或測試身份。

## 圈子 worker 來源審查

本階段發布範圍 `none`，只更新審查摘要。運行來源仍為 `fa18ded044396ce34ef0761ff0c92c7c678a9c47`；圈子實作變更的整體影響仍按 `both` 驗收。

原 HTTP／browser 檢查失敗源於兩個過期摘要：`apps/api/src/music-circle-task.ts` 與 `packages/contracts/package.json`。實際修改只是匯入既有圈子 subpath、改為 type-only domain root import，以及在隔離 worker 中封裝相同 Zod；演算法、身份驗證、空環境、資源限制與原五秒期限不變。核對原／指定群兩條圈子路由及既有 contract／domain re-export 後更新兩筆摘要，沒有略過來源漂移檢查。

全部 **342** 個來源摘要相符，operation 描述與邊界綁定不變。重新生成後 **HTTP／browser 產物 bytes 不變**；**451 HTTP 契約／227 瀏覽器綁定**檢查通過。`permissionBindingsComplete:false`、`openapiComplete:false` 保持。原失敗 log 與新的來源審查／生成／檢查紀錄均保留於私人一致性目錄。

## 尚未完成

報名預覽／提交與切換前 token、三個 invitation／claim／delegation preview、23 個 legacy check／inspect／retry、真實 checkpoint 規則、瀏覽器快取草稿／OAuth／PIN、完整 B01–B15 與投遞交接、最新完整回歸、實際 web／bot 版本組合、migration／cutover／rollback 含後續寫入，以及最終最新清理副本均須完成。metadata options 的 219／245、26 缺失不是功能驗收結果。

目前未推送、合入 main、部署、正式寫入或真 QQ 投遞。schema 20 startup guard、`releaseEligible:false` 與 active goal 保持；磁碟清理完成不代表無感切換已達標。
