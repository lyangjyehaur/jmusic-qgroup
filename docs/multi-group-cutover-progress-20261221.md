# 多群正式切換前進度（2026-12-21）

第一、第二、第三批本機範圍已結案；固定候選的 P6 本機最終接受本輪完成。正式 retained authority／checkpoint 與來源鏈已核對，真 quiescent 保全／完整 migration／sole sender 交接與 P7 正式發布仍未完成，`releaseEligible:false`。本輪未合入／推送 main、部署或啟停正式 sender。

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
| 正式 sole sender 現況 | 05:42:16 實際 namespace、原 native 配置及全 /proc/fd 複查；web／bot 同 DB inode，只有原 bot PID 持 owner WRITE lock；版本與 PID 在讀取期間不變 | `production-sole-sender-20261221-v5.json` |

前述未放行名單的 Chrome 測試使用既有隔離 fixture 檢查介面邊界；最新真實副本 HTTP 對照另有獨立結果，本輪原網址／PWA 的真 Chrome 對照見下節。第三批其他已接受項目仍保留各自來源／副本，不冒稱本輪所有功能重新執行。完整 423 檔／6,814 項結果属于先前固定基線 `2c650613dabc7fc208a3a2706e72283380ebd4be`，不是本輪候選全套。

## P6 固定候選本機最終接受

以下使用固定產品 `8a8be86ec78b70619981e78f269b6e1a903b21ba`；業務對照使用正式 API／frontend `e81da5c9845dc4dc88f65ce2136f5606df91125b` 與 03:58:42 最新副本，bot 對照保留固定原 native `867e40008afbc4817bcfc62d06fa68cc080d096e`。完整回歸另使用原隔離測試案例，不冒稱每項單元測試都使用正式資料副本。執行期間追蹤 checkout 保持乾淨，產品、案例及原期限不變。

| 項目 | 獨立接受結果 | 私人證據 |
| --- | --- | --- |
| 固定候選完整回歸 | **424 test files／6,823 tests 全 PASS，0 FAIL／pending**；describe suites 與 test files 分開計數，每檔 Git blob／來源、每案例與總數重算 | `last-p6-full-regression-independent-v1.json` |
| 雙／三群負載與 checkpoint | 960 HTTP、concurrency 32、9 個完整回應 hash 固定；4 跨群拒絕、停用拒絕；新增 B／C 不變原群；最新寫入／native 投影／舊 checkpoint 拒絕覆蓋均通過，114 native 表完整 typed／rowid／sequence 重算 | `p6-acceptance-independent-20261221-v1.json` |
| 大量待送公平排程 | 201 筆唯一 durable 工作與 calls 相符；前 27 筆 9 輪公平、3 次 DB 重開、0 重送；停用 C 不變其待送，恢復只送一次。本項直接 worker／DB 重開，不稱 native 程序啟停 | `p6-fairness-independent-20261221-v2.json` |
| Linux 原生服務／回退 | 實際 4 API／4 bot 啟動（含競爭者拒絕）、9 HTTP、63 三群＋1 原 bot 回退投遞；正常停止／有剩餘工作重啟、9 輪公平、0 重送；114 native 表與最新原群／B／C 寫入保持 | `p6-native-independent-20261221-v2.json` |
| 原網址與 PWA | 66 原網址＋4 草稿、7,462 比較／7,392 原表、0 差異；2 真 Chrome persistent profiles 正常 UI 更新、offline 503、恢復／關閉重開、cookie 與完整草稿保持；744 Git pins 與 stream／dictionary 獨立重算 | `last-independent-p6-ui-v1.json` |
| 最新媒體／結算網址 | 970 比較、736 成功圖片回應、0 差異；3 結算版本／4 frozen codes、所有當次 admitted accounts＋owner／anonymous；10 直接 storage 原 404 的 size／hash 保持；114 原表完整 typed 比較 | `p6-media-independent-20261221-v2.json` |
| 媒體來源複查 | 正式 18,041 檔／236,107,186 bytes 的完整 SHA／size／mode 與原保全 manifest 相同，0 變動；唯讀核對，沒有再下載整包。舊素材已接受 prefix 保留原版本／資料範圍 | `last-p6-current-media-v1.json` |
| 通知 producer／原 outbox | 最新 48 活動 ×14 種、4,052 比較、658 queued／attempts／本機投遞、0 差異；完整 durable stream、351 pins 與兩份最終 outbox typed rows／integrity／FK 獨立核對 | `last-independent-p6-notifications-v1.json` |
| 真實活動提醒 | 48 情境、60,992 比較、64 eligible reminders、54 due deliveries、256 worker polls、0 差異；完整 stream／dictionary、48 組雙方 state hashes 獨立核對，未聲稱另還原每份 scenario DB | `last-independent-p6-reminders-v1.json` |

通知／提醒的新 bundled module SHA 與前批不同，完整來源差異僅兩邊各自的 `admin-users.ts`／`http-queries.ts` 契約初始化；本輪已完整重跑這兩組，不稱 module bytes 沒變。其他前批已接受的私人／政策／模板／gateway、授權／PIN 等保留各自固定來源、副本與原成功／失敗，不能加總重複執行為更多覆蓋。

