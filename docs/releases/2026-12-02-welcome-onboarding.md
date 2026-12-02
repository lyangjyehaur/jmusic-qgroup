# 完整成分歡迎引導發布

2026-12-02 00:39（Asia/Taipei）完成正式發布，範圍為 `web`：`frontend` 與 `api`。正式入口為 `/welcome`；官方 TypeScript bot 保持原容器、映像、啟動時間與設定 revision 7。schema 18、outbox 格式、投遞及群政策語意不變，沒有資料遷移。

## 行為與來源

首次登入依序確認舊成分找回或首次建立、選填 QQ／性別、選擇領域及細分，搜尋不到可自行新增。保存至少一項成分後完成基礎，可繼續選填番劇；活動頁提醒尚未填寫的會員，可續填、延後七天或停止提醒。原稿、未知寫入結果與找回流程保留恢復入口，完成後返回原活動 query／hash。功能詳見[成分歡迎引導](../welcome-onboarding.md)。

功能提交 `da39098836ac54aaee53eeb68d6cd2fad2a6be2b` 與驗證補充提交 `eda11788071da959faa06b163279a478dc00ecab` 已快進整合並同步推送兩端 `main`。發布來源使用後者完整 SHA，tree `4cc81a196621b8b506ad3e94215c2b9b11662efa`；乾淨工作目錄通過 `deploy/check_release_source.py`，只從核准提交的 archive 在新暫存目錄建置。保留 Python 設定預覽示例補上 `duration_hours`，該 Python 程式不在正式 TypeScript 映像內。

| 項目 | 發布前 | 發布後 |
| --- | --- | --- |
| web API | `86b705445e98059e579137a26220e1ebb58a287d`／`sha256:b5396714d56e4fb7ff7efc262e58ba90875a2bac19477fbf0bb6c56eff338514` | `eda11788071da959faa06b163279a478dc00ecab`／`sha256:af6abf59b9f322c2e7c83bb3cbfba9d4c3b02405e74f799c6ad590b48393a864` |
| 官方 TypeScript bot | 同上原 API 來源與映像 | 完全未變 |
| 獨立前端 | `2431edda336b752e3f6c9fcb2f007c1bc3d640f9-0c134aad48dfc1d4` | `eda11788071da959faa06b163279a478dc00ecab-4621e3c3ef6369ef` |

新 web 容器 ID 為 `abdc63ece1501c61485978b43f598b337511ba80b73cc1bc358b1e813b4ee676`，啟動時間 `2026-12-01T16:39:23.277465237Z`，healthy、restart count 0。bot 容器 ID 仍為 `b6fbfd56c0d6711eae14aa219d5c8c4449b3a1ae0afd0ad2e1e101d8a1b124f3`，啟動時間仍為 `2026-12-01T05:37:47.464862962Z`，healthy、restart count 0。

前端 build ID 為 `b667e571c6f923426d6f1f844c09f420e84d3bf909fbb694e98a1e07c75bcf16`，manifest SHA-256 `4621e3c3ef6369efead3b8d355ee63c69fac3e8923d740a3ef9478d9ead9b323`，相容 API commit 為本次完整發布 SHA。不可變目錄為 `/opt/qgroup-frontend/releases/eda11788071da959faa06b163279a478dc00ecab-4621e3c3ef6369ef`。

映像 tar SHA-256 `484b07aa785850c7fee684593f11ba2fa7f9e22f62407f169d560a2b10b9a512`；source context tar `f1cec67697bfb40b70e90df7c3f4abe6d528a90043ec233ebd21f2fb0543c26e`；前端 archive `77102a23e016ef457a5e4f9459ae0b8799eed4a331e31a89b8a34b7986fbf9d1`。本機與 server2 的 image ID、linux/amd64、非 root `qgroupsvc`、來源標籤及傳輸摘要均一致。

## 驗證與相容性

