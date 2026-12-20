# 多群正式切換前進度（2026-12-21）

第一、第二、第三批本機範圍已結案，本輪繼續正式切換準備。正式 retained authority／checkpoint 與來源鏈核對已完成，最新正式版本及一致性副本已刷新；真在途保全／sole sender 交接、固定候選的 P6 最終接受及 P7 正式發布尚未完成，`releaseEligible:false`。本輪未推送、合入 main、部署或啟停正式 sender。

發布範圍：同步 main 的未放行帳號名單為 `web`（API、frontend）；多群產品整體為 `both`；本輪文件與私人驗證為 `none`。Beta 預覽、其程序與共用依賴保持。

## 已核對版本與資料

功能分支 `codex/multi-group-main-20261220-v5`，固定候選 `8a8be86ec78b70619981e78f269b6e1a903b21ba`。已將最新 origin/main 合入功能分支，解決未放行名單的 API、React 及契約整合，不代表功能已合入 main。

2026-12-21 03:46:07（Asia/Taipei）正式唯讀核對：web／frontend `e81da5c9845dc4dc88f65ce2136f5606df91125b`，native bot `867e40008afbc4817bcfc62d06fa68cc080d096e`。web、bot 各 4,921 項 native 檔案，frontend 716 檔的 manifest、bytes、mode、內部連結，以及固定 Node、實際 exe／cwd／PID 與公開版本均通過。不是以本機 main 推定線上版本。

最新清理一致性副本擷取於 2026-12-21 03:58:42.831008（Asia/Taipei），89 users／49 events／276 attendees，SQLite SHA `571d4cc9dba0358314ef58439ace677a7825d64479d260d9cd1b991fbf9066de`。99 張業務表的 schema、typed 值、rowid／順序與 sqlite_sequence 保持，6 檔兩次獨立還原核對後退役展開副本。正式憑證及待送工作已清除，外部投遞停用。相較前批副本有 19 張業務表變動，不能只視為多一筆報名。

私人證據位於忽略版控的 `artifacts/private/current-original-third-batch-20261220-v1`，結果的 `bounded-stage-*` 路徑以各小型指標為準；不複製來源、依賴或資料副本。

## 本輪已完成

| 項目 | 結果 | 私人證據 |
| --- | --- | --- |
| 新版未放行名單回歸 | 3 檔／69 項 PASS，涵蓋 pending、removed、conflict、blacklist、observer offline、分頁、原群回傳及其他群會員排除 | `latest-main-admin-tests-20261221-v1.json` |
| 型別及契約 | rebuild／runtime 型別、HTTP contracts、browser bindings 四項 PASS；原首次型別 FAIL 保留 | `bounded-stage-43d43_41/checks-result-v1.json` |
| 新名單最新真實副本 HTTP | 121 HTTP、99 成功未放行讀取、112 完整原表比較，0 差異 | `last-latest-main-admin-v1.json` |
| 新名單 Chrome | 固定候選建置，原 4 項 admin-access 測試全 PASS，0 skipped／flaky；涵蓋黑名單、管理拒絕、搜尋／分頁／刷新／故障與 390／320px | `last-latest-main-admin-browser-v1.json` |
| 最新副本財務／結算 | 586 HTTP、65,744 原表比較，36 財務＋10 結算、46 replay＋46 restart，0 差異 | `last-cutover-business-v1.json` |
| 最新副本 B06 重送／查回 | 11 情境、6,893 比較 PASS，含 uncertain、sending、錯誤目標、歸檔及政策停用 | `last-cutover-deliveries-v1.json` |
| 最新副本 Bot 公開指令／dispatch | 7 情境、4,361 比較／0 差異；61 別名、26 指令、152 arguments、8 actual workers、864 本機回覆、8 原政策網址跳過；243 Git pins 與完整紀錄獨立核對 | `cutover-bot-business-independent-20261221-v1.json` |
| 正式 authority／checkpoint | 候選正式讀取器在實際 web namespace、服務 uid 唯讀核對；sequence 0、records 0、無 pending publication，checkpoint integrity／FK／lineage 與 ledger／head 相符 | `production-authority-verified-20261221-v3.json` |
| authority 來源 provenance | 原 source package manifest 的 224 個列出檔案 bytes／SHA／size 全部核對，121 個不同物件；release、package、checkpoint、authority pins 一致 | `production-authority-provenance-20261221-v1.json` |
| 正式 sole sender 現況 | 04:08:17 實際 namespace、原 native 配置及全 /proc/fd 核對；web／bot 同 DB inode，只有原 bot PID 持 owner WRITE lock | `production-sole-sender-20261221-v4.json` |

