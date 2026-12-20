# 原群備份與還原續驗（2026-12-18）

## 2026-12-20 第一批本機驗證完成

第一批的本機範圍已完成：完整群 parent 的原／explicit group 還原、原生還原與原 CLI 回應、離線 activation，以及實際啟用副本的 retained authority 續寫／中斷恢復。產品固定 `56275fe7f24dac4f99af7acebd34de19c48bcf6d`，CLI 編譯工作樹固定 `41570896f6a7c02a7ce5d64a180d47ccaf7ce377`；apps／packages／tools／deploy 已核對與產品版本相同。沿用 2026-12-17 23:33:55–56（Asia/Taipei）清理副本與原 121 張圖片，沒有刷新或核對現在正式版本。產品評估 `both`，本輪本機驗證、維護與文件 `none`；未推送、合入 main 或部署。

| 範圍 | 完成結果 | 證據與界線 |
| --- | --- | --- |
| 完整群還原函數 | 5 情境、803 比較、0 偏差 | `bounded-stage-57rlsv6i`，兩入口、第二群、pending signed intent、混合 checkpoint／外來簽章拒絕、activation image 與持久重開；既有完成結果保持。 |
| 原生還原函數 | 13 情境、461 比較、0 偏差 | `bounded-stage-b35bng24`，普通與三種 pending、全部既有錯誤／晚期輸入情境；既有完成結果保持。 |
| 實際還原 CLI | **12 情境、315 比較、0 偏差；完整 runner 通過** | `bounded-stage-9rh4sfi0`：usage、固定正式版／候選 native 成功、完整群經原 CLI 成功、mixed checkpoint／existing destination／unknown source 拒絕。完整回應、manifest、輸出檔案、資料表／精確整數／rowid／DDL、來源不變全部核對。 |
| 實際 activation CLI | **5 情境、320 比較通過** | `bounded-stage-dc1rbzlm/activation-cli-independent-recount-v1.json`：usage、外部 input pin、stale authority head、成功、既存目的地。全部輸出 SHA／mode／獨立 inode、完整資料表／DDL、recovery flag、來源與 authority 不變；原整輪隨後在新增測試成分的唯一限制失敗，原失敗不改記成功。 |
| 實際啟用副本的 retained authority | **3 情境、5 個完整物件比較通過；完整 runner 通過** | `bounded-stage-4pj0_48d`：新增 signed erasure、`record_fsynced` 中斷、head 補發／guard 重播、close／reopen／兩次冪等 guard。5 個比較包含整份資料表集合與 6 種投遞狀態，另核對 sequence 0→1→2、兩個 durable records、成分 tombstones、原 baseline／manifest 不替換。 |

315 項 CLI 與 320 項 activation 子矩陣、authority 完成結果的 observations gzip／decoded SHA、比較數、完成情境與 runner 狀態均獨立重算。兩邊的 fresh token hashes 只核對逐帳號撤銷、64 hex 與唯一性，其餘欄位精確比較。群 CLI 的完整預期來自同一固定資料的已驗證群還原候選；native CLI 與切換前固定正式版逐項對照。未把遷移前的 native bot 設定及歷史直接當作群 parent 預期；群 CLI 全部表與已驗證候選一致，僅 fresh token 不要求 bytes 相同。

本輪補正對照器的只讀查詢，避免 `better-sqlite3` 以可寫模式開啟只需比較的壓縮來源。activation 的實際 SQLite 輸出以原 descriptor 寫入全部非零 bytes、保留完整 logical size，原 fsync／close 完成後再建立獨立透明壓縮檔；完整 bytes／SHA／mode／uid／gid／nlink 與新檔及父目錄 fsync 均核對，未修改產品 guard。此儲存驗證器不宣稱已對照全部 filesystem error／磁碟耗盡時的 syscall 行為。

authority 續驗選用兩個原副本中尚無成分、且有群 membership 的不同帳號，新增本機測試成分，修正最初重複使用已有成分帳號的 fixture 錯誤。保留原 CLI 成功與失敗，續驗實際啟用後的同一份六狀態資料。第一次 authority 續驗把 data DB 放在 authority 父目錄而被產品隔離 guard 拒絕；修正為 service／authority sibling，不放寬 guard。最後以同檔案系統移交已完整保全的原 inode，無第二份展開 DB；實際新增 **53,248 bytes**，完整原始失敗資料及 metadata 仍由引用保全。

