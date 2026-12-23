# Beta 版本選擇記憶發布

發布範圍 **web（frontend）**。於 **2026-12-23 23:35:19（Asia/Taipei）**切換，**2026-12-23 23:36:14**完成公開 HTTPS 與實際程序唯讀核對。前端固定來源 `6352e651f7d8aba12f116f0d60e65111d75d913c` 已先合入並同步 git.dan.tw／GitHub main，通過 `deploy/check_release_source.py`；本文與服務文件同步範圍 `none`。

| 服務 | 實際來源 | manifest SHA-256／程序 |
| --- | --- | --- |
| frontend | `6352e651f7d8aba12f116f0d60e65111d75d913c` | `abf6b270d8f9885330fa9d9de32eb251cbe1f769945d9191ccd05196e327876f`；PWA build ID `bdcdd28cc80a01d2aca39c2ff7c70e18e938bdc33a88ee841555b897b39cd5eb` |
| API | `95354d39b8f267a3152cc2af4e94e4213f198f5e` | `afdd3b620ed79ea05fa1a716ed6733794363e772dc46d7aeca813591839b60fb`；PID 1257450 保持 |
| bot | `44ba51f5f6524f3d6295005f188b12c157348e39` | `7499c1c3a3ececb59833c72d56b243aa5f4770fa8906a3b6a96df5db3ef8927c`；PID 1287330 保持 |

活動列表「體驗新版」記住目前瀏覽器的明確選擇。下次從首頁或活動列表進入時自動轉至 Beta，保留有效的群前綴、搜尋與往期篩選；頁首「舊版」清除選擇。直接開啟 Beta 不自動設定偏好；深層編輯、授權、草稿、回呼、特殊操作及 Beta 內的舊版功能入口保持原流程。儲存受限仍可正常切換，偏好不跨裝置同步。詳細範圍見[版本選擇說明](../beta-version-preference.md)。

完整 frontend 建置／型別檢查、26 個版本選擇單元案例、14 個既有直播 bot 單元案例，以及 19 個版本選擇／Beta 載入／原版 shell 瀏覽器案例全部通過。正式固定 Git archive 在乾淨暫存目錄以 Node v22.22.3／npm 10.9.8、固定 lockfile 安裝與建置；1030 個前端檔案逐項等於已測試產物。以 **2026-12-23 23:33:47**擷取的最新清理一致性副本，保留 51 場活動、286 筆報名、92 位使用者，對同一正式包核對明確選擇、重新訪問、往期列表與手動取消，並檢查 320／390／1440 寬度、明暗主題。測試只使用隔離副本，停用外部投遞與業務寫入；Android QQ 使用者代理為瀏覽器模擬，真機由使用者接續確認。

候選 API／共用執行輸入與實際 API 版本相同，全部 backend 執行輸入與實際 bot 版本相同；472 個編譯 Git API 輸入逐項相同，2 個套件輸入由相同 lockfile 固定。沿用[前次獨立前端發布](2026-12-23-beta-scroll-dock.md)的實際混合版本審查方法與核准來源封裝／驗證函式，不更改 API pin。沒有 API／bot 執行程式、schema、outbox、設定語意、服務或端口變更；只切換不可變前端靜態包，runtime manifest 只變更 frontend 區塊。

正式目錄 `/opt/qgroup-frontend/releases/6352e651f7d8aba12f116f0d60e65111d75d913c-abf6b270d8f98853`，使用既有核准工具 `b6e390e5838a7a843e34a0c63e19711cbfc3798f` 的 `frontend_release.activate` 切換。正式傳輸逐 byte／mode 核對；公開與本機 health、API／frontend 版本、新舊 shell、57 個 Beta／bootstrap／活動資源摘要與版本記憶程式、匿名限制通過。API／bot active/running、NRestarts 0、exe／cwd／Node／manifest／健康保持。發布前最新成套備份 marker、SQLite、圖片、檢查點與刪除權威摘要通過。

回退目標為 `/opt/qgroup-frontend/releases/f9003182a4cc8ad46d3eec9f91690448ce3148eb-23ff707d0d18c32e`，固定來源 `f9003182a4cc8ad46d3eec9f91690448ce3148eb`、manifest `23ff707d0d18c32e56a3d28ba45c4daaf00045d0b131e90a0830c5a02d6d2866`，搭配上述不變的 API／bot。使用 `frontend_release.activate`、該完整 manifest 摘要與實際 API SHA 切回，不重啟服務，不覆蓋業務資料。既有裝置仍可使用舊靜態資源；本次選擇 key 不影響前一版執行。

私人來源核准、測試、實際混合版本審查、固定前端 transport、清理資料副本、部署與退役結果索引位於 `artifacts/private/beta-version-preference-20261223/index.json`。正式與前一版前端保留供運行／回退；下載快取、重複傳輸、展開建置和資料副本經核對後退役，保留原 manifest、快照、結果與必要衍生 SQLite 證據。