原生演練使用固定 e81 API 原碼重建入口與固定原 bot 的 native module bytes。它未帶圖片，4 次 paired backup 因缺少媒體正確拒絕；此演練不接受 paired backup 功能，媒體／備份另循既有接受及正式保全門檻。全部平台投遞、policy、故障與新增授權都是隔離本機受控輸入，沒有真 QQ 或正式 pending payload。

native v1 缺 gzip 導致 tmpfs 結果保全缺口，原缺口與失敗保持；後續封存先寫 host evidence，PASS archive 67 members、798 Git pins、14 新編譯及 13 原 native modules 逐 byte 核對。獨立 verifier 的 WAL／standalone header 與直接 storage 403 假設失敗均保留；接受版本分別檢查只有 offsets 18／19 為確切 2／2→1／1，及原 404 完整回應，未改產品、期限或案例取得 PASS。

完成的 runtime／frontend／Chrome profiles／媒體展開副本已兩次實際還原、核對 bytes／metadata 後退役，原結果、manifest 與 `.packed.json` 保留。舊讀取器先按相鄰 `restoreCommand` 還原、結束再退役；retained source 與必要回退包保持。容量的最新完整取樣及實際差額記於私人 `p6-final-closure-20261221-v1.json`，不把候選移除量當全專案回收量。

## 正式來源鏈與現況更正

正式 authority pin `25f057fd03f4efb56e1524710e8a748d0f121b2c5a2b9e66342d0d931684d6be`，checkpoint SHA `de0ea6975275f46f361044b2958f01b73ab2e1e3973355e7e6b9f1652a76f149`，source package manifest SHA `94724fd8f5d53452f8018edd420965a3d6de8e5440d4b907261df00a7cbec381`。原 11 月 25 日保留來源直接串流讀取，本輪未展開／物理還原整包；現行來源鏈通過不代表歷史 protected provenance 或失敗 tmpfs 保全缺口已補齊。

sole sender v2／v3 從 /proc/PID/root 路徑開 SQLite 所得 130 outbox 是錯誤的 namespace／WAL 視圖，撤回其現況用途，原 bytes 不改。接受的 v4 用真正 nsenter 及 native loadBotConfig，426 outbox＝pending 4（全未到期）＋sent 392＋skipped 30，sending 0、retry_at 非空 0。原結果與 alias FAIL 均保持；僅 inode 一致不能證明讀取了相同 SQLite 視圖。

正式授權盤點有 browser_accounts／browser_sessions 各 210、visitor_sessions 15（全部未到期）、auth_requests 42、request_results 1,336，login_attempts 1（used 且已到期），QQ attempts／device_links／music_claim_intents 0。沒有真有效 OAuth／PIN 進行中，不能以第三批 128 受控授權／11 PIN 情境冒稱正式真在途交接。

正式純記憶體 migration v1 失敗於 WAL header；v2 SSH timeout 且 partial output 未保全；v3／v4 到 migrate 後超过 50 秒，本輪停止正式 host 的完整遷移重跑。原失敗、進度與保全缺口保持，不延長期限或改資料取得 PASS。所有正式來源操作均唯讀，沒有啟動候選應用／sender。

最新 Bot 原 v3 FAIL 在 4,349 次零差異比較後，原 native worker 的 rules／2 因未報備網址跳過回覆，驗證器卻預期必定一筆。本輪保留該原 FAIL，依原 public 回覆與逐 byte 未變的原 host gate 在執行前算出應送／應跳過，兩邊均須符合具體 `unreported_link_host` 原因；沒有變更活動、允許網址、設定、時間、輸入或期限。v4 全組 PASS，包含兩次完成執行的完整 observations bytes 相同；第二次為準備期間誤啟動的重複程序，不把兩輪比較數加總成更多覆蓋。整批 `bounded-stage-d9ghbyfw` 仍是 FAIL，前兩個獨立子組 PASS 不改寫原整批結果。

## 真正剩餘工作

P6 固定候選的本機最終接受已完成，正式仍剩兩項。

1. **正式 quiescent 保全／完整 migration／sole sender 交接**：維護窗再核對最新有效 sessions／回執及 pending／retry／sending／uncertain，從同一未清理正式來源保全完整資料、圖片與權威，實際完成 migration／回退與單一投遞者交接。05:42 唯讀現況及本機受控投遞不能代替這一步。[操作準備](multi-group-cutover-plan-20261221.md)已列具體順序、來源與工具界線，尚未執行。
2. **P7 正式發布**：先整合並雙遠端推送 main，核對完整 SHA、release source、乾淨 archive 產物與回退組合；只在使用者明確要求正式發布時執行維護窗、切換及發布後逐項核對。main 推送本身不部署。

前三批與 P6 本機範圍維持結案；正式在途與交接未接受，P7 未開始、`releaseEligible:false`。Beta、其他工作與共用依賴保持。清理持續完整觀測與保全，不以少量容量差額阻擋正常驗證。