維護 runner 現在以「新 inode 區塊＋既有 artifact inode 的增加區塊」核對本輪 growth；既有 inode 已計入全專案及 artifacts 累積預算，不因 aliases 或移交再算一次。其他分類的新 aliases、獨立檔與 APFS clone 仍完整計量。gzip alias reader 支援經逐層 SHA 核對的間接 provider，拒絕循環；cache 分類計入全部 alias metadata 與實體 provider，不把封存的 compiler cache 漏計。主工作目錄的相關維護回歸 **23 項通過**；既有產品五檔 100 項及兩套型別結果保持，產品 runtime 未改。

原 `ivfas3mo`、`bknj58_3`、`siq15ibs`、`02_8bt5w`、`dc1rbzlm`、`0zs_74xv` 的成功／失敗及必要來源、member metadata、還原引用均保留；中止、錯誤基準及 fixture 錯誤不冒稱產品缺陷或測試通過。`siq15ibs` 曾因可寫對照查詢造成 artifacts 超限，已保全原結果後，以已配置的重複 input DB 作為恢復工作空間，逐 byte／metadata 獨立還原再退役；不把原超限或原清理紀錄改寫成通過。容量現況只引用最新私人結束取樣，不沿用當時回收估算。

**第一批本機範圍不再列為未完成。** 本輪 authority／service review 是 synthetic local 驗證，未擷取實際正式 retained authority，未驗實際 Python bot 版本組合或 Linux default lock。後續批次仍須完成 checkpoint／切換中止／保留新寫入的 rollback、其他原群業務、瀏覽器與真在途授權、完整 bot／Linux 交接，以及同一最新清理副本的最終逐項對照。P6 未結案、P7 未開始、`releaseEligible:false`；第一批完成不解除正式切換門檻。

## 2026-12-19 第一批目前結果

產品固定 `56275fe7f24dac4f99af7acebd34de19c48bcf6d`，工作樹 `0953d8671ff12c25c6f82859a8bd01ea6626dd49` 的 apps／packages／tools／deploy 與該版本相同。對照固定正式 API `8931990f72714353c3c3a30d6a4fa91dc0f57db7`，沿用 2026-12-17 23:33:55–56（Asia/Taipei）清理副本及 121 張原圖片；沒有刷新副本或核對現在正式版本。產品評估 `both`，本輪驗證／文件 `none`；未推送、合入 main 或部署。

| 操作 | 結果 | 已證明範圍 |
| --- | --- | --- |
| 完整群 parent 的原／explicit group 還原函數 | **5 情境、803 比較、0 偏差** | original-parent、second-group-parent、pending-group-intent、mixed-parent、foreign-signature 全部執行；完整兩入口輸出、manifest、原表／rowid／精確整數、第二群、pending signed erasure、來源不變及持久 DB reopen；混合 checkpoint／外來簽章拒絕。 |
| activation image | 包含於上述 803 比較 | recovery-required 轉換、完整資料表／DDL 與實際落地 reopen；不涵蓋 activation CLI、正式服務版本或 retained authority 續寫。 |
| 最新固定版本的原生還原函數 | **13 情境、461 比較、0 偏差** | 普通、pending music／account／RESET；checksum、symlink、unknown、bad-state、destination、lock、late archive／ledger／evidence。全部完成。 |
| 實際原／候選原生 CLI | **126 項 usage／native 比較通過；整批仍失敗** | 兩個 native 成功 process 的完整 stdout／stderr／退出碼、全部資料表、完整 manifest／輸出檔案及來源不變。群 CLI 隨後拒絕，餘下 negative cases 未執行。 |

803／461 項的 gzip／decoded SHA、比較數、情境完成及原結果已獨立重算；完整 runner 高峰 38,875,136／30,629,888 bytes，`terminationReason:null`、0 外部呼叫。兩邊新生成 token hashes 不宣稱 bytes 相同；逐帳號核對原 token 撤銷、64 hex、新值唯一性，其餘 user 欄位／rowid／排序精確比較。

