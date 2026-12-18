# 准入攔截狀態自動恢復

發布範圍 `web`（frontend）。於 2026-12-18 14:49:36（Asia/Taipei）切換，2026-12-18 14:51:18 完成公開 HTTPS、固定前端 manifest 與兩個原生服務核對。功能提交先合入並同步兩個遠端 main，通過來源檢查後以乾淨 Git archive 建置；部署工具來源 `de164f7e892df9c1932ecb89c9a445020d1bf6e3`。

API 暫時拒絕存取後，前端會立即重新核對資格；即使成功結果與快取內容完全相同，也會解除本次攔截。失敗的核對保留攔截與重試入口，503 顯示「暫時無法核對群組資格」。已取消請求及舊帳號 scope 的回應不再攔截目前帳號。原 API 拒絕與寫入操作結果保持，不自動重送業務命令。真正未放行、退群、拉黑及成分限制保持。

| 服務 | 完整來源 commit | manifest SHA256 | 運行狀態 |
| --- | --- | --- | --- |
| frontend | `76c64efe65c802bee9cf9c54475c72f2adcd78dd` | `a092806deec0843b0a6d59bb647c318c4a3fa1e289af439c02f995a173542d1b` | 靜態包；build ID `2610f8765b8243d7a5c7f9af9a8c6c5fb65b3783faf8fea178668d4b9ce9c588` |
| API | `8931990f72714353c3c3a30d6a4fa91dc0f57db7` | `57cb5ec56d9eb483d1a25536bfa70bf9830402509c432805a435722c8b70e094` | PID 1874344，保持 |
| bot | `867e40008afbc4817bcfc62d06fa68cc080d096e` | `59a4c7d99a37f88c2f4c0d58605709042304646534af743912c3e524c30da0c3` | PID 1391792，保持 |

前端 API pin 為 `8931990f72714353c3c3a30d6a4fa91dc0f57db7`，版本包 `/opt/qgroup-frontend/releases/76c64efe65c802bee9cf9c54475c72f2adcd78dd-a092806deec0843b`。完整 native manifest、固定 Node v22.22.3、實際 exe／cwd／current 及憑證摘要核對通過；schema 21、outbox、設定、依賴與後端輸入保持。公開前端版本、PWA build ID 與兩個含攔截程式的 JavaScript 資源摘要核對通過，匿名活動及成分入口仍返回 403。

62 項相關單元測試、16 項瀏覽器回歸、TypeScript 與生成檢查通過。三個新增案例在原版重現失敗；外層 session 錯誤頁的中間失敗亦保留，修正後全部通過。實際固定包使用 2026-12-18 14:41:06 的最新一致性副本（89 帳號、48 活動、257 報名），清除憑證與待送工作、停用外部投遞。連續三次相同 session 自動恢復、失敗後手動核對、原路徑保留、舊帳號回應過濾、訪客／未放行／拉黑及成分 API 限制通過；手機版無溢出。沒有正式業務寫入測試或 QQ 測試投遞。

首次建置因單階段新增超過 512 MiB 中止，原結果、log 與暫存 manifest 保留；逐檔核對 Git 來源後退役來源與未完成依賴，共用已下載內容及固定 Node compiler headers 重建。重試新增量高峰 392.52 MiB、下載快取高峰 95.89 MiB，通過原上限；結束退役下載與 headers。兩次擷取預檢分別因資料庫及觀測庫超出當輪預留而停止，原失敗保留；改用有 4 MiB 傳輸上限的串流壓縮，在 24 MiB 階段內完成最新副本，不刪業務資料以通過預檢。

私人索引 `artifacts/private/group-access-recovery-20261218/stage-index.json` 保存完整來源、原成功／失敗、固定 manifest、資料副本與發布核對引用。資料副本壓縮包保留；結束的測試資料按 fixture 引用兩次完整還原核對 bytes、metadata 及獨立可寫 inode 後退役展開樹。初次 pack 的實際還原核對順序已另記更正，原 pack 引用與測試結果保持。重複測試前端、builder／staging payload 及完成的工作樹經用途、程序、Git 與依賴引用核對後退役；目前及必要回退版本保持。

回退使用已保存的前端 `b748704d2ffea4631b2d561a1d15f79f886ba3d3`、manifest `8b66e31ddae75de32a9a7a8264d8a649a726b9904185bc4fda2dafcbc54ef324`，API pin 仍為 `8931990f72714353c3c3a30d6a4fa91dc0f57db7`；由固定工具重新 verify／activate 原包，保留 API、bot 和業務資料。原包 `/opt/qgroup-frontend/releases/b748704d2ffea4631b2d561a1d15f79f886ba3d3-8b66e31ddae75de3` 及切換前 metadata 保存在 `/opt/qgroup-releases/group-access-recovery-76c64efe65c8`。bot 離線期間的資格核對暫停及漏收退群限制沿用既有政策，本次沒有修改群資格權威。
