# 拉黑訪問紀錄統一查詢

發布範圍 `web`（API／frontend）；2026-12-14 18:53 已正式發布，最後唯讀核對 2026-12-14 18:54:00（Asia/Taipei）。

管理後台新增「拉黑訪問紀錄」，集中查看所有被拉黑帳號的訪問歷史，包括已解除拉黑帳號。可搜尋帳號 ID、稱呼、人工 QQ／QQ 顯示名稱，按日期及類型篩選，每頁 50 筆並可載入較早紀錄；帳號頁連到同一介面並套用帳號 ID。每筆保留入口、IP、次數與首次／最後時間，另顯示帳號及目前狀態。永久保留與帳號關閉清除規則不變。

新增管理員唯讀 API；舊個別帳號 API 保持相容。schema 21、訪問寫入、設定、outbox 及 bot 程式不變，本次只更新 API 與前端。新 web 必須與目前 bot `276a29cc34b1c3621c55b67d34385ea1d46e1e15` 核對相容，bot 不因版號重啟。

驗證以 2026-12-14 18:20:11（Asia/Taipei）的正式唯讀副本進行，123 檔案 bytes／SHA、清除憑證及待送工作均核對，41 活動、220 名冊、86 帳號；本機隔離帳號核對統一列表、解除後歷史、帳號搜尋及 1280／390 寬度，8 個業務表內容不變。跨帳號瀏覽器測試、前端建置、型別、248 HTTP 契約與 107 瀏覽器綁定通過。正式測試寫入及真實 QQ 測試消息均為零；本輪未重跑整個專案回歸。

私人證據留在主工作目錄 `artifacts/private/unified-blocked-visits-20261214` 與相關 bounded stage，不提交或推送。最初型別檢查及新增 fixture／既有 stale-scope 錯誤碼斷言失敗保持原樣；修正後的重驗另存，不將最初結果改成通過。

相關 API 26 項重驗通過，涵蓋全帳號分頁、解除歷史、字面帳號搜尋、日期精度、管理角色撤銷、救援憑證輪換／到期、秘密遮蔽與舊 API。證據為 `bounded-stage-k4s_66fl`；前端／瀏覽器為 `bounded-stage-32ubc19c`，最新副本為 `bounded-stage-fenv7tjd`，真實資料介面驗收為 `bounded-stage-x8gwjo6u`。

| 服務 | 發布後來源 | manifest SHA256 |
| --- | --- | --- |
| web API | `f88bd09f7cb2c5af45a55f287e91380816a6ac7d` | `73d3fdc949706c741f4fc9f364269727aa17e1d9911c4c9605c738dfa5545464` |
| frontend／API pin | `f88bd09f7cb2c5af45a55f287e91380816a6ac7d` | `a4ded70cdb9955e5cea66d15cbee7f1b6a1addb6eb370ef8bd5bd635b306226f` |
| 官方 bot（原程序保留） | `276a29cc34b1c3621c55b67d34385ea1d46e1e15` | `75a04ed9905675bd0087399fd2c132ad9e8b43a3dd89da27cd3127f00379e6c0` |

前端 release `f88bd09f7cb2c5af45a55f287e91380816a6ac7d-a4ded70cdb9955e5`，PWA build ID `840163c728cf8ff24645845517fc23f84cccccf0dfd4a17bd5bed67ca5dc6e94`；API 原生包 `/opt/qgroup-native/releases/web-f88bd09f7cb2c5af45a55f287e91380816a6ac7d-73d3fdc949706c74`。固定 Node 22.22.3，工具來源仍為 `b6e390e5838a7a843e34a0c63e19711cbfc3798f`；應用來源為已同步私人 Git 與 GitHub main 的完整 SHA。核准來源在 server4 以 1536 MiB／0 swap／1 CPU／128 tasks／600 秒限制建置一次，新增高峰 488,370,176 bytes，小於 512 MiB。

新增契約使候選 bot bundle bytes 改變，未以其摘要宣稱與舊版相同。從 server2 串流當時實際 bot 固定包、核對完整 manifest／檔案／Node 後，搭配新版 API 與匹配前端，在最新隔離副本演練全帳號查詢、解除後歷史、秘密遮蔽、權限、6 個受限入口、2010 年紀錄、公開可見性及 20 條舊 bot 排行；實際舊 bot fresh poll／ACK、獨占 ownership 與正常停止通過，模擬平台 posts 0。8 個業務表、設定與 outbox 保持，schema 21 不變。最初建置盤點權限、缺少前端／模擬平台檔案及傳輸尚未完成等演練失敗保留，沒有改記為通過。

正式只停止及啟動 web，bot PID 692359、環境 bytes、current 指標與來源版本維持；web PID 746156，兩者 active／healthy、NRestarts 0，實際 exe／cwd、UID 994 與完整 manifest 核對。沒有資料遷移或替換資料庫；web 除兩個管理版本欄位外的設定／憑證 bytes 保持，設定摘要與既有終態 outbox 保全。

發布前成套備份 `/var/backups/qgroup-unified/kanban-20261214-105248-155400.complete.json`，marker SHA256 `3a61ec5edca5d20336db7576f0a4be65ab9a1dabc0106ada3d3dd45d118b3fbb`；發布後 `/var/backups/qgroup-unified/kanban-20261214-105325-625831.complete.json`，marker SHA256 `682b3f5e318b3b7de5bfb85cb61a3a03245373dc64448037801f2234686429b6`。database／images／checkpoint／authority 核對，發布後 metadata 對應實際混合版本。私人 preservation `/opt/qgroup-releases/unified-visits-f88bd09f7cb2/preservation` 保留原 web 環境、前端 activation、manifest 與資料狀態。

2026-12-14 18:54:00 公開 HTTPS／loopback 核對 API 與前端版本、API pin 和 build ID 一致；統一訪問 API 要求登入，固定前端含統一頁面。公開成分 102 人、4 份拉黑成分排除與 167 詞條人數核對。正式唯讀驗證沒有使用登入憑證；管理員實際操作由隔離資料與原生混合版本演練證明。

必要直接回退組合為 web／frontend／bot `276a29cc34b1c3621c55b67d34385ea1d46e1e15`，支援現有 schema 21；只回復 web 與匹配前端，bot 保持原程序，不覆蓋正式資料庫、訪問紀錄、待送工作或刪除權威。更早 marker 20 的成套回退屬前一輪紀錄，不是本次直接回退方案。

最新副本依 `bounded-stage-fenv7tjd/snapshot.packed.json` 已獨立還原、核對全部 bytes／metadata 後再次退役；前端只保留 `bounded-stage-dm_11mg0/frontend.tar.gz` 一份已完整還原核對的包。建置／演練成功及失敗結果與還原引用保留，沒有發布私人資料或測試身份。

建置機已將兩次 QA 依內容物件去重，獨立還原核對 bytes／metadata 後再次退役，保留原成功／失敗與還原引用。重複新 API／舊 bot 包、前端、副本及快取已退役，固定 payload 可從 server2 目前／必要前一版按完整 manifest 還原；原 gzip 傳輸外包裝未保留。建置機由 2,139,021,312 降至 1,390,268,416 bytes，實際回收 748,752,896 bytes。server2 只移除已核對的前端 staging，成套保全及目前／前一版包保留。收尾本機合計 2.69 GiB、artifacts 2.22 GiB、快取 26.38 MiB；相對本輪收尾前實測減少 3,428,352 bytes，容量檢查通過。真實資料 UI 證據依 `bounded-stage-x8gwjo6u.packed.json` 獨立還原後可查詢，原 result／截圖 bytes 保持。