私人證據：`bounded-stage-57rlsv6i/`、`bounded-stage-b35bng24/` 的 `backup-result-v1.json` 與 `independent-recount-v1.json`；群候選保存在前者 `retained-activation-candidate/`。CLI 原失敗 `bounded-stage-ivfas3mo/`，子矩陣獨立核對 `partial-cli-independent-recount-v1.json`；高峰 27,934,720 bytes，非容量中止。

群 CLI 拒絕已定位為驗證器把 parent 放在 `archive` 目錄，與 manifest 備份 ID 不同。診斷 `bounded-stage-_133e2sm/group-cli-diagnosis-v1.json` 揭示 `Backup directory name mismatch`，不冒稱診斷版為正式 CLI 通過。修正目錄後的重驗仍未完成；後續多輪在開始前被 artifacts 累積預算拒絕。沒有改產品 guard 或將未執行記成通過。原失敗資料的 253 個 member 各自實際獨立還原兩次後退役展開樹，保留完整 member manifest／metadata／失敗結果；未宣稱同時完整樹 replay。

最新修正目錄後的實際 CLI 重驗 `bounded-stage-bknj58_3` 在 21,630,976 bytes 高峰超過 16 MiB 本輪預算，被 runner 以 `stage-growth-budget` 中止；不是成功，也不表示目錄修正後仍被產品拒絕。工作樹含文件提交 `8ff1efe3aaa6120690022c9122250a05de7f9d10`，apps／packages／tools／deploy 與上述固定版本不變。原失敗及尚未完整封存的唯一暫存保持；完整私人 member／metadata 清單另保全，未將未知操作結果刪除或記成通過。

**第一批尚餘兩項：**修正目錄後的完整群 CLI 成功與拒絕回應；activation CLI 與 retained authority 持久續寫／中斷重開。較早 activation 中止與 hard-link input 拒絕均保持失敗；後者違反來源 `nlink=1`，不放寬 guard。獨立 input SQLite 透明壓縮已核對 bytes／SHA／mode／uid／gid；輸出儲存驗證器尚無成功結果。最新準備讀取 gzip／raw 兩種原 member；此前 raw-only assertion 失敗亦保持。

一份私人清理紀錄的 protected provenance 在 filesystem 壓縮嘗試中改變，原內容／SHA／mode／uid／gid／mtime 保持，原 provenance 未精確恢復。私人 `filesystem-json-provenance-correction-v1.json` 保留更正；停止該類修改，不把這輪清理全部稱為通過。產品、正式資料與憑證未受影響。

完整群函數矩陣不再列為未驗證；第一批尚未結案。Checkpoint／切換中止／保留新寫入的 rollback、其他業務、瀏覽器及真在途授權、完整 bot／Linux 交接與最終同一最新副本驗收仍待後續批次。P6 未結案、P7 未開始，`releaseEligible:false`。

## 2026-12-19 原維運入口續修（完整矩陣完成前的歷史狀態）

固定產品 `56275fe7f24dac4f99af7acebd34de19c48bcf6d`，發布範圍 `both`：離線還原保全共用資料庫、群授權與 bot 投遞狀態，尚未證明可以縮小至單邊。驗證與文件範圍 `none`；未推送、合入 main 或部署。

修正 `restore:rebuild` 對完整 schema 22 parent archive 的拒絕。原指令依嚴格 manifest 辨識群備份，使用完整群還原流程，不拆出 schema 21 companion 丟棄其他群。原 native archive 仍走原還原流程；群／native 混合 checkpoint、外來簽章及既有拒絕條件保持阻擋。群候選真實 schema 為 22，仍撤銷登入且設為 recovery-required；不把回應改寫為 21。

五檔、100 項還原／啟用相關回歸通過；新增案例實際核對原指令、兩群保全、尚未套用的簽章刪除、持久 DB reopen、來源不變與混合 archive 拒絕。兩套 TypeScript 型別檢查通過。測試固定於乾淨產品 SHA，全部 tracked files 與 Git blobs 核對；unit runner 高峰 22,851,584 bytes，types runner 高峰 86,016 bytes，皆無中止。私人證據為 `current-original-backup-parity-20261218-v1/group-restore-continuation-index-v1.json`，unit stage `bounded-stage-nrlmpsb8`、types stage `bounded-stage-x6bf5m4f`。

