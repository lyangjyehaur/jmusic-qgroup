# Beta 登入、活動管理與成分互動整合

發布範圍 **web（frontend、api）**，於 **2026-12-20 10:26:16（Asia/Taipei）**切換，2026-12-20 10:28:23 完成正式驗證。API 與前端都使用已合入並雙推 main 的固定來源 `abf8daa84c54beb37512c681cca8336fa17b61c7`；部署工具沿用已核對 Git bytes 的 `b6e390e5838a7a843e34a0c63e19711cbfc3798f`。bot 保持原版本、PID、憑證及設定。

Beta 新增登入、歡迎與訪問攔截、我發起的活動與草稿、編輯及取消，並可在活動詳情快捷修改標題、時間、地點及說明。成分直接在既有參加者彈窗內對照「我／對方」的喜好程度，保存後返回原活動與彈窗，保留 query、hash 及焦點。沿用 React、Base UI、Beta 共用元件與動效，新舊版本並行；沒有新增低頻管理頁或額外完整成分頁，音樂、番劇、遊戲仍是平級延伸。

| 服務 | 完整來源 commit | manifest SHA256 | 實際狀態 |
| --- | --- | --- | --- |
| frontend | `abf8daa84c54beb37512c681cca8336fa17b61c7` | `d7422528ea57190110ded0275c1d2f2253721bfcd140b362c38e903c9b07dfbb` | API pin `abf8daa84c54beb37512c681cca8336fa17b61c7`；PWA build ID `89cef03ae2856533db765d4715f758b414a0bcb9e581d518106fae510a77e2df` |
| API | `abf8daa84c54beb37512c681cca8336fa17b61c7` | `72b5e17af7ae1400588b3e3a61102bb3fa438823a6d77100e8d518fbfc643804` | PID 3695346，active/running，restart 0 |
| bot | `867e40008afbc4817bcfc62d06fa68cc080d096e` | `59a4c7d99a37f88c2f4c0d58605709042304646534af743912c3e524c30da0c3` | PID 1391792，保持，healthy，restart 0 |

API 包 `/opt/qgroup-native/releases/web-abf8daa84c54beb37512c681cca8336fa17b61c7-72b5e17af7ae1400`；前端包 `/opt/qgroup-frontend/releases/abf8daa84c54beb37512c681cca8336fa17b61c7-d7422528ea571901`。Node 固定 v22.22.3，API／bot 實際 exe、cwd、current、完整檔案摘要與權限、manifest／版本及健康核對通過。公開 HTTPS 與本機 health、API／frontend 版本及 PWA build ID 相符；首頁、原版活動、Beta 活動、登入、歡迎和草稿 shell 通過，15 份 Beta JS／CSS 的公開回應 bytes 與固定 manifest 相同。匿名活動、音樂、本人音樂及兩個原版 API 仍為 403 `GROUP_ACCESS_REQUIRED`。

與切換前 API `8931990f72714353c3c3a30d6a4fa91dc0f57db7` 比較，唯一執行差異是本人活動列表新增選填 `isOrganizer`；schema 21、活動集合／排序／分頁、寫入端點、outbox、domain／database 與 bot 來源保持。只重啟 web；bot PID、原憑證／設定保持，web 僅替換兩個 managed 版本欄位，其他配置保持。既有已送／略過 outbox 終態及設定摘要保持；沒有覆蓋業務資料，也沒有正式業務寫入或 QQ 測試投遞。

發布前 328 個單元案例、22 份規格共 205 個瀏覽器案例、完整建置與編譯 smoke 通過。2026-12-20 09:23:04 的清理一致性副本含 48 場活動、273 筆參加資料及 89 個帳號，六組效果驗收通過；固定前端包另外驗證 320px 深淺色、成分彈窗、query／hash、關閉焦點、業務表保持及零外部投遞。實際成分門檻仍攔截未填成分帳號；保存後返回由隔離規格覆蓋，實際副本另核對已有成分帳號。詳細範圍及限制見[整合驗收](../beta-integration-development.md)。

固定 API／前端包從核准 Git archive 在 server4 建置。正式 716 份前端檔案與已驗收產物 bytes 相同；API 三份 bundle bytes 相同，start bundle 僅差兩行 opencc 依賴路徑註解。原 wrapper 收尾失敗、原 SHA 比較差異及 Python 3.9 解包介面失敗均保留，逐項核對／修正驗證腳本後通過，沒有重建或替換固定發布包。正式 API 先安裝至新版本目錄再由工具 verify／activate，避免暫存與安裝重複複製；傳輸／展開高峰 374,509,568 bytes，低於 512 MiB，傳輸原包於 server4 保留。

切換前後成套備份核對 SQLite、圖片、獨立刪除權威及固定檢查點：

- 切換前 marker：`/var/backups/qgroup-unified/kanban-20261220-022614-520932.complete.json`。
- 切換後 marker：`/var/backups/qgroup-unified/kanban-20261220-022638-092399.complete.json`。
- 保全與回退入口：`/opt/qgroup-releases/beta-integration-abf8daa84c54`，含原環境及切換前後 manifest；回退目標為 API `8931990f72714353c3c3a30d6a4fa91dc0f57db7`、前端 `76c64efe65c802bee9cf9c54475c72f2adcd78dd`、原 bot `867e40008afbc4817bcfc62d06fa68cc080d096e`。

回退使用已保存工具的 `native_deploy.py rollback --preservation-directory /opt/qgroup-releases/beta-integration-abf8daa84c54`，先核對目前 schema 與固定包。只回退本輪 API／前端版本組合，不覆蓋發布後業務資料、待送工作或最新刪除權威。

私人索引 `artifacts/private/beta-integration-20261220/deploy` 保存來源／工具摘要、預檢、固定包傳輸、切換、兩份備份、正式驗證、清理與文件同步引用。5098 本機預覽繼續沿用使用者原資料庫；正式部署沒有覆蓋本機修改。文件同步範圍 `none`，不再部署或重啟服務。
