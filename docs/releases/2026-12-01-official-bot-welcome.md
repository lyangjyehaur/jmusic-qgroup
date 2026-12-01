# 官方 bot 新人歡迎消息發布

本次發布範圍為 `both`：網站後台新增每群歡迎開關、歡迎文字與是否提及新人，正式 TypeScript bot 及保留的 Python bot 新增官方 `GROUP_MEMBER_ADD` 事件處理。server2 於 2026-12-01 12:09（Asia/Taipei）完成 web、前端與 bot 切換，12:20 啟用正式群歡迎設定；schema 18 沒有遷移。

## 行為與相容性

- 只有全域 bot 實際發送、指定群已啟用歡迎且通過群政策、授權、勿擾與發送間隔檢查時才會送出；既有群預設關閉歡迎。
- 歡迎文字由管理後台設定，可選擇以官方 mention markup 提及新人。事件在記憶體中保留一小時去重；成員 OpenID 不寫入業務資料庫或診斷日誌。
- 模擬模式只記錄模擬結果，不向 QQ 發送。授權拒絕沿用既有群組封鎖紀錄；設定變更在實際發送前再次檢查。
- schema、outbox 格式、既有通知、指令、按鈕回呼、限流、勿擾、群設定及網站深連結保持相容。新版 web 與 bot 成套發布，沒有啟動第二個投遞者。
- 正式設定 revision 7 只對兩個已配置群中的唯一廣播群開啟歡迎；另一群保持關閉。文字為「歡迎加入本群。」，並提及新成員；bot 已回報載入 revision 7。

## 來源與產物

功能提交 `c7f9d98` 與生成資產提交 `5bd8211` 已整合到 main。正式來源完整 SHA 為 `5bd82112408e3404cf495799430ea5b76c76d4fd`，tree `3b55231bce2f433824fb8e9d14825ba3faac34c9`；git.dan.tw 與 GitHub main 均核對一致，乾淨工作目錄的 `deploy/check_release_source.py` 通過後才從該提交封存建置。

| 項目 | 發布前 | 發布後 |
| --- | --- | --- |
| web API | `8e8913ad00713c9e6e66404aa10bce91ba9fc359`／`sha256:0a22801facb3ebfcba03d166a0b00f3aaf0b0f80447e86c236b4691fbacf9da8` | `5bd82112408e3404cf495799430ea5b76c76d4fd`／`sha256:dcea2dee3acf0c2cd6fe1cae36be9ed78b7f2cdba5d13db45f7b5316b6a252e1` |
| 官方 bot | `0a81e69669da573eea4f9a14164cd4cb4ae1f3f3`／`sha256:29301e6ae7d2a46e86177c2432f6aa567411616b964540f0a823e2add98d3a1c` | 同上新版來源與映像 |
| 獨立前端 | `8e8913ad…-029155d3e09ccf58` | `5bd82112408e3404cf495799430ea5b76c76d4fd-b468ba320937d91f` |

正式映像為 linux/amd64、非 root `qgroupsvc`，來源標籤與映像內版本均為核准 SHA。映像 tar SHA-256 為 `4c3e1ea3c3173e414294fbabcafbf8e78972965e1b59019193c6741d8d9d6a58`。前端 archive SHA-256 為 `51cd67da1989243858f9b53a39e9524c07b3b9c5a3a446712ea36d68ae4926a6`，manifest SHA-256 為 `b468ba320937d91f3ec36ecafb2457b85a8822a780283866eb1b02fd0502ebfa`，build ID 為 `6f702551349d39e13e972d18c12e8c09702f4a025fe320a44897224056b83b63`。

## 發布前驗證