**真實副本完整多群 parent 還原／啟用仍未驗收通過。** 沿用 12 月 17 日清理副本的驗證器在遷移／capture 暫存達到容量預算而中止；另一輪對 close 前後 serialize bytes 作了不成立的相等斷言，也保留為驗證器失敗。所有原結果與暫存 manifest 保持，沒有改記通過。後續工具已核對持久原檔稀疏還原的完整 bytes／metadata，另核對 close 前後資料表／rowid／精確整數，並準備在核心讀取與 close 後退役圖片；這些工具本身尚未完成整批驗證。已結束的不可變 fixture 物件逐 byte／SHA／mode 核對後共用；原失敗、來源與還原引用保持。

仍需完成同一候選的真實完整 archive、實際群 activation CLI／retained authority、原指令完整回應契約、checkpoint、切換中止及保留新寫入的 rollback；下方較早版本的 35／461 比較不冒稱覆蓋此修正。P6 未結案、P7 未開始，`releaseEligible:false`。

## 2026-12-19 最新固定版本結果

產品固定為 `db8b566af0c8c5993ec0a86098c3ef183cba3404`，發布範圍 `both`；本輪驗證與文件範圍 `none`。同一份 2026-12-17 23:33:55–56（Asia/Taipei）清理副本，對照固定正式 API `8931990f72714353c3c3a30d6a4fa91dc0f57db7`。沒有重新擷取或核對目前正式版本，未推送、合入 main、部署、重啟正式服務或真實 QQ 投遞。P6 仍進行中、P7 尚未開始，`releaseEligible:false`。

| 已完成操作 | 獨立重算結果 | 證明範圍 |
| --- | --- | --- |
| DELETE 自動備份及歷史讀取 | 12 比較、12 一致、0 偏差 | POST、自動序號、列表、原／自動歷史與 live 下載、管理 session、missing／HEAD／拒絕、原表與舊 archive bytes／mode。 |
| RESET 自動備份及歷史讀取 | 12 比較、12 一致、0 偏差 | 同上，使用原 RESET 請求及其真實資料效果。 |
| 新增持久備份 | 11 比較、11 一致、0 偏差 | 原入口列表與下載、實際 schema／size／sequence／ID、原表及舊 archive 保持。 |
| 原生離線還原 | 13 情境、461 比較、0 偏差 | 4 個落地成功情境：普通、待處理 music／account／RESET；9 個拒絕情境：checksum、symlink、unknown、bad-state、destination、lock、late-archive／ledger／evidence。 |

備份整批 **35 比較、0 偏差**，13 個原生還原情境整批 **461 比較、0 偏差**，兩批皆實際完成、0 外部呼叫、`terminationReason:null`。原先 DELETE／RESET 兩個 schema 21→22 列表偏差及新增備份的同類偏差，已在這個固定版本與副本的指定矩陣中關閉；原失敗結果保持失敗。

### 修正與驗證證據

群 schema 22 的完整 parent archive 保留群資料，另建立真實的 schema 21 原群 companion；原入口讀取 companion 的實際 manifest／DB／大小與序號，沒有修改回應欄位假裝一致。遷移模板清空帳號、憑證及業務資料，保留原 native schema 與 page allocation；按目前原群 rows／rowid／精確整數／sqlite_sequence 重建 native DB。原群 V6／V7 可回到原 V2／V1 的 UUID 與簽章；scoped-only V4／V5 完整留在 parent，不偽造 native signed intents。只有不可變 archive 的相同圖片及 membership 以 hard link 共用，live DB／live 圖片保持獨立。

本輪把稀疏寫入區塊由 64 KiB 改為 4 KiB，保留全部 bytes、logical length、SHA 與 mode。新固定版本 8 檔／147 項回歸及兩套 TypeScript 型別檢查通過；147 項來源在前後核對乾淨 HEAD，2,916 tracked files 逐項對照 Git blobs。較早 `ec567dde9c954da64a6b888aaf44ce669d0f79e3` 的 147 項另外保留，不冒稱它覆蓋新修正。

