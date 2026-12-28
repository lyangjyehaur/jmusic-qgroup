# Beta 分支整合發布

發布範圍 **web（API + frontend）**。2026-12-28 10:59:59（Asia/Taipei）切換，**2026-12-28 11:12:36**完成實際版本、公開 HTTPS 與退役核對。應用提交已先整合、雙推 main 並通過來源檢查；本文件及服務分布同步範圍 `none`，不再次部署。

| 服務 | 實際來源 | manifest SHA-256／程序 |
| --- | --- | --- |
| API | `cc5a51a78a7e9a7e80092df39b7324ba1b8345df` | `a2d5aa668f8334a02eebb58de90581ae0b966d9976475ab151bd5f69dec8f29e`；PID 3541354 |
| frontend | `8f9fb082849753a9f8732f0312b921aa7e89cac9`，API pin `cc5a51a78a7e9a7e80092df39b7324ba1b8345df` | `6826276b4ea243b01b807ce216ff232b6b578478f7d24c3760caede1bb525529` |
| bot | `44ba51f5f6524f3d6295005f188b12c157348e39` | `7499c1c3a3ececb59833c72d56b243aa5f4770fa8906a3b6a96df5db3ef8927c`；PID 1287330 保持 |

PWA build ID：`14ff06820a06113c64c3f2d382e21c2d0e94ff54ad4efb13587236ec9bd28506`。API 與 bot active/running、NRestarts 0、healthy；實際 Node v22.22.3、exe／cwd／完整版本包摘要通過。schema 22、獨立直播 schema 2 保持。

## 整合內容與保留範圍

整合 discovery 固定提交 `10b2d917183ef0f3c7abc5d86ab1d1c5e00c8057` 與 planning 固定提交 `05137cb932fc640afc91266ad4618195b9488b6a`，包含活動／參與、收款碼、興趣與同好、成分工具、番劇歌曲與詞條維護、個人日程與歷史、共同活動／歌曲及重複活動。五支已包含的階段分支不重複套入。其餘八支歷史分支及其他工作樹的未提交修改保持；逐支核對見[整合清單](../beta-integration-20261228.md)。

`activity_plans`、`activity_plan_answers`、`activity_plan_notices` 仍未安裝。調查 API 保留未啟用狀態，前台不顯示發起入口；帳號刪除、群組生命週期、備份／還原及回退須另完成驗收才啟用。帳號／QQ 綁定與找回成分沿用原入口。

## 驗證

868 個不同核心案例、276 個瀏覽器案例及 11 個發布工具 Python 案例通過。瀏覽器分項為活動 68、探索 75、管理 63、相容性／PWA 70；沒有 flaky、skipped 或 unexpected。完整前端建置、型別、HTTP 契約／綁定及 CSS 樣式規則通過；spacing／font／斷點展開後幾何保持，浮動提示不攔截頁面點擊。

使用 2026-12-28 09:20:05（Asia/Taipei）的最新清理一致性副本，含 51 場活動、292 筆報名、93 位使用者，停用外部投遞並移除正式憑證。相同初始資料／輸入／時間對照原 API：名冊 4,794、報名者歌曲 13,420、探索 372、列表／收件匣 465、附註列表 2,696 組核對通過；原業務資料保持。六頁 × 四種寬度 × 明暗主題的 48 組實際資料 UI 通過。原整體失敗結果保持原狀，成功分項與後續修正重驗另引用，不把原失敗改記為通過。

API／bot 混合版本核對由[固定相容性 review](2026-12-28-beta-bot-compatibility.json)引用原證據摘要。API 使用 `cc5a51a78a7e9a7e80092df39b7324ba1b8345df`，前端使用 `8f9fb082849753a9f8732f0312b921aa7e89cac9`；後者僅增加發布工具、測試、文件與 review，API／bot／packages 執行輸入不變。1124 個正式前端檔案逐檔等於已測建置。review 核對來源與人工結果，未宣稱工具可自動證明語意相容。

公開 HTTPS 共 137 次請求通過：新舊頁面 shell、API／前端完整來源與 build ID、123 個 Beta／入口資源摘要及快取標頭。匿名 session 保持未登入及原群資格狀態；匿名活動保持 403／`GROUP_ACCESS_REQUIRED`，未放寬授權。Android QQ 真機效果由使用者接續確認，本輪沒有新增真機驗收宣稱。

## 切換、備份與回退

原生切換工具固定 `b6e390e5838a7a843e34a0c63e19711cbfc3798f`；建置與前端 review 工具來源為上述 `8f9fb082849753a9f8732f0312b921aa7e89cac9`。API 在 server4、前端在 server5 由固定 archive、Node v22.22.3／npm 10.9.8 及 lockfile 隔離建置，不在正式機建置。

前兩次發布停在更新前成套備份：主機記憶體／I/O 等待使原 60 秒 scoped verifier 超時，尚未切換版本，原失敗及不完整備份保留。第三次在維護窗先停止 API、保留 bot，再以原工具、原期限完成更新前備份、API／前端切換及更新後備份；沒有略過備份或修改 verifier 期限。bot 未重啟，PID 保持；正式設定、終態 outbox、直播房間／通知配置及已完成直播投遞保持，web env 僅兩個版本管理條目變更。

保全目錄：`/opt/qgroup-releases/beta-integration-20261228-cc5a51a78a7e-8f9fb082-maintenance`。更新前／後 marker 分別為 `kanban-20261228-025954-286255.complete.json` 與 `kanban-20261228-030022-494359.complete.json`；marker、SQLite、圖片、checkpoint、刪除權威摘要均核對。

目前版本包為 `/opt/qgroup-native/releases/web-cc5a51a78a7e9a7e80092df39b7324ba1b8345df-a2d5aa668f8334a0` 及 `/opt/qgroup-frontend/releases/8f9fb082849753a9f8732f0312b921aa7e89cac9-6826276b4ea243b0`。transport SHA-256：API `3442dce36fe12ed4c9e8028cebbfb8fe11b523cadb39e06c26d72a31b3e49882`；frontend `ab19d00a4b74dccd899c00f6d95e7fb63dd09432536e3de2c2bd73484c5c916f`。目前包、已驗證原版本及必要回退封裝保留。

回退使用該保全目錄與固定 `native_deploy.py rollback --service web --preservation-directory <上述目錄>`，恢復 API `95354d39b8f267a3152cc2af4e94e4213f198f5e`／frontend `6352e651f7d8aba12f116f0d60e65111d75d913c`，bot 維持上述版本。先核對保存的完整 manifests、schema 22 及資料相容性；不覆蓋發布後業務 SQLite、待送工作或最新刪除權威。

私人結果位於 `artifacts/private/beta-integration-20261228`：原驗證 `index.json` 不變，後續發布索引引用來源核准、固定 build／transfer、成功與失敗切換、公開核對及退役紀錄。成功本機建置展開經實際還原核對後封存；server2 重複前端 staging、server4／5 重複 artifact、可再生 npm 快取及 server5 本輪 SDK／clone／編譯暫存退役。正式 transport 與原 build 結果保留；server5 SDK 由核對過 4746 個檔案及權限／連結的 server4 單一來源重建，建置帳號保留。