- 型別、HTTP 契約／邊界、介面語言、完整建置與手冊／簡繁產物通過。相關 TypeScript 單元共 312 項通過；保留 Python bot 199／199 項通過；44 項瀏覽器回歸同一批次全部通過。
- TypeScript 縮寫完整交付測試初次超過預設 5 秒，同檔以 30 秒上限重跑 12／12 通過，未改斷言。沒有宣稱全倉所有測試皆通過。
- 2026-12-02 00:13（Asia/Taipei）擷取最新正式一致性副本：68 個帳號、26 場活動、148 筆報名、76 部番劇。憑證替換、待送清空、通知停用，manifest／逐檔摘要及刪除紀錄核對通過；新會員、已填／未填會員、草稿恢復、番劇預設不分享、返回原頁、桌面與 360px 手機版通過。私人資料及圖片未提交或公開。
- 直接匯出正式 `86b7054` bot 的實際程式。全部 25 種公開命令對正式副本產生 675 組查詢，引導操作前後摘要均為 `418ee940069c658161e76b976395705c224d3e0f5c7b36986c0743284f0338ea`，沒有產生待送工作。
- 實際新版映像與上述未更新 bot 程式在無外網、唯讀 rootfs、512 MiB／1 CPU／128 PID 的本機容器完成原生 smoke：transport、public replies、outbox、縮寫完整交付、dispatch／回呼、ACK／Resume、未確認／模擬結果、恢復阻擋、ownership 排他與 SIGTERM 通過。amd64 模擬的子程序就緒等待由 5 秒調為 30 秒，業務斷言與正式程式未變。
- 候選映像使用全新隔離空資料驗證 schema 18、刪除權威鎖、唯讀 checkpoint、24 組公開 shell／語言檢查、4 組錯誤顯示、靜態資源 bytes、完整 PWA 清單與 graceful stop。既有通用驗證器的 schema 16 舊期望與缺少 imgproxy 設定，在本次隔離 harness 明確對應為 schema 18 及無外網的本機設定；未改正式部署工具。

B01–B15 的保全依據：

| 範圍 | 本次驗證 |
| --- | --- |
| B01–B03、B15 指令、選場、名冊與個人限制 | replies／activity-bot 回歸、實際 bot 675 組查詢、public 原生 smoke |
| B04–B05 活動／投票／報名／退出通知 | activity-bot、time-polls、registration、bot-deliveries 回歸與實際 outbox smoke |
| B06–B10 模式、模板、群政策、限流／勿擾與重試 | admin-bot、Python 設定／通知回歸、policy／outbox 測試、未確認／模擬及恢復阻擋 smoke |
| B11–B12 Markdown、回呼及縮寫 | dispatch／worker／API payload 回歸、實際 dispatch／縮寫交付 smoke |
| B13–B14 診斷、設定載入與官方連線 | config-protocol／observability／gateway 回歸、ACK／Resume smoke、正式 bot 新鮮 heartbeat ACK／poll |

以上平台投遞均為隔離模擬，没有對正式 QQ 群發送測試消息，也没有以真人帳號執行寫入驗收。

## 切換與備份

發布鎖 `/run/lock/qgroup-deploy.lock` 內重新核對原服務、前端指標、映像及摘要，保存 runtime／manifest 與回退點。完成成套備份後只停止 web，離線驗證並原子切換與新版 API 綁定的前端，更新 runtime 的 web 映像，再以 `--no-deps` 只重建 web。API 健康後再次核對在線版本及前端 manifest；bot 全程運行。

- 本機与公開 HTTPS `/api/v2/version`、`/frontend-version.json` 均為核准 SHA；`/welcome` 及 `assets/onboarding-DUkKo9p5.js` 可取。公开入口手機訪客載入無頁面錯誤或橫向溢位。
- schema 18、SQLite `integrity_check=ok`、外鍵錯誤 0、設定 revision 7；切換後 outbox pending 10、sent 190、skipped 12、sending 0，沒有清空、重播或更改真實待送工作。
- bot 保持 healthy、gateway connected／policy resolved，新鮮 ACK／poll；web 啟動後無 error 級日誌，備份 timer active。
- 發布前 marker `/var/backups/qgroup-unified/kanban-20261201-163919-413456.complete.json`，SHA-256 `be12a2ed9bac309b4a41e5e49575019bd99b9bf71b3286b2b809b995696aa666`；發布後 `/var/backups/qgroup-unified/kanban-20261201-163932-207229.complete.json`，SHA-256 `d1607d16cf912664be3613aa9486b348fca850f174c18e0f02780fac3ba531af`。兩份 SQLite／圖片包／retained authority／checkpoint 摘要、完整性與 FK 均通過；authority manifest 與 checkpoint 摘要前後一致。

實際版本組合寫入 `/opt/qgroup/release-manifest.json`；來源、映像與前端包、摘要、驗證、切換前後設定與回退證據保留於 `/opt/qgroup-releases/welcome-onboarding-20261202-eda1178`，私有設定不公開。