備份矩陣的 9 次 capture 逐檔核对 121 張真實圖片，共 1,089 筆讀取證據。每個本機輸入檔先實際獨立還原兩次，核心讀完並 close 後才退役該私人輸入；完整原 metadata JSON 以 bytes／SHA 保存並由 Python 獨立核對奈秒整數。18 個 checkpoint 均核對前後完整 serialize SHA 相同，應用與 DB 保持開啟。這些是本機輸入與儲存保全措施，原請求、案例、時間、設定及期限保持。

原生還原兩邊使用同一 native archive、初始時間與受控 randomness。核對全部原表／rowid／精確整數、sqlite_sequence、schema、manifest／逐檔摘要與 mode、實際 durable DB reopen、授權撤銷、recovery-required 與來源不變。這批只證明原 native archive 的原生還原入口；**沒有證明新增 group parent 經原維運入口還原、完整 group restore 或 activation**。

私人入口 `artifacts/private/current-original-backup-parity-20261218-v1/`：

- `native-backup-independent-recompute-v19.json` 及 `streamed-backup-independent-recompute-v19.json`；整批 `bounded-stage-_qvt8ifp`，高峰 48,037,888 bytes，50 MiB 預算。
- `native-restore-independent-recompute-v2.json`；整批 `bounded-stage-67jeh12i`，高峰 32,739,328 bytes，32 MiB 預算。
- `native-backup-unit-result-v3.json` 與相鄰 result preservation index；147 項 `bounded-stage-uumn5r6z`，高峰 26,468,352 bytes；兩套型別在 `bounded-stage-q497v75j`。

原 30／36／40 MiB 中止，以及更早 transport／capacity／metadata 失敗均保留，不改記產品偏差或成功。結束的輸入與結果在兩次實際還原核對後精確封存或去重；原結果、member manifest、完整 SHA、回退及唯一資料保持。舊直接 reader 先按相鄰 wrapper 的 restoreCommand 還原原路徑，使用後退役。兩份舊 import gzip 無法用標準 tar recompression 重現的失敗保持；後續用保存完整原 gzip wire 的 XZ 格式兩次實際還原成功，沒有冒用重建 gzip 摘要。歷史輸入的長期保留用途仍待逐項複核，不能因名稱為驗收或發布而視為必要常駐。

### 目前尚未完成

- 新增 group parent 備份經原維運入口的操作對照；完整 group restore／activation、checkpoint、切換中止及保留新寫入的 rollback。
- 最終同一候選／最新一致性副本的全部原群活動、報名、邀請、名冊、投票、財務等業務；全部瀏覽器、多分頁、草稿、未知結果及真在途 PIN／QQ／OAuth／PWA。
- 實際 API／frontend／retained Python bot 組合的 B01–B15、回呼／深連結及待送／重試／不確定投遞；Linux 唯一 sender 交接、A／B／C 版本組合與負載。
- 最終固定來源完整回歸與全部原群門檻解除後的 main 雙邊同步及正式發布。

以下保留較早固定版本的結果；其「仍待」只代表對應歷史階段。


2026-12-18 修正混合備份目錄的序號重置，產品來源 `6112948779716cf3863c19acb706efe445bcb35f`，發布範圍 `both`：備份與離線還原的共同順序會影響 checkpoint 選擇，未縮小為單邊發布。驗證與文件範圍 `none`。未推送、合入 main、部署、重啟正式服務或真實 QQ 投遞。P6 仍進行中，P7 尚未開始，`releaseEligible:false`。

## 固定資料與來源

正式 API 固定為 `8931990f72714353c3c3a30d6a4fa91dc0f57db7`；沿用 2026-12-17 23:33:55–56（Asia/Taipei）唯讀擷取並清理的同一副本，89 帳號、48 活動、254 報名、109 成分，DB SHA `d6f5b953961410afa8be26807aafbf66c3dc269121f7b03e9af570a4f95f216b`。本輪沒有重新擷取或核對正式實際版本，不把本機版本當成線上版本。

資料副本原先不含實體圖片；按 DB 引用從既有保全物件取回 5 張支付圖片及 116 張海報，逐項核對原 size／SHA，以完全相同 bytes 落地，沒有替換假圖。正式憑證及待送工作保持清除、外部投遞停用。