Chrome 使用既有隔離 fixture 檢查介面邊界，不冒稱完整真實資料瀏覽器對照；最新真實副本 HTTP 對照另有獨立結果。第三批其他已接受項目仍保留各自來源／副本，不冒稱本輪所有功能重新執行。完整 423 檔／6,814 項結果属于先前固定基線 `2c650613dabc7fc208a3a2706e72283380ebd4be`，不是本輪候選全套。

## 正式來源鏈與現況更正

正式 authority pin `25f057fd03f4efb56e1524710e8a748d0f121b2c5a2b9e66342d0d931684d6be`，checkpoint SHA `de0ea6975275f46f361044b2958f01b73ab2e1e3973355e7e6b9f1652a76f149`，source package manifest SHA `94724fd8f5d53452f8018edd420965a3d6de8e5440d4b907261df00a7cbec381`。原 11 月 25 日保留來源直接串流讀取，本輪未展開／物理還原整包；現行來源鏈通過不代表歷史 protected provenance 或失敗 tmpfs 保全缺口已補齊。

sole sender v2／v3 從 /proc/PID/root 路徑開 SQLite 所得 130 outbox 是錯誤的 namespace／WAL 視圖，撤回其現況用途，原 bytes 不改。接受的 v4 用真正 nsenter 及 native loadBotConfig，426 outbox＝pending 4（全未到期）＋sent 392＋skipped 30，sending 0、retry_at 非空 0。原結果與 alias FAIL 均保持；僅 inode 一致不能證明讀取了相同 SQLite 視圖。

正式授權盤點有 browser_accounts／browser_sessions 各 210、visitor_sessions 15（全部未到期）、auth_requests 42、request_results 1,336，login_attempts 1（used 且已到期），QQ attempts／device_links／music_claim_intents 0。沒有真有效 OAuth／PIN 進行中，不能以第三批 128 受控授權／11 PIN 情境冒稱正式真在途交接。

正式純記憶體 migration v1 失敗於 WAL header；v2 SSH timeout 且 partial output 未保全；v3／v4 到 migrate 後超过 50 秒，本輪停止正式 host 的完整遷移重跑。原失敗、進度與保全缺口保持，不延長期限或改資料取得 PASS。所有正式來源操作均唯讀，沒有啟動候選應用／sender。

最新 Bot 原 v3 FAIL 在 4,349 次零差異比較後，原 native worker 的 rules／2 因未報備網址跳過回覆，驗證器卻預期必定一筆。本輪保留該原 FAIL，依原 public 回覆與逐 byte 未變的原 host gate 在執行前算出應送／應跳過，兩邊均須符合具體 `unreported_link_host` 原因；沒有變更活動、允許網址、設定、時間、輸入或期限。v4 全組 PASS，包含兩次完成執行的完整 observations bytes 相同；第二次為準備期間誤啟動的重複程序，不把兩輪比較數加總成更多覆蓋。整批 `bounded-stage-d9ghbyfw` 仍是 FAIL，前兩個獨立子組 PASS 不改寫原整批結果。

## 真正剩餘工作

1. **P6 最終接受**：固定候選的完整回歸、最新副本與原群未覆盖差異的最終接受、雙／三群負載、實際 web／bot 組合及保留後續寫入的升級／回退驗證。已通過組依來源／資料差異判斷增量重驗，不能把舊 PASS 套成新 SHA 全套。
2. **正式 quiescent 保全與交接准备**：具體保全仍有效的 sessions、既有回執與 4 筆 pending，實際完整 migration／回退接受，準備只有一個 sender 的停止／啟動及查回流程。現況唯讀 sole sender 核對不代表交接已執行。
3. **P7 正式發布**：全部門檻通過後才整合並雙遠端推送 main，核對完整 SHA、release source、乾淨 archive 產物與回退版本；僅在使用者要求正式發布時執行維護窗、sender 交接及發布後逐項核對。

這三項是正式剩餘工作，不是前三批本機又留下三組或原先五組。清理與容量保持完整觀測，持續退役可再生／重複資料，不以歷史累積數字阻擋正常驗證；實際差額記於本輪私人 closure。
