# 多群瀏覽器進展（2026-12-17）

2026-12-18 續驗：12月17日23:33擷取的清理副本的原群帳號管理及成功回執通過，7,474次HTTP／837,200次原表比較，加上回執續驗5,200次HTTP／582,512次原表比較，0指定偏差；433組重播、重啟及成功回執均核對，兩套獨立重算通過。這是帳號管理指定範圍，仍未完成全部原群／在途／bot／Linux／回退，`releaseEligible:false`。見[本輪來源、原失敗與剩餘工作](multi-group-current-original-admin-parity-20261218.md)。

後續 v4 已承接固定 main 的 31 個提交，新增首頁 Beta 原入口與 A／B 群專項、兩套型別通過；最新副本的財務／結算指定對照亦完成。見[本輪固定來源與剩餘驗收](multi-group-current-original-parity-20261217.md)。以下 51 個案例仍屬原 f450 固定來源。

成分找回修正發布範圍 `web frontend`，測試與文件為 `none`；多群整體仍按 `both` 驗收。固定產品來源 `f450c267ac5e13ad54d5a6fdfbd4603912ca73ee`，本機分支 `codex/multi-group-main-20261217-v3`，未推送、合入 main、部署或進行真實 QQ 投遞。

## 已修正與驗證

群內找回的舊授權紀錄可作唯讀查詢指標。先前確認完成時，現用紀錄被清空，原 envelope bytes 沒有進入歷史；原瀏覽器斷言已實際失敗。現在群內完成操作會在同一 IndexedDB 交易中保全儲存列的原始 bytes，再以目前群授權寫入空紀錄。沿用 revision／epoch 競爭及失效檢查，不重新編碼舊 envelope；原無群入口保持既有保存語意。

| 專項 | 結果 |
| --- | ---: |
| 群草稿儲存、競爭與失效 | 11／11 |
| 群成分找回與 QQ 授權回程 | 16／16 |
| 群頁面切換、舊原稿及遲到回應 | 24／24 |
| TypeScript `rebuild`／`runtime` | 兩套通過 |

三組瀏覽器共 **51／51 通過**；每案使用新 Playwright 程序，原 config、案例、斷言、環境與期限保持，優先重跑原失敗案例。原稿 bytes 保全、B 群原稿不變、不重送 POST、失權與本機清除後的遲到結果，以及 PIN 不進入歷史均有原案例核對。這些是最小隔離 fixture，沒有使用正式寫入端、正式 bot 或真實待送工作。

24 MiB bounded runner 正常結束，實測高峰 **21,192,704 bytes**；成功暫存已清除。原 `25784193a39e049c9de68964506ff7ef1069d9c0` 的斷言失敗與容量中止保持，未改記為通過。其 raw trace 與既有 ZIP 成員逐 byte 相同，經兩次獨立實際檔案還原及全部記錄 metadata 核對後退役重複 raw，保留 ZIP、原失敗、error context 及相鄰還原指令。

私人增量索引為 `artifacts/private/current-multi-group-browser-20261217-v1/final-browser-index-v1.json`；型別引用 `bounded-stage-q6daxlzr`，瀏覽器引用 `bounded-stage-f6ngjg7p`。保留前輪 991 項及 39 項結果的原來源，不冒稱本輪完整回歸。

## 整體仍剩五組驗收

1. 同一最新清理一致性副本上，固定正式版與最終候選的全部原群業務、管理、成功／失敗及恢復操作對照。
2. 原入口及步驟、有效登入／PIN／QQ、全部草稿與未知結果、多分頁、PWA／離線／重啟和切換中操作的完整對照。
3. 最終 API／frontend／bot／群名服務組合的 B01–B15、待送／重試／不確定投遞延續及 Linux 唯一投遞者交接。
4. A／B／C 成套與公平排程／負載、checkpoint／刪除權威、升級中止恢復，以及保留新寫入的回退。
5. 最終固定來源完整回歸、解除全部發布阻擋、合入並雙邊推送 main；正式發布另依核准 SHA 與乾淨建置流程。

後續v4固定main的31個提交已承接，見[整合紀錄](multi-group-main-integration-20261217.md)。P6 仍在進行，P7 尚未開始；上述五組不是五處小修，不能按提交或測試數推算完成百分比。原群全部操作一致與跨群隔離仍為切換硬性條件，`releaseEligible:false`。