真實副本矩陣固定於修正前 `ff824654de98cea9d3e9bf3c898733ecc6129808`，不能合稱 `6112948` 已完成最新副本全驗收。兩邊應用及補充工具從固定 Git blobs 編譯，來源及 Node 摘要、既有副本引用和原失敗保持。正式來源的 `REBUILD_SCHEMA_VERSION` 是 **21**；原實跑新增備份回應也為 21，不沿用較早 schema 20 的推測。

## 本輪具體結果

| 操作 | 結果與限制 | 固定來源 |
| --- | --- | --- |
| 持久 native 歷史讀取 | 9 比較、0 偏差：管理 session、成功列表／歷史下載／live 匯出、missing、HEAD、拒絕、原表及 archive bytes／mode。整批隨後中止，不改記整批通過。 | ff82465 |
| 普通離線還原 | 11 版本讀取／原表比較零偏差；候選實際產生持久檔案並重新開啟 DB，完整性／FK、manifest 每檔摘要、撤銷授權、recovery-required 阻擋狀態及來源 archive 不變均核對。 | ff82465 |
| 較新刪除紀錄重播 | 11 比較零偏差及同樣落地檢查；已簽署、尚未套用的群刪除意圖在候選 restore 中實際重播，指定成分已刪除。 | ff82465 |
| 第二群還原保全 | 11 比較零偏差及同樣落地檢查；第二群 membership 與原 checkpoint 保持。這是指定保全範圍，不代表全部跨群業務完成。 | ff82465 |
| 新增備份 | 11 比較中 1 偏差：成功下載、原表及舊 archive 保持，但列表把新備份 schema 從原 21 改為候選 22；本輪 raw HTTP 的 size 相同，不能把早前 size 推測寫成實跑偏差。仍阻擋切換。 | ff82465 |
| 序號延續 | 原程式排除 native records 分配 sequence，實際 1／2、1／3 的兩個新回歸失敗已保留。修正使用共同目錄全部合法 manifest 的最大 sequence，原列表／reader 的群範圍保持，兩個新案例及三檔完整 **80／80**、rebuild／runtime 型別通過。 | 6112948 |

普通、pending、第二群三項共有 **33 比較、0 偏差**；完整四情境 **44 比較、1 偏差**，0 外部呼叫，gzip 與 decoded SHA 及比較數已獨立重算。這三項是候選落地還原及相關版本讀取的指定範圍；**切換前原版 restore 的完整逐項對照仍未完成**。整批結果仍失敗，不因三個子矩陣通過而重寫原結果。

## 原失敗與證據保全

私人入口 `artifacts/private/current-original-backup-parity-20261218-v1/`；原四情境結果在 `bounded-stage-4mw4_78a`，獨立重算 `backup-submatrix-recompute-v1.json`。原 78 項回歸在 `bounded-stage-314h92_a`；修正前兩個新案例 red 在 `bounded-stage-b4iuqqn4`，固定 6112948 的完整 80 項在 `bounded-stage-_0pxlqqy`。所有原結果、manifest、完整 SHA 與必要還原引用留在忽略版控目錄，不提交私人資料。

較早失敗包含固定工具 manifest 路徑錯誤、缺圖片，以及移走 live 圖片後原版刪除前自動備份失敗。補回原圖片後 `bounded-stage-uet2qrn2` 在 DELETE 被 runner 以 `stage-growth-budget` 中止：高峰 46,940,160 bytes，原 44 MiB 預算保持。沒有把這些中止算成產品差異或通過。

後續依前綴分批實際還原圖片，Python 直接讀 metadata 引用，保留奈秒整數，避免 JavaScript Number／Date 損失精度。四情境高峰 35,631,104 bytes，`terminationReason:null`。新備份資料封存最初因原暫存 gid 0 與 sibling replay 的 staff group 不同而失敗；原資料保留，改在原 gid 0 父目錄實際兩次還原全部 member／directory 後才退役。保留完整原 manifest／失敗 bytes、逐項修正紀錄與私人空 gid 0 還原父目錄；另以此父目錄實際兩次還原完整原失敗資料樹，全部 bytes／metadata／獨立 inode 通過，結束立即退役展開副本。不可將該空父目錄當成可刪快取。舊 reader 先依相鄰引用還原，再使用原路徑，結束再退役。

