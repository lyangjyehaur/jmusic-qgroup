# QQ 群名同步資格與地點尾綴

本次發布範圍為 `both`：更新 server2 網站公開 API 與群名刷新投影，再更新 server5 獨立群名提醒服務；正式 TypeScript bot、QQ runtime、schema、outbox 與前端功能均未修改。server2 於 2026-12-01 03:32:37、server5 於 03:35:29（Asia/Taipei）完成切換，測試群先單獨讀回通過後才恢復正式群。

## 核准規則

- 只計入公開、已發布、勾選 QQ 群同步且未取消、結束、刪除或歸檔的活動。優先順序為進行中、今天、明天、後天，只顯示最高優先層級。
- 單場進行中使用 `｜进行中@地點`，放不下時改為 `｜活动进行中`。單場今天／明天使用 `｜今14:00@地點`／`｜明14:00@地點`，放不下時改為 `｜今14:00有活动`／`｜明14:00有活动`。
- 同層級多場顯示實際場數；今天／明天另顯示最早開始時間，例如 `｜今2场·14:00起`。只有所有活動套用私人簡稱後地點完全相同，才嘗試追加同一地點。
- 後天固定使用 `｜后天有活动`。時間一律為 `HH:MM`，包括 `00:00`。
- 固定群名不截斷；地點先做完整值簡稱對應，完整群名超過 `max_name_chars` 就整段省略地點，不截斷、不加省略號。未有安全簡稱時，含 `@` 或 `｜` 的地點不拼入群名。
- 初始上限使用保守的 20 字，私人簡稱加入 `华宇广场麦颂` → `华宇麦颂`；不自行替其他地點創造簡稱。

## 契約與切換順序

公開活動 API 增加布林 `bot_enabled`。新版提醒服務拒絕缺少此布林值的舊快照，保留現名並報錯，不會把提醒誤清空。因此先發布 server2 API、確認實際回傳布林值，再發布 server5。網站刷新指紋只觀察已勾選同步的公開活動，並包含地點；切換同步、修改入選活動地點或其他既有時間／狀態欄位會喚醒提醒服務，未勾選活動的其他修改不觸發。

沒有 schema 或 outbox 變更。新版網站仍與現行官方 bot `0a81e69669da573eea4f9a14164cd4cb4ae1f3f3` 相容；官方 bot 不重建、不重啟。server5 先保留正式群停用，只在已授權測試群讀回 20 字、`@` 與實際改名結果，通過後才恢復正式群。

## 發布前驗證

- Python 群名／webhook 35 項與公開 API 14 項通過；Python 語法檢查通過。
- TypeScript 嚴格型別檢查通過；群名 webhook、真實 Python 接收迴圈、公開 API 契約與 HTTP 存取邊界相關測試通過。
- 官方 bot 的 API、outbox、縮寫、dispatch、gateway、ownership、回覆、執行期及觀測等 202 項隔離測試通過，沒有連接正式 QQ 投遞端。
- HTTP 契約生成檢查通過：233 個操作均有來源、路徑、查詢、成功回應及人工邊界覆核。三個既有回歸測試仍把操作總數固定為舊值 218／105，與目前 233／113 的實際生成結果不符；本次不擴張範圍修改該既有斷言，也不宣稱完整測試套件全綠。
- 2026-12-01 03:17:33（Asia/Taipei）從正式 SQLite 唯讀交易擷取 26 場活動的最小一致性投影，只保留群名判斷欄位，置於版控外 0600 私人檔案。依公開 API 語意預覽，目前入選的是今天 14:00、`华宇广场麦颂` 的一場同步活動；預期測試群為 `飯糰、KK、蛋｜今14:00@华宇麦颂`（19 字），正式群為 `雾都日音约K｜今14:00@华宇麦颂`（18 字）。

## 來源與實際版本

功能提交 `8e8913ad00713c9e6e66404aa10bce91ba9fc359`、tree `db76a3397bb2fc962628cbc2b98588d653a80e23` 先快進整合並推送到 git.dan.tw 與 GitHub 的 `main`，兩邊完整 SHA 核對一致。乾淨工作目錄通過 `deploy/check_release_source.py`，只從該提交的 archive 建置 linux/amd64 映像、獨立前端版本綁定與 server5 Python 封包。

