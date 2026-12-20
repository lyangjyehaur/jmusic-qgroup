# 未放行帳號名單發布

發布範圍 **web（API、frontend）**。2026-12-20 16:34:58（Asia/Taipei）切換，16:36:00 完成正式唯讀核對。API 與前端來源為已合入並同步兩邊 main 的固定提交 `e81da5c9845dc4dc88f65ce2136f5606df91125b`；工具保持 `b6e390e5838a7a843e34a0c63e19711cbfc3798f`。bot 版本、PID、憑證與設定保持。

管理後台 → 准入名單 → 未放行，列出已有網站帳號但沒有有效資格的人員。原因包括未綁定 QQ、群資格待確認、已退群、QQ 身份待核對及已拉黑；拉黑優先，申請關閉的帳號排除。支援搜尋、每頁 20 筆、刷新及原帳號管理入口，無網站帳號者不列入。讀取觀測資料失敗不會把所有帳號判為未放行；bot 離線顯示核對暫停，仍可讀取已保存的判定。沒有新增人工放行或資格寫入，原已放行／已拉黑列表保持；詳見[功能說明](../admin-unadmitted-accounts.md)。

| 服務 | 完整來源 commit | manifest SHA256 | 實際狀態 |
| --- | --- | --- | --- |
| API | `e81da5c9845dc4dc88f65ce2136f5606df91125b` | `7751b1c2881ba2b84f90188830290cd97705df794730d74e3119707ad9f48edf` | PID 3829473，active/running，restart 0 |
| frontend | `e81da5c9845dc4dc88f65ce2136f5606df91125b` | `94ad8b5d8dbd4dd55f33a6f7a3e8935bdbea54f5462c3f67b57b692ff50d07cb` | API pin 同上；PWA build ID `9b0fef93fa3a9567ee6e91748ecedef0aee9b6fcf3efcc507837b9c4e7f8811a` |
| bot | `867e40008afbc4817bcfc62d06fa68cc080d096e` | `59a4c7d99a37f88c2f4c0d58605709042304646534af743912c3e524c30da0c3` | PID 1391792，保持，healthy，restart 0 |

API 包 `/opt/qgroup-native/releases/web-e81da5c9845dc4dc88f65ce2136f5606df91125b-7751b1c2881ba2b8`；前端包 `/opt/qgroup-frontend/releases/e81da5c9845dc4dc88f65ce2136f5606df91125b-94ad8b5d8dbd4dd5`。固定 Node v22.22.3，manifest、完整檔案摘要／權限、實際 exe／cwd／current 與健康核對通過。公開 HTTPS 與本機版本、PWA build ID 相符；原活動、Beta、登入、草稿與管理 shell 通過，三份管理 JS 的公開 bytes 與固定 manifest 相符。匿名活動、成分及原 API 保持 403 `GROUP_ACCESS_REQUIRED`。

70 項相關單元、23 項瀏覽器案例及完整建置／TypeScript／HTTP 與 browser generation checks 通過。2026-12-20 15:38:43 的最新正式一致性副本含 89 個帳號、49 場活動、275 筆報名；清除憑證／待送工作並停用外部投遞，在本機逐帳號核對理由、分頁與原兩份列表，搜尋、刷新、320px／390px 及桌面通過。固定前端發布包再用同一副本與 assertions 驗證通過。相關 bot 成員觀測案例通過；本輪只增加管理查詢欄位與名單，不修改 schema 21、outbox、domain、bot、群設定或原放行規則。沒有正式業務寫入測試或 QQ 測試投遞。

固定 Git archive 在 server4 建置，完整 archive 成員 bytes／權限／連結與原產物核對通過（API 4918、frontend 717 個 regular files）。API／frontend 建置峰值分別 446.45／386.10 MiB，正式 API 傳輸及安裝峰值 374,505,472 bytes；未在正式機建置。原 generation／source review／文案生成失敗紀錄保留，修正後重驗通過，未改寫原結果。

切換前後成套備份完整摘要核對 SQLite、圖片、刪除權威與檢查點。schema、設定及既有 outbox 終態保持，web 僅替換 managed 版本欄位，其他憑證與配置保持。

- 切換前 marker：`/var/backups/qgroup-unified/kanban-20261220-083455-187813.complete.json`。
- 切換後 marker：`/var/backups/qgroup-unified/kanban-20261220-083520-454390.complete.json`。
- 保全入口：`/opt/qgroup-releases/unadmitted-accounts-e81da5c9845d`，保留原配置、前後 manifest 與驗證紀錄。

回退目標是已保存的 API／frontend `abf8daa84c54beb37512c681cca8336fa17b61c7` 搭配原 bot `867e40008afbc4817bcfc62d06fa68cc080d096e`。使用固定工具 `native_deploy.py rollback --preservation-directory /opt/qgroup-releases/unadmitted-accounts-e81da5c9845d`，先核對目前 schema 與固定包；只回退程式組合，不覆蓋發布後業務資料、待送工作或最新刪除權威。

私人索引 `artifacts/private/unadmitted-accounts-20261220/stage-index.json` 保存來源、原成功／失敗、資料擷取、固定包、驗收、傳輸、發布、正式核對及清理引用。文件同步範圍 `none`，不再次部署或重啟服務。