- `npm run build` 與 `npm run build:rebuild` 通過，包含 strict TypeScript、HTTP 契約檢查及正式 bundle 建置。
- 新人事件、政策、後台契約與既有 bot 路由的 Vitest 57 項通過；Python bot 群組／協議／指令 78 項及設定／後台 6 項通過。
- 完整 bot 套件首次批次結果為 139 項通過、4 個在本機資源競爭下固定逾時；四個案例逐項重跑均通過，沒有放寬業務斷言。
- 待發布映像以無網路容器讀取 2026-12-01 擷取並清理的正式一致性副本：26 場活動、146 筆參加者、67 個使用者前後不變，只呼叫一次模擬發送，產生新人 mention，成員 OpenID 未落庫，SQLite 完整性為 `ok`。副本已清除憑證、待送工作並停用外部投遞。
- 此驗證與單元測試均沒有向真實 QQ 群發送，也沒有製造真人入群事件。

## 正式切換與驗證

發布鎖內先核對傳輸摘要、映像 Config／RootFS、來源、架構與非 root 使用者，完成切換前備份，再先停舊 bot、確認沒有 `sending` outbox，之後停止舊 web。第一次啟動新版 web 時，API 正確拒絕仍指向舊 API commit 的前端並顯示 unhealthy；bot 保持停止，沒有新舊投遞者並行。隨即在兩服務停止狀態用核准工具驗證並切換完整前端包，再啟動 web。新版 web 於 12:09:08 啟動並通過健康與版本檢查，bot 於 12:09:38 啟動。

截至 12:14 的正式驗證：

- 公開 `/api/v2/version`、`/frontend-version.json` 均回報核准 SHA，前端 build ID 正確；web 與 bot healthy、restart count 0。
- 新 bot 啟動後取得 gateway READY、7 次 heartbeat ACK、53 次通知 poll，沒有 error／fatal 日誌。獨立 owner SQLite 排他鎖有效，只有一個正式 bot 容器運行。
- schema 18 不變，SQLite 完整性 `ok`、外鍵錯誤 0。bot 設定先在切換期間保持 revision 6，之後經正式管理 API 保存 revision 7，只變更歡迎文字、mention 與正式廣播群的歡迎開關；outbox 保持 pending 11、sent 186、skipped 12，沒有 `sending` 工作，未修改或重播既有工作。
- 發布前備份為 `/var/backups/qgroup-unified/kanban-20261201-040710-796078.complete.json`，marker SHA-256 `fae538dfc19bde7bed4523328caf9b5dc7d0cbf6233088676b93ca088d5a8a80`；發布後為 `/var/backups/qgroup-unified/kanban-20261201-041105-210206.complete.json`，marker SHA-256 `936e978d694b43ff8f769a2397368f1032727f70e3b756f92030bec49af4be00`。兩份刪除權威與 checkpoint 摘要一致，備份 timer active。
- 正式歡迎設定套用後再完成 `/var/backups/qgroup-unified/kanban-20261201-042119-180702.complete.json`，marker SHA-256 `5032323fb1ef81eaddb0d941cca84f79a451f406975d8408e0fdca4b527ad1c5`；刪除權威與 checkpoint 摘要仍與切換前一致。
- 實際版本組合、前後服務、前端、備份、回退目標及驗證結果已寫入 `/opt/qgroup/release-manifest.json`；私人產物保留於 `/opt/qgroup-releases/bot-welcome-20261201-5bd8211`。

功能與正式群設定均已在線等待官方新人事件。尚未發生可供本輪驗收的真人入群，因此不宣稱真實 QQ 歡迎消息已投遞成功。

## 回退

如需回退，先取得部署鎖、完成新備份並停止 bot，再將 web 恢復為 `sha256:0a22801facb3ebfcba03d166a0b00f3aaf0b0f80447e86c236b4691fbacf9da8`、bot 恢復為 `sha256:29301e6ae7d2a46e86177c2432f6aa567411616b964540f0a823e2add98d3a1c`，前端切回 `releases/8e8913ad00713c9e6e66404aa10bce91ba9fc359-029155d3e09ccf58`。先啟動 web 並驗證，再啟動唯一 bot，要求新的健康、ACK 與 poll。schema 沒有變更，不回退或覆蓋正式資料庫、刪除權威或 checkpoint。