## 2026-12-18 當時尚未完成的具體操作

- DELETE／RESET 已完成指定歷史讀取與刪除權威對照：24比較／22一致／2列表schema偏差，仍待實際相容修正及重驗。
- 原版與候選 restore 的完整逐項對照，以及原運維入口、來源／manifest／權限、啟用和 checkpoint 語意。
- 新備份 schema 21→22 的原入口相容方案；不能僅改回應 schema、size 或排序值偽造一致。序號修正仍須補最新真實副本對照。
- 最終同一候選／副本的全部活動、報名、名冊、投票、財務；全部瀏覽器／多分頁／草稿／未知結果，真在途 PIN／QQ／OAuth／PWA。
- 實際 API／frontend／retained Python bot 組合的 B01–B15、回呼／深連結及投遞，Linux 唯一 sender 交接，A／B／C 成套與負載，升級中止／保留新寫入的 rollback。
- 最終完整回歸及原群門檻全部解除後，才進行 main 雙邊同步與正式發布；本輪 80 個專項不代表整個專案完整回歸。

容量只以結束 clean／check 的最新全專案取樣為準，私人索引記錄具體清理範圍、來源與還原命令及實際前後差額；不把各項候選量或不含稽核檔的數字相加冒稱全專案淨回收。

## 2026-12-19 DELETE／RESET 完整續驗

固定候選 `91d612bd0caccb5e9449ac800d05a2deee72a276` 與正式 `8931990f72714353c3c3a30d6a4fa91dc0f57db7`，使用上方同一清理副本、實際圖片、時間及輸入。候選與產品修正 `6112948779716cf3863c19acb706efe445bcb35f` 的 apps／packages 完全相同；不是重新核對線上版本。發布範圍 `none`，本輪只有驗證工具、維護讀取器與文件，未推送或部署。

| 操作 | 完成比較 | 一致 | 偏差 |
| --- | ---: | ---: | --- |
| DELETE 自動備份後歷史 | 12 | 11 | 新自動備份列表 schema：原 21、候選 22 |
| RESET 自動備份後歷史 | 12 | 11 | 新自動備份列表 schema：原 21、候選 22 |

兩邊自行執行實際 POST 及自動 capture；刪除／重置回應、自動備份下載、原歷史／live 下載、管理 session、missing／HEAD／拒絕、原表及舊 archive bytes／mode 都一致。兩邊自動 sequence 同為 2，確認最新序號修正在真實副本生效。列表全部 headers、大小、順序及其他欄位相同，只差新項目的 schema。原始24比較及兩個失敗保持，未正規化原 HTTP，也未將整批改記通過。

私人結果 `bounded-stage-_ta23up1/backup-result-v1.json`，獨立核驗 `current-original-backup-parity-20261218-v1/delete-reset-independent-recompute-v1.json`。gzip／decoded 摘要及全部比較數已重新計算；0外部呼叫，runner 高峰39,665,664 bytes，38 MiB預算內、`terminationReason:null`。兩份失敗資料每個 member／directory 都實際獨立還原兩次後封存，保留原 gid 0 空父目錄供完整還原，不能當成快取刪除。

先前缺 observer、36 MiB容量中止及工具預檢失敗各自保持。observer 是 admission 自動備份的必要輸入；候選遷移後的本機 SQLite 在關閉後經兩次完整 bytes／metadata 核對以稀疏檔重建，應用來源、案例、時間與設定保持。這些工具中止未記成產品偏差或通過。

維護讀取器能讀取封存 member gzip 的完整原 bytes／SHA及全部間接擁有者，拒絕 payload、原 digest、codec 或容器損壞，快取命中仍重新核對 payload。需原路徑的 compiler-retirement markers 已恢復，原清理結果及更正各自保留。舊直接讀取器依相鄰引用先還原，使用後立即退役；容量只以最終全專案取樣為準。

仍阻擋切換的是新備份真實 schema 相容方案、原版／候選完整 offline restore 對照，以及全部原群／瀏覽器／在途授權與投遞／bot B01–B15／Linux／版本組合／負載／回退與最終完整回歸。P6未結案、P7尚未開始，`releaseEligible:false`。
