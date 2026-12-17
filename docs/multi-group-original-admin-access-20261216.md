# 2026-12-16 原群准入與群管理入口續驗

本階段實作範圍 `web`（API／frontend），文件與本機證據 `none`。固定候選 `267ba92bd03f1f34a36d76de89e5672b3e2aace8` 尚未合入／推送 main、未部署；`releaseEligible:false`。

原 `/admin/access` 保留准入名單、已放行／已拉黑分頁、管理入口、搜尋與查詢參數。具名群頁依新鮮群管理權限切到本群成員契約，保留已捕獲的群 client；A／B 群的查詢及 scope 不混用，切群後 A 群遲到回應不進入 B 群。群頁不呈現原群專用的准入分頁與受限訪問連結。

原群准入後端保留 QQ 確認 shell `/auth/confirm` 的既有例外；原管理名單保留 blacklist、准入判定、排序與先判定後分頁，仍只讀固定原群。現有登入資格、群範圍與新的黑名單錯誤文案依實際正式版本承接，不授予跨群管理能力。

2026-12-16T12:44:50.158879+08:00 完整唯讀核對，API／frontend 為 `4ac40c3d8f46c2b1f2973d8f585128ae2bc7cca2`，bot 為 `867e40008afbc4817bcfc62d06fa68cc080d096e`。兩邊各 4,921 個原生項目 bytes／SHA／mode／內部連結、來源／固定 Node v22.22.3、實際 exe／cwd／PID／current 一致；661 個實際前端檔案、shell／worker build ID 與 loopback 版本一致。這是產物核對，不代表 bot 全部功能或外部服務驗收；沒有正式寫入、重啟或 QQ 投遞。

8 檔／112 項准入、原群管理、HTTP、安全與錯誤專項全部通過，兩套 TypeScript 與四個生成一致性檢查通過。原群／多群瀏覽器完整 23 個案例分成 8／8／7，原案例、輸入、斷言與期限保持；三份完整 JSON 報告逐 assertion 獨立核對，清單無缺席／重複，1,791 個來源輸入與提交 Git blobs 一致。各批成功後核對自己的暫存 identity、程序與開啟檔，再立即清除。兩輪 runner 的清理收尾完整通過，這些結果只支持指定來源測試範圍。

實際正式來源的 248 個 HTTP 契約均存在於候選的 454 個靜態契約中；原 248 份生成 method／path／body／query／params 宣告逐行一致。僅能證明契約宣告保全，不能取代執行時、schema 內部、全部頁面、bot 或業務對照。`permissionBindingsComplete:false` 保持。

最初瀏覽器預檢因盤點不完整拒絕，案例未啟動；後續完整盤點通過，不推定原具體原因。第一次整檔執行超過 48 MiB，在第 10／23 個案例附近中止，原 runner／log／暫存保持失敗；沒有把進度行當成通過。原約 50 MiB 主要是 146 個 trace／診斷 regular 檔，原配置 48,332,800 bytes；已保全全部 bytes／SHA／mode／owner／奈秒时间／xattrs，兩次完整獨立還原通過後退役展開樹。原失敗 result、log 與 parent-stage pins 不變。另約 2.2 MiB 的 profile、307,200 bytes 編譯快取與其他暫存含特殊 links，仍逐項保留核對，不稱為永久必要資料；新計量把 Playwright compiler cache 納入展開及封存預算，3 項計量測試通過。完整保全成本與本階段另外更正的歷史共享來源物件均須扣除，精確淨差見私人閉合索引。來源審核 helper 第一次誤期待 generated display pair 也在 source pin map 中，失敗保持；實際只更改兩份 runtime pin，生成顯示另經完整檢查。未放寬 operation policy 或 required coverage。

私人 `current-original-admin-access-20261216-v1/current-formal-verification.json`、`source-current.json.gz`、`formal-operation-coverage.json`、`formal-wire-declaration-review.json` 與 `probe-output.json` 保留完整固定來源與原結果；原失敗、成功 stages 均保留，小型索引不複製既有完整來源／資料清單。收尾 `phase-final.json` 引用最新清理與全專案容量，後續用途審查不能把原失敗改成通過。

下一步以不執行 VACUUM、保留原 rowid 的最新清理一致性副本，對照本次固定正式產物與候選，補成功記帳／結算發布及恢復／重播。全部原群操作、browser／PWA／草稿／在途授權、B01–B15 實際版本組合、Linux 唯一投遞者交接與保留新寫入回退仍未完成，依[完整發布條件](multi-group-single-group-parity.md)阻擋正式切換。
