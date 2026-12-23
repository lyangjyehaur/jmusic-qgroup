# Beta QQ 頂部間距與滾動 dock 發布

發布範圍 **web（frontend）**。於 **2026-12-23 22:51:44（Asia/Taipei）**切換，**2026-12-23 22:54:10**完成公開 HTTPS 與實際程序唯讀核對。前端固定來源 `f9003182a4cc8ad46d3eec9f91690448ce3148eb` 已先合入並同步 git.dan.tw／GitHub main，通過 `deploy/check_release_source.py`。本文及服務文件同步範圍 `none`。

| 服務 | 實際來源 | manifest SHA-256／程序 |
| --- | --- | --- |
| frontend | `f9003182a4cc8ad46d3eec9f91690448ce3148eb` | `23ff707d0d18c32e56a3d28ba45c4daaf00045d0b131e90a0830c5a02d6d2866`；PWA build ID `2109026fb812211d73440c01db3b71a4911613b16203a7b9aa96fa77686ac394` |
| API | `95354d39b8f267a3152cc2af4e94e4213f198f5e` | `afdd3b620ed79ea05fa1a716ed6733794363e772dc46d7aeca813591839b60fb`；PID 1257450 保持 |
| bot | `44ba51f5f6524f3d6295005f188b12c157348e39` | `7499c1c3a3ececb59833c72d56b243aa5f4770fa8906a3b6a96df5db3ef8927c`；PID 1287330 保持 |

前端目錄 `/opt/qgroup-frontend/releases/f9003182a4cc8ad46d3eec9f91690448ce3148eb-23ff707d0d18c32e`，API pin 為上述實際 API SHA。只切換不可變靜態包；API／bot 的程序、exe／cwd／Node 摘要、版本包、NRestarts 0 與健康保持。沒有 schema、outbox、入口契約或設定語意變更，沒有正式業務寫入測試、資料恢復、服務重啟或新增端口。

Beta 的 header、toast、房間編輯器與行事曆改用既有 `--safe-area-top`，讓 Android QQ 的既有零頂部 inset 生效；其他瀏覽器及底部安全區保持。手機 dock 的位移與透明度改由實際滾動距離控制，反向滾動立即回移、停止滾動就停止；焦點、回到頁首、路由切換與桌面斷點恢復可見，減少動態效果偏好保持可見。

37 個相關瀏覽器案例通過，涵蓋 QQ／MQQBrowser／Android Chrome／iOS Safari，使用 CDP 實際覆寫 CSS safe area；另有完整 frontend 建置、typecheck 與 14 個直播 bot 測試通過。既有 bot 測試的型別錯誤只修正 mock，沒有 bot 執行程式變更。最終不可變前端包使用 **2026-12-23 22:49:59**擷取的最新清理一致性副本，保留 51 場活動、286 筆報名、92 位使用者；隔離本機唯讀驗證 QQ 頂部、底部安全區、24／44／32px 滾動位移、停止、焦點以及 320／390／1440 寬度與明暗主題。這些是瀏覽器模擬及資料副本驗收，Android QQ 真機效果由使用者接續確認。

建置工具原本以單一 API SHA 比較全部 backend 輸入，因 main 已包含已上線的 bot 44ba51f 變更而停止，原失敗保留。另按實際 API 95354d3＋bot 44ba51f 組合核對：API／共用輸入與 API 相同，全部 backend 執行輸入與 bot 相同；472 個實際編譯 API 輸入逐項與 API SHA 相同。完成此相容性審查後，以核准完整 SHA 的乾淨 Git archive、固定 Node 22.22.3／npm 10.9.8、`npm ci` 與 `build:frontend` 建置，沿用該核准來源的 manifest／逐檔驗證與封裝函式。沒有更改 API pin 或略過來源檢查。 額外依賴核對初次誤把 node_modules 當成 Git 來源，修正後以相同 lockfile 保證兩個套件輸入，472 個編譯 Git 輸入保持；原失敗結果不改記成功。資料副本初次在列表仍載入時提早量測高度，等待活動卡片後重驗通過；原失敗擷取與結果保留。server2 stage 的 digest 函式型別錯用在切換前中止，修正後逐 byte 核對並沿用同一份完整傳輸包。

正式傳輸核對完整 archive、manifest、逐檔 bytes 與 mode；server2 以既有核准工具 `b6e390e5838a7a843e34a0c63e19711cbfc3798f` 的 `frontend_release.activate` 切換。公開與本機 `/frontend-version.json`、`/api/v2/version`、health、新舊 shell、54 個 Beta JS／CSS 摘要及匿名存取限制通過；runtime manifest 只變更 frontend 區塊。

回退目標為仍保留並再次核對的 `/opt/qgroup-frontend/releases/95354d39b8f267a3152cc2af4e94e4213f198f5e-d14af4fe7aa3491d`，manifest `d14af4fe7aa3491d2f998d21a412a45ce74f72f1e505fd462770e99f52cf5290`；搭配上述不變的 API／bot。使用前端 `activate`、該 manifest 摘要和實際 API SHA 切回，不重啟服務，不覆蓋業務資料或最新刪除權威。發布前最新成套備份 marker 與 SQLite、圖片、檢查點及刪除權威摘要通過。

私人來源、原成功／失敗、混合版本審查、固定前端 archive、最新擷取與部署結果索引位於 `artifacts/private/beta-scroll-dock-20261223/index.json`。建置／傳輸的展開副本與下載快取經核對後退役，保留原 transport、manifest 及結果；正式目前與前一版前端保持。