| 服務 | 發布前來源／產物 | 發布後來源／產物 |
| --- | --- | --- |
| server2 web API | `3abf036e651b455880853ad9792fb3c18ab40b2d`／`sha256:20051cce0b70d52e91c79679246e693a54c850432df70e7d7b68e8a1cb696610` | `8e8913ad00713c9e6e66404aa10bce91ba9fc359`／`sha256:0a22801facb3ebfcba03d166a0b00f3aaf0b0f80447e86c236b4691fbacf9da8` |
| server2 官方 bot | `0a81e69669da573eea4f9a14164cd4cb4ae1f3f3`／`sha256:29301e6ae7d2a46e86177c2432f6aa567411616b964540f0a823e2add98d3a1c` | 同左，容器未重啟 |
| server5 群名提醒 | `3abf036e651b455880853ad9792fb3c18ab40b2d` | `8e8913ad00713c9e6e66404aa10bce91ba9fc359`，Python／systemd 固定封包 |
| server5 QQ runtime | Napuketto CLI 0.15.1／`sha256:3266d0f29e00f069eb1428d2062ebffdd69201d7586c37b564759d519444ffb5` | 同左，容器未重啟 |

web 映像傳輸 tar SHA-256 為 `1310177906da8de888f8dee450eb1445f1afcc41429bf07c3972a8bb22e223cb`，server5 封包為 `3b06bf1805bdc76fe78515bb2e0d2e623ac00704267594de8e81452137e1595c`。前端程式內容未變，只更新相容 API 綁定；build ID 仍為 `db8b256304f9a7cdd485fb09829d57f22b9601936643cae720ebf3ce6b830f2c`，manifest SHA-256 `029155d3e09ccf58ce8505569cf0e382a36db759df6c45281a2106be039d3fc4`，release 為 `/opt/qgroup-frontend/releases/8e8913ad00713c9e6e66404aa10bce91ba9fc359-029155d3e09ccf58`。

## 正式驗證與觀察

- server2 先切換 web。正式公開 API 回傳 25 筆活動，全部具有真正布林 `bot_enabled`，其中 23 筆為 `true`；API、前端版本綁定與 schema 18 健康。網站、正式資料、刪除紀錄與檢查點保全，沒有 schema 遷移。
- 切換前後成套備份分別為 `kanban-20261130-193225-717571.complete.json` 與 `kanban-20261130-193237-808102.complete.json`，摘要、SQLite 完整性、圖片、刪除權威及檢查點核對通過。正式官方 bot 的容器 ID、映像、啟動時間、restart count 與健康狀態前後一致。
- server5 完整備份原配置、unit、狀態與原 release 後，暫時只保留獲授權測試群。03:35:22 實際改名並讀回 `飯糰、KK、蛋｜今14:00@华宇麦颂`，19 字與 `@` 均被 QQ 接受；正式群在此階段沒有變更。
- 03:35:27 恢復兩群後，正式群實際改名並讀回 `雾都日音约K｜今14:00@华宇麦颂`；測試群為 `unchanged`。兩群持有狀態均未暫停、無 pending 或 error。QQ runtime 的容器、映像、啟動時間及 restart count 保持不變；提醒服務 active、NRestarts=0，記憶體約 16 MiB。
- server2 啟動通知於 03:32:32 被 server5 收到，約 0.77 秒後處理完成；發送與接收 pending 均為空。03:40:28 的下一輪五分鐘輪詢兩群均為 `unchanged`，沒有重複改名。

## 回退與觀察

server2 回退只恢復切換前 web 映像 `sha256:20051cce0b70d52e91c79679246e693a54c850432df70e7d7b68e8a1cb696610` 與前端 release `3abf036e651b455880853ad9792fb3c18ab40b2d-03c3cc4a9dddcb74`，不動官方 bot、正式資料庫、刪除權威或檢查點。server5 回退只恢復原提醒 release `3abf036e651b455880853ad9792fb3c18ab40b2d` 與原私人配置；保留最新人工暫停／可能已改名狀態，不重播舊改名。原檔與實際結果保存在 server2 `/opt/qgroup-releases/name-location-20261201-8e8913a` 及 server5 `/data/data1/qq-account-bot/reminder-location-20261201-8e8913a`。
