# 看板存取文案統一

發布範圍 `web`（API + frontend）。目前網站可見的准入、拉黑與帳號管理文案統一使用「看板」；移除「確認後資格會長期保存，退群時收回。」。兩條 API 錯誤及生成的簡繁顯示同步更新。QQ 官方指令面板術語、程式註解及歷史紀錄保持。

於 2026-12-16 12:33:41（Asia/Taipei）切換；完整唯讀核對 2026-12-16 12:35:21、公開 HTTPS 2026-12-16 12:40:15 通過。來源先合入 main 並核對兩個遠端 SHA，再以乾淨固定 Git archive 建置。部署工具來源 `de164f7e892df9c1932ecb89c9a445020d1bf6e3`。

| 產物 | 完整來源 commit | manifest SHA256 | 程序 |
| --- | --- | --- | --- |
| API | `4ac40c3d8f46c2b1f2973d8f585128ae2bc7cca2` | `250b0418073cea8bf39a988895462ecad7a2123c118707bfc030f5f7b73fc842` | PID 1669500 |
| frontend | `4ac40c3d8f46c2b1f2973d8f585128ae2bc7cca2`；API pin 同 SHA | `fc24cca13814ea716b1c5097b9386c8027f4982c1b51068617ed692cc5cfe33d` | 靜態包 |
| bot | `867e40008afbc4817bcfc62d06fa68cc080d096e` | `59a4c7d99a37f88c2f4c0d58605709042304646534af743912c3e524c30da0c3` | PID 1391792，保持 |

前端 build ID `0e6fc5c5c974fbf94b7e100405879e32bd3067c1392b9cfed53ec41a2677421c`，版本包 `/opt/qgroup-frontend/releases/4ac40c3d8f46c2b1f2973d8f585128ae2bc7cca2-fc24cca13814ea71`；API 版本包 `/opt/qgroup-native/releases/web-4ac40c3d8f46c2b1f2973d8f585128ae2bc7cca2-250b0418073cea8b`。固定 Node v22.22.3、schema 21、完整 manifest／檔案摘要／exe／cwd／current、健康及唯一 bot 投遞者核對通過。權限、群准入長期保存、schema、outbox、設定與依賴沒有變動。

12 項瀏覽器回歸、34 項准入／拉黑 API、26 項 HTTP 存取／契約／OpenAPI 測試通過；TypeScript、生成檢查及前端建置通過。首次前端建置因兩條 API 文案改動後的來源摘要未同步失敗，原 SSH 中斷與遠端失敗結果保全；逐檔確認只有文案變動後更新兩個摘要。額外測試的路徑準備錯誤及舊 mock 缺少 Fastify 請求 URL 的失敗也保留；僅補測試 URL，重驗通過。沒有修改安全程式。

另一次 npm 下載連線重設失敗已保全；相同固定來源共用已下載快取重試成功，原始 npm logs 保持，成功後退役下載快取。失敗編譯暫存壓縮後兩次獨立還原核對，仍計入快取預算。

候選與正在運行 API 包的 9 個 bot 編譯檔核對，4 個檔案僅有四條已核對的簡繁錯誤顯示差異，其餘編譯 bytes、資料庫程式與 production 依賴版本一致。bot 沿用原固定包，沒有重啟。公開檢查器首次 Unicode 解碼及分包正向斷言的失敗保全；修正檢查器後，已安裝包的全部 284 個 JavaScript 文案掃描及三個公開 chunk 的固定檔案摘要核對通過，帳號編輯文案在實際共用 chunk 中確認。

實際前端包以 2026-12-16 11:45:27 的正式一致性副本隔離驗收（87 帳號、44 活動、237 報名），清除憑證與待送工作，停用外部投遞。訪客／未確認／已放行／拉黑、任意群消息引導、單一登出、原返回位置、API 看板文案與桌面／手機驗收通過。公開受保護入口仍拒絕匿名訪問，原事件摘要、實測 ADD／REMOVE 與群事件配對備份核對通過。沒有正式寫入測試或 QQ 測試投遞。

私人索引 `artifacts/private/kanban-access-copy-20261216/stage-index.json` 保存固定來源、原成功／失敗、manifest、資料摘要與發布核對。重複 builder／staging 與已結束測試資料經程序與引用核對後退役；本機 checkout 於本階段結束時按相同規則退役；唯一資料兩次獨立還原通過。第一候選未部署，執行 payload 已退役，保留 SHA／manifest／原結果，原 gzip 不再本機還原。

回退保留 API `b9550a0ff83fd41352ee552f7a006126d76fae2b`（manifest `9dbd29c268fec0e3e262eefdb1929c1cf49480bdf81d0d7fd193d2ee600a83f8`）及 frontend `e2e9facbaf0e9dda2876f26b3cd2143cefa5ca67`（manifest `d5288f0285fd720ca324f8c434502faea19af8443382e81811e0d758a1702206`，API pin b9550a0…），bot 保持原版本。使用固定工具 `native_deploy.py rollback --preservation-directory /opt/qgroup-releases/kanban-access-copy-4ac40c3d8f46`，先核對固定版本與資料相容性；不覆蓋業務資料、待送工作或最新刪除權威。完整名單 API 與離線漏收退群的限制沿用既有紀錄。