## 回退

取得同一部署鎖、核對沒有後續發布並先做新成套備份。只停止 web，恢復本次保存的 `runtime.env.before`、release manifest 與前端 activation／指標；web 指回 `sha256:b5396714d56e4fb7ff7efc262e58ba90875a2bac19477fbf0bb6c56eff338514`，前端指回 `releases/2431edda336b752e3f6c9fcb2f007c1bc3d640f9-0c134aad48dfc1d4`，再只重建 web 並驗證 API／前端绑定與健康。bot 保持原映像、容器與啟動時間。

schema、原有成分欄位及 outbox 相容；新增進度僅寫既有 `account_audit`，舊 API 不讀取該進度。回退保留發布後所有業務資料，不覆蓋正式資料庫、刪除權威或 checkpoint。

## 基本資料用途說明

2026-12-02 08:56（Asia/Taipei）完成 `web (frontend)` 更新。成分稱呼旁補充：QQ 暱稱與群名片不一致時，可填寫群友熟悉的暱稱以便辨識，修改不影響活動名冊。性別旁說明可作為分房安排參考、仍可不填，保留未公開性別不提供給其他成分會員的提示。手冊及簡繁產物同步更新。

來源 `81bbf494c9ffae2012d9bb3d0b16b22e2337fdbc`、tree `2383332cb6be55ffe8b7329b156abfc43ac435e8` 已整合並雙推 `main`，核對兩端 SHA。前端工具通過來源檢查，從該提交的乾淨 archive 建置；後端輸入指紋與實際 API `eda11788071da959faa06b163279a478dc00ecab` 完全相同。

前端 release 為 `81bbf494c9ffae2012d9bb3d0b16b22e2337fdbc-cd1c33658276f7ad`，build ID `de456d26e2b8af91844d59aa6006d8a68711a4ee4d739439edabd9cd3b1b1d28`，manifest SHA-256 `cd1c33658276f7adb5982ca298347a15010e09a714b1fa0969cc41b2660355dd`，archive SHA-256 `5a41510c3419d71736f937d6598a2921b08a0ebfe86bd3591f6195a76fca40ce`，保存於 `/opt/qgroup-frontend/releases/81bbf494c9ffae2012d9bb3d0b16b22e2337fdbc-cd1c33658276f7ad`。

語言回歸 4 項與正式前端建置／型別／HTTP 邊界檢查通過。最新正式副本於 08:40（Asia/Taipei）擷取，含 68 個帳號、26 場活動、148 筆報名；清除憑證與待送、停用投遞、核對 manifest 與刪除紀錄後，以另一份隔離副本確認繁／簡中文欄位提示、預設不公開、360px 手機换行及零頁面錯誤。初次雙語檢查誤把同一隔離帳號的已保存步驟當作首次入口，改為按該帳號實際基本資料步驟驗證後兩種語言均通過。

部署鎖內只原子切換前端；API 來源與映像仍為 `eda11788071da959faa06b163279a478dc00ecab`／`sha256:af6abf59b9f322c2e7c83bb3cbfba9d4c3b02405e74f799c6ad590b48393a864`，bot 仍為 `86b705445e98059e579137a26220e1ebb58a287d`／`sha256:b5396714d56e4fb7ff7efc262e58ba90875a2bac19477fbf0bb6c56eff338514`。兩容器 ID、啟動時間與 restart count 前後完全相同，均 healthy；schema 18、設定與 outbox 未改。公開前端／API 版本及 `assets/onboarding-DUyEpC52.js` 原始 bytes 摘要核對通過，bot 保持新鮮 ACK／poll。

沒有重啟服務或寫入業務資料，因此未新增業務資料備份。發布包、驗證與原前端指標／runtime manifest 保留於 `/opt/qgroup-releases/welcome-basics-hints-20261202-81bbf49`。回退只使用核准前端工具將指標切回 `releases/eda11788071da959faa06b163279a478dc00ecab-4621e3c3ef6369ef`，manifest 摘要 `4621e3c3ef6369efead3b8d355ee63c69fac3e8923d740a3ef9478d9ead9b323`，相容 API SHA 仍為 `eda11788071da959faa06b163279a478dc00ecab`；API、bot 與資料不跟隨回退。

08:56 版的「修改不影響活動名冊」提示與分離稱呼行為已由[稱呼同步修正](2026-12-02-profile-nickname.md)接續處理；本段保留當時發布內容。
