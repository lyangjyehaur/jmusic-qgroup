# 多群資料隔離實作紀錄

2026-12-20 第三批續驗：原群結算版本 0 通知去重鍵已修正，固定候選 `98e0f5bc14c0e90232d0a72a56239766c0480e1d`。47 個未刪除活動 × 14 種通知、658 次嘗試、644 次本機投遞，**3,967 比較／0 差異**；另 14 筆未到期提醒保持，351 來源 pins、完整 durable stream／POST 與最終 typed outbox／integrity／FK 已獨立核對。原 bot 公開回覆／dispatch **4,272 比較／0 差異**及 29 檔／309 項 bot 回歸保留原執行版本；8 個 Bot 模組完整 bytes 與新候選一致，沒有重跑已通過組。新增兩項 red→green、相關 7 檔／73 項與兩套型別通過。原產品 FAIL、驗證紀錄引用錯誤與較早保全缺口保持；第二批本機範圍已結案，第三批其餘原群業務、browser／media／在途授權及 B01–B15 未完成，P6 未結案、P7 未開始。副本仍為 12 月 17 日，正式 authority／最新副本最終接受仍待完成。修正影響 `both`、本輪驗證／文件 `none`，未推送／部署、`releaseEligible:false`。見[第三批已完成與剩餘](multi-group-third-batch-progress-20261220.md)。

以下保留各輪結果；最新狀態以上段及第三批紀錄為準。

2026-12-20 第二批本機驗證結案：retained authority／checkpoint 最後一組 **16 項 PASS**，15 次實際 API／4 次 bot runtime 啟動、3 次真 SIGKILL；114／177／177 張完整 typed 表、三組六筆投遞、authority record chain／ledger 及 505 來源 pins 獨立核對通過，平台請求／OOM 0，成功暫存／容器已移除。原版／候選 native、完整多群與既有 activation 恢復都有實際服務證據。私人 authority 仍為隔離 fixture，正式 authority 未擷取；舊 protected provenance 更正及較早失敗 tmpfs 保全缺口保持。第二批本機範圍已完成，P6 整體、P7、原群全操作、瀏覽器／在途授權、B01–B15 與最新副本最終切換驗收仍未完成。證據 `bounded-stage-5vrqsub2`；發布 `none`、未推送／部署、`releaseEligible:false`。見[第二批完整結果與界線](multi-group-second-batch-progress-20261220.md)。

以下為歷史輪次；最新狀態以上段為準。

2026-12-20 最新續驗：依使用者澄清，累積容量只作完整觀測與持续清理，不阻擋正常開發／驗證；实际空间、完整盤點與本輪合理新增量仍檢查，容量政策 7 項測試通過。B 群 bot 恢復 **3 項 PASS**，含 B pending／retry 投遞、冪等／真重啟不重播、真 SIGKILL 後 sending 保全與平台存取前拒絕重啟；130 張表內原群 typed rows、4 筆原群投遞與 2 筆 B terminal 列保持，原群／fallback POST 0、OOM 0。成功暫存／容器已移除，原失敗保持；第二批只剩完整 authority／checkpoint 接回原服務一項。證據 `bounded-stage-tjl_hfv2`，本輪範圍 `none`、未推送／部署、`releaseEligible:false`；見[最新結果及剩餘](multi-group-second-batch-progress-20261220.md)。

歷史前一輪 2026-12-20 第二批準備（當時累積硬性 gate 已被使用者澄清取代）：依使用者決定保留 Beta 預覽，B 群 bot 的全部工作樹＋Linux engine＋9 MiB 新增量 gate 已執行，總量／artifacts 阻擋，未啟動功能驗證。另完成六個實際服務模組的記憶體編譯及 503 個來源核對，明確列出成套 authority 所缺的六個 API 套件與真正 Linux flock；這是執行環境準備，`servicesStarted:0`。五份已結束失敗 trace 中三份經完整 bytes／metadata 兩次獨立還原後封存，兩份收益不足而保留。沒有新增功能 PASS，第二批仍剩 B 群 bot、完整權威／checkpoint 接回原服務兩項。私人 closure 為 `second-batch-preparation-closure-20261220-v1.json`，發布範圍 `none`、`releaseEligible:false`；見[本轮準備及阻擋](multi-group-second-batch-progress-20261220.md)。

2026-12-20 第二批續驗：固定產品 `182119587daafec7dab85fd34498d62f0aa076be`，本機 activation 12 項與 Linux activation 12 項通過；固定原版 native API 在最新 checkpoint 的 3 次 HTTP 讀取／正常回退通過；原 TypeScript native bot 與候選的實際 sender 持鎖、停止、接手、不重播及 SIGKILL 後 sending 保全，共 4 項通過。B 群 API forward recovery 通過：2 次服務啟動、12 次 HTTP 讀取、2 次寫入（含冪等重播），同時間無 B 寫入對照的 130 張表內全部原群資料一致，6 筆投遞列保持。checkpoint 10 項及同一清理副本 3 情境／471 比較結果保持，未重跑。第二批剩下 B 群 bot 恢復、保留權威的成套原服務恢復兩項，尚未結案；P6 未結案、P7 未開始，`releaseEligible:false`。本輪文件／私人驗證範圍 `none`，未推送或部署。見[第二批進度與具體剩餘](multi-group-second-batch-progress-20261220.md)。

2026-12-20 第一批本機驗證完成：固定產品 `56275fe7f24dac4f99af7acebd34de19c48bcf6d`，完整群函數 **5 情境／803 比較／0 偏差**、native 函數 **13 情境／461 比較／0 偏差**保持完成；新增完整實際 restore CLI **12 情境／315 比較／0 偏差**、activation CLI **5 情境／320 比較通過**，實際啟用副本的 retained authority **3 情境／5 個完整物件比較通過**，含整份表集合、6 種投遞狀態、signed erasure／durable record 中斷恢復／close-reopen 冪等。原 activation 整輪 fixture 失敗保持，續驗實際副本完成；全部新結果已獨立重算。維護回歸23項通過，原五檔100項及型別結果保持。第一批本機範圍已完成；synthetic authority 不冒稱正式權威、Python bot 組合或 Linux default lock 驗收。沿用12月17日副本，未刷新或核對現在正式版本。後續 checkpoint／rollback、業務／瀏覽器／在途授權、完整 bot／Linux 及最新副本最終對照仍待完成；P6未結案、P7未開始、`releaseEligible:false`。產品 `both`、本輪維護／驗證／文件 `none`，未推送或部署。見[第一批結果與界線](multi-group-current-original-backup-parity-20261218.md#2026-12-20-第一批本機驗證完成)。

最新來源整合與剩餘驗收見[2026-12-17 承接 main](multi-group-main-integration-20261217.md)。下列各日期及固定版本的結果保留為歷史證據，不代表目前候選已完成全部多群驗收；正式切換仍阻擋。

日期：2026-12-06（Asia/Taipei）。分支：`codex/multi-group-isolation`，基準為遠端 main `ed6d8b12189fe5f27a72c5c98416313a4c0ab258`。

變更範圍為 `both`：schema、共用契約與資料庫可用性規則影響 API 及 bot。僅本機實作與隔離驗證，沒有部署、推送或更新正式群設定。

## 已加入分支的基礎

- `packages/contracts/src/groups.ts`：群識別、群資格、政策、建群及批次資格更新契約。
- `packages/database/src/group-schema.ts`：群、資格／歷史、群暱稱、群設定／歷史、QQ 綁定／歷史、服務授權、平台角色與回執 scope。
- `packages/database/src/group-tables.ts`：schema 19 的 110 張資料表完整分類，72 張歸群，其餘保留全站／私人／平台來源用途。新增或缺少來源表時拒絕遷移，不能默認分配。
- `packages/database/src/group-migration.ts`：明確來源映射、非空群鍵、群內唯一性、同群複合外鍵、群歸屬不可變及跨群 replacement 防護。重建時保留原欄位、根 ID、歷史 trigger 及自增序號，逐表比較來源欄位摘要；失敗整筆回滾。
- `packages/database/src/groups.ts`：群資格／管理權、批次指定／撤銷、獨立建群政策、群暱稱、bot／服務授權、群回執讀取。群上下文限定於簽發它的資料庫連線，交易內重新驗證群、政策及資格 revision，拒絕偽造或撤銷的上下文。
- `packages/domain/src/group-navigation.ts`：統一網頁／API 路徑 builder、群路徑解析及已授權群的導航選擇。路徑不能含跨目錄跳轉或外站目標。
- `tools/migration/migrate-groups.ts`：唯讀來源、新私人候選目錄、原來源摘要核對及 `releaseEligible:false` 報告。不啟動任何服務；有正式登入授權或待送／重試工作時拒絕複製。

原有 `openDatabase`、`openServiceDatabase`、API 與 bot 的無群服務繼續使用 schema 19。發現多群資料庫時明確拒絕開啟；schema 20 候選不能直接交給舊查詢使用。未加入任何原群 ID 或 runtime 預設群。

## 遷移與回執保全

既有站內有效帳號資格透過明確的 `existing_site_accounts` 來源遷移；原站管理者只取得來源群角色，新的平台角色表保持空白。已註銷帳號不重新授權，原有未認領成分保留原狀。

原回執簽名為不透明摘要，不能直接反推出操作／群。已存在成分關聯的回執可證明來源群，會移入群回執表；其餘保留原文並標為 `unresolved`，目前不供群回執查詢。其他業務回執與建立意圖的來源辨識及舊客戶端恢復仍屬後續工作，不能以重送取代查回。

候選工具只接受已清理授權與真實待送工作的副本。投遞狀態保全邊界另由最小隔離案例驗證：`sent`、模擬時間、原目的地及歷史 payload 不重置。正式 pending／sending／uncertain 工作的綁定、交接與遷移驗收仍在 bot 批次完成。

## 隔離副本驗證範圍

2026-12-06 以正式 SQLite 唯讀備份至記憶體後擷取一致性副本，存放於忽略版控的私人目錄；擷取時間、來源摘要、實際服務路徑、清理清單及遷移報告均保存在同一私人目錄。來源不寫入，副本清除正式登入／裝置／找回授權及真實待送／重試工作，停用外部投遞。

資料庫候選演練通過 110 張來源表的原欄位摘要比較、72 張群資料表遷移、完整性與外鍵核對。這次沒有擷取圖片或外部刪除權威，沒有啟動新版頁面／bot；不代表頁面效果、完整恢復、bot 版本組合或正式切換驗收完成。

## 本批驗證

- `npm run typecheck:rebuild` 通過。
- `npm run check:http-contracts:rebuild` 通過，245 個既有 HTTP operations 的契約與邊界綁定仍一致。共用 index 只增加新匯出，既有 HTTP 權限行為不變；核對後更新兩個 index 的審查摘要，沒有改動邊界描述或移除檢查。
- 資料庫／bot 共 35 個測試檔、201 項通過；群路徑 builder 另有 2 項通過。其中新增隔離與候選工具案例涵蓋來源不變、原子回滾、拒絕正式授權／待送、同帳號多群、角色、暱稱、回執、跨群外鍵及偽造／撤銷上下文。
- 全套初次回歸：271 個檔、4,451 項通過、10 項失敗。9 項是測試／Python 子程序逾時；1 項是執行途中新增匯出，舊程序未載入新函式。新增測試在新程序中重跑通過；資料恢復的 34 項整檔重跑與另兩個逾時案例單獨重跑通過。重跑只延長命令的執行上限，未修改測試斷言或全域 timeout。
- 最新副本透過 `npm run migrate:groups` 再次產生獨立候選，schema 20、72 張群表與來源摘要核對通過，報告維持 `releaseEligible:false`。暫存的未清理擷取檔已移除，只保留清理後來源、刪除紀錄及私人驗證報告。

以上是本批基礎的驗證紀錄；全套首次執行並非零失敗，不將單独重跑結果冒充一次全套通過。後續服務全部接入後仍需在穩定版本上完成 P6 成套驗收。

## 尚未完成的接入

1. 其餘業務 SQL 與函式改用不可省略的群上下文；補齊群准入、活動操作權限及寫入、全部結果恢復與 HTTP 契約。
2. 活動／投票／帳務／成分／詞條／番劇／聚合／圖片／匯出／通知及舊結果恢復逐項完成群授權。原全站來源表只供明確的帳號或保全用途，不能成為業務旁路。
3. 前端 canonical 群路由、舊資源解析、切換、Query cache、IndexedDB 草稿／epochs／pending operations 及 PWA 升級。
4. Bot 群綁定、群政策、查詢、按鈕、目的地固定、排程公平性、平台總限流、合作方 API 與群名提醒。
5. 最新完整資料副本、原群流程回歸、多群越權矩陣、B01–B15、舊草稿、刪除／恢復、實際版本組合與可維持隔離的回退驗收。

仍未達到[實施計畫](multi-group-isolation-plan.md)的完成定義；第二群尚不能開放。正式發布須另依使用者要求及[發布政策](deployment-policy.md)辦理。

## P2 接入進展：群入口與首批業務

基礎已保存為本機提交 `502e061`。本批仍為 `both`，没有推送或部署。

- 加入 17 個 HTTP operations：本人群清單／平台角色、群 session、資格查詢／批次更新、群政策、群暱稱、平台建群／停用、活動列表／本人活動／詳情、群詞條、本人成分讀寫及舊活動資源定位。固定 response、共享 path／query 契約、OpenAPI 權限描述與前端延遲 bindings 一併產生；HTTP 清單為 262 個 operations。
- 群管理員與 `group_operations` 平台角色分開驗證。舊全站管理角色及救援憑證不授予新平台權限。寫入與回執重播在同一交易內重新核對帳號、群、資格、政策及請求的 `x-group-scope`；群操作回執依群保存。
- 群政策、資格及平台授權 revision 不得倒退或透過 replacement 重置；群回執與授權身份不可移動。停用保存歷史、資料及待送目的地，不能把資料移往別群。
- 活動 SQL 在讀取時限定群，包括名冊計數、搜尋、個人參與、列表及摘要。公開入口需群政策允許；保留的活動授權只可讀指定活動，不能列舉群資料。舊資源 locator 只先讀歸屬，驗權後才回傳 canonical 路徑，拒絕存取與不存在的資源使用相同結果。
- 本人成分、epoch、詞條驗證、選擇鎖、歷史與回執關聯皆限定群；任一步失敗整筆回滾。同帳號可以在各群保存不同成分，刪除／改綁的舊結果不能重新保存。
- 新活動 HTTP operation 用 metadata 宣告成分門檻，只查本群的有效成分。瀏覽器傳輸須攜帶表單所屬群 authority scope；錯群、舊 scope 及群切換後的遲到結果在傳輸層被拒絕。

現行 schema 19 的原流程仍保留；新增群入口在 schema 19 明確返回遷移未完成，不猜原群。`createApp`／bot 的 schema 20 防護未解除；候選 HTTP 驗證使用隔離測試組裝，只註冊已接入模組，不是可發布的新服務。

活動詳情目前只接入基本資料，原有 capabilities、名冊、邀請／代報、投票、分房、結算及寫入通知仍須繼續接入；尚不能以這批活動讀取宣稱 P2 或原群完整操作驗收完成。網站群 Layout／切換、草稿、PWA、bot 投遞及保全恢復也尚未切換。

正式資料清理副本的群查詢與原 schema 19 查詢比較通過：活動近期／歷史、本人活動、詞條及本人成分結果相同；在獨立新群新增詞條與保存成分後，原群 72 張資料表摘要不變，外鍵核對通過。私人報告記錄副本來源及驗證時間，沒有輸出身份或使用者內容。此驗證限於資料庫及已接入的 HTTP，不包含完整頁面、圖片、刪除權威或 bot 版本組合。

本批相關回歸為 48 個檔案、343 項通過，涵蓋 database／bot、HTTP 傳輸、原 API、成分門檻與新群入口；新增固定錯誤的簡繁顯示後，另重跑 6 個檔案、30 項通過。TypeScript、262 個 HTTP contracts／OpenAPI 和 115 個 browser binding 檔案核對均通過。這是相關回歸，不替代尚未完成的穩定全套與 P6 驗收。

## P2 接入進展：活動建立、草稿與通知產生

本批發布範圍維持 `both`。沒有推送、部署、變更正式群綁定或實際投遞。

- 新增 10 個群 HTTP operations，總數為 272：本人草稿、草稿／安排讀取、活動建立、草稿保存／移除／發布、安排保存、結果查回與活動建立意圖查回。群內投票建立尚未接入，該查回入口明確拒絕投票用途。
- 活動建立、發起者自動報名、安排版本、同意紀錄、名冊再分配、活動歷史及通知均使用群上下文與 SQL 群條件。原有安排驗證及 bot 訊息組裝抽出共用；現行 schema 19 的建立、編輯及全部活動通知模板仍由原適配函式取資料。
- 新增群內活動結果關聯，使用同群活動及回執複合外鍵。建立意圖按帳號／群固定，重試不重建；查回及重播重新驗證目前群資格與活動管理權，撤銷管理權後不能用舊回執取得結果。業務、回執與資源關聯整筆提交；bot 失敗只回滾通知 savepoint，保留原有業務保存語意。
- 候選遷移辨識格式完整、簽名種類明確、且可證明同群活動歸屬的舊草稿／建立意圖回執，保留來源原文並加入群內查回關聯。其他不透明、格式不符或資源不存在的回執維持 unresolved；舊無群寫入尚未接入，也不靠猜群或重送解決。
- 加入 QQ 綁定／歷史操作、每群 bot runtime、平台 pacing 與不可變投遞契約。`groups=null` 只使用同群的已驗證 QQ 綁定；不能引用其他 QQ 群或全站 deployment_group。新工作與目的地／綁定版本同交易保存，私人通知須證明收件人與該活動的關係。
- 群組版活動通知使用全部既有文字、Markdown、名冊摘要、結算通知、按鈕及排程分支，連結改為 canonical 群路徑。全部排程及作廢 SQL 限定群；去重以業務事實固定，改綁不能把同一事實再發到新目的地。能證明舊 dedupe 事實的原工作保持原目的地／payload／投遞狀態，不重新建立或轉送。尚未接入完整 bot 消費者與真實待送工作交接。

本批新群與遷移測試 4 個檔案、21 項通過；相關 database／bot、原活動／結算、群 API 及 HTTP 傳輸回歸為 50 個檔案、428 項通過。TypeScript、272 個 HTTP contracts／OpenAPI、115 個 browser binding 檔案及固定錯誤簡繁產物核對通過。原 Python 活動訊息比對仍通過；這不代表已完成實際 bot runtime 與全部 B01–B15 功能驗收。

使用同日已清理的一致性正式副本重新建立獨立候選。活動近期／歷史、本人活動、詞條及本人成分與來源結果相同；新群保存成分、使用来源活動欄位建立並發布活動後，原群 72 張資料表摘要不變、外鍵檢查通過、通知沒有投遞。副本沒有該驗證帳號可管理的既有草稿（0 筆），因此沒有宣稱完成真實舊草稿效果驗收；舊草稿流程的比對使用最小隔離測試。私人來源與驗證報告保留在忽略版控目錄，候選仍為 `releaseEligible:false`。

剩餘 P2 包括報名／代報、名冊、邀請／認領、協辦／交接、出席、活動狀態、條件回覆、分房、帳務／結算、投票、圖片及所有結果恢復。其餘領域、前端／舊網址／草稿／PWA、bot 消費者／群查詢及服務入口仍須繼續接入。schema 20 runtime 防護保持啟用，第二群仍不可開放。

## P2 接入進展：報名、生命週期、條件回覆與名冊

本批範圍為 `both`，僅本機候選驗證；沒有推送、部署、正式群設定變更或實際投遞。

- 加入 10 個群 HTTP operations，總數為 282：報名狀態／預覽／送出／人員變更、生命週期讀寫、條件歷史／回覆、名冊及參加者成分。共用原有排隊／生命週期純規則；群內 SQL、歷史、通知、回執與人員關聯在同一交易內保存。
- 保留整組與個別排隊、暫定轉正式、拆組原序、遞補、付款來源鎖、退出申請／審核、活動生命週期、原因與 revision 驗證。预覽 token 綁定群與名冊事實；群暱稱變更可使本人報名預覽失效。bot 保存失敗仍只回滾通知 savepoint。
- 群管理權不授予活動管理或替他人確認條件的權限。拒絕新安排保留原報名及已接受版本。重試與結果查回逐次驗證原操作、目前活動權限與同群人員關係；移交管理權後舊結果不再可讀。
- 名冊、付款来源與參加者成分只查路由群。成分僅由真實 attendee user_id 關聯，沒有稱呼／manager／QQ 推定；已退役、抹除或註銷中的成分不公開。撤銷群資格後的獨立活動授權仍只可讀該資源，不能讀群成分。
- 舊報名、安排、條件回覆及生命週期回執只有在協議格式與同群資源／人員可證明時才加入查回關聯。原回執 bytes 保留；舊條件回覆 digest 不透露接受／拒絕，不猜決定，僅記錄其為回覆協議並重新驗證目前人員管理權。無法辨識者仍為 unresolved。

相關回歸 11 個檔案、119 項通過；其中新群／回執測試 4 個檔案、26 項通過。TypeScript、282 個 HTTP contracts／OpenAPI、115 個 browser binding 檔案及固定錯誤產物核對通過。這是相關回歸，不是全部模組或 bot runtime 完整驗收。

從同日已清理正式副本重新建立私人候選，核對 4 場目前管理者可存取活動的報名狀態、生命週期、條件歷史與名冊，均與 schema 19 原服務結果相同；近期／歷史活動、本人成分與詞條比較也通過。群 B 保存成分、建立並發布活動後，原群 72 張表摘要不變、外鍵檢查通過且沒有投遞。可管理的既有草稿仍為 0 筆；不能宣稱真實舊草稿驗收完成。候選仍為 `releaseEligible:false`，schema 20 的 runtime 防護保持啟用。

剩餘工作包括邀請／認領、協辦／交接、出席、capabilities、分房、帳務／結算、投票、圖片、其他領域與保全、前端／舊網址／草稿／PWA、bot 消費者及外部依賴；尚未打通可使用的完整多群系統。

## P2 接入進展：出席、權限資料與分房查詢

本批發布範圍為 `both`，沒有推送、部署或正式投遞。

- 新增 6 個群 HTTP operations，總數為 288：出席讀寫、現場補錄、分房總覽、單版歷史與歷史清單。新增群版出席／現場補錄的同群人員、付款來源、同意、歷史與 bot 保存。保留原到離場時間、結束後更正原因、條件版本、超額／候補確認與既有結算鎖。
- 出席要求活動 attendance 權限，現場補錄同時要求 roster 權限。群管理員不因角色取得這兩項權限。出席／補錄原回執格式不變，統一活動結果查回投影共同結果；原舊回執只有在協議、活動與人員關聯可證明時才遷移。重試及查回重新驗權，不重複補錄。
- 群活動詳情加入原 capabilities：owner／協辦名稱、scopes、安排可編輯、結算狀態、生命週期與出席入口。資料只查路由群；公開匿名詳情不加個人權限內容。角色撤銷在下次讀取反映。
- 分房讀取保留數字分頁、歷史付款人標籤、實際帳單快照、退出／缺失人員與 live attendee 身份判定。API 不輸出 payer_id、manager_id 或私人帳本內容。新群沒有從原群取房間或結算版本的回退。分房寫入與成分試算尚未接入。

新增出席與原出席回歸 2 個檔案、19 項通過；本批相關回歸 11 個檔案、73 項通過。TypeScript、288 個 HTTP contracts／OpenAPI、115 個 browser binding 檔案及固定錯誤產物核對通過；未宣稱完整 P2 或全套驗收。

以同日清理正式副本重建另一個私人候選，4 場可管理活動的 capabilities、分房總覽及出席狀態與原服務結果相同，既有報名／狀態／條件／名冊及活動、成分、詞條比較也通過。新群保存與活動發布後，原群 72 張表摘要保持不變、外鍵有效、無投遞。候選仍為 `releaseEligible:false`；schema 20 runtime 防護未解除。

後續仍需邀請／認領、協辦／交接、分房保存／試算、帳務／結算、投票、圖片、資源授權寫入及其他領域與完整恢復、前端與舊 URL／草稿／PWA、bot 消費者與外部依賴。現階段不能開放正式第二群。

## P2／P3 接入進展：分房保存與成分試算

本批範圍為 `both`，沒有推送、部署、正式資料寫入或實際投遞。

- 新增 5 個群 HTTP operations，總數為 293：分房編輯資料／保存／完整結果查回，以及成分分房來源／計算。付款人及名冊取自同群活動、付款來源與帳本；同帳號持有兩群資格也不能把另一群的人員、付款人或試算結果送入本群。
- 保存限制、normalize／重複人員與名稱驗證、不可刪除已有款項引用的房間、不可修改已發布帳單預分、歷史與事件 revision 保持原行為。房間快照、audit、操作回執與關聯在同一交易保存；失敗不留半筆。完整房間結果查回保留 version／changed，並重新驗證目前 owner。
- 舊分房回執必須有明確協議、同群活動及可證明的歷史版本才加入群查回；來源原文不改寫。未知或指向不存在版本的回執仍保持 unresolved。統一活動查回只投影共同結果，專屬房間查回保留原回傳形狀。
- 分房來源的詞條統計、成分、來源字典順序、姓名／公開性別及 attendee 關聯均在 SQL 限定群。保留原 legacy identity 的 tie-break 次序，但 worker 僅取得序數與本群計算資料，不取得私人欄位或憑證。sourceVersion 綁定 groupId 與完整來源事實；原來源 hash 不直接當成新群來源。
- 一群最多一個音樂 CPU 工作，全站仍共用兩個名額；計算斷線、停止及錯誤會釋放名額。計算後重新核對帳號、群資格 scope、活動與來源內容；撤銷資格或改變成分後不能取得舊結果。現階段只接入群分房計算，其他成分計算與 bot 排程仍待接入。

相關回歸 11 個檔案、86 項通過，涵蓋新群分房／試算、原試算／結算／分房與群報名、狀態、草稿及遷移；TypeScript、293 個 HTTP contracts／OpenAPI、115 個 browser bindings 核對通過。整套回歸另行執行，不能將本批相關測試當成完整驗收。

本輪整套回歸已完成：284 個檔案，4,526 項通過、1 項失敗；失敗是新增群路由後 analytics manifest 尚未重新生成。執行正式建置流程後清單已同步，API／前端／bot 本機產物建置通過；analytics 單檔 6 項重驗通過，不將它冒充一次零失敗的全套。測試中的 release source 拒絕訊息來自來源檢查拒絕案例，沒有發布操作。

私人候選從同日已清理正式副本重新建立：4 場可管理活動的結算名冊與既有活動投影比較通過，5 份分房來源（含自由分房）在 sourceVersion 以外的資料、worker work 與詞條結果均與原版一致。群 B 保存成分、建立／發布活動並以本群來源保存房間後，原群 72 張表摘要不變，外鍵有效且無投遞；候選仍為 `releaseEligible:false`。

下一批需先完成活動邀請／認領與协辦／交接的資源授權寫入。現有獨立活動授權只接讀取，`requireActivityGrantGroup` 使用活動 revision 作讀取權威；不能直接套進會改活動 revision 的寫入交易。應加入獨立且不可倒退的資源授權 revision，與具體操作授權、結果關聯及接受／撤銷同交易核對；不能以移除 context 驗證或自動加入整群資格繞過。受邀帳號仍不取得群列表、成分或其他活動權限。

前端群路由／切換、舊 URL 相容、草稿／PWA、其他活動與成分／保全模組、bot 消費者及外部依賴仍未完成。正式 runtime 保持 schema 19，schema 20 啟動防護不解除，不能宣稱完整多群隔離已打通。

## P2 接入進展：活動資源權威與協辦／交接

本批發布範圍為 `both`，僅本機修改與隔離副本驗證，沒有推送、部署或正式群設定變更。

- 新增活動權威表及不可倒退、不可 replacement／刪除的 revision；owner、角色、活動准入及邀請狀態變更更新權威，普通內容／名冊版本不改資源授權。跨群修改不會更新另一群的權威。所有上下文仍綁資料庫連線，交易內重驗其身份、用途、資源與 revision。
- 新增 7 個 HTTP operations，清單為 300：活動權威 session、協辦資料／邀請預覽、邀請／接受及撤銷邀請／角色。預覽與接受 token 綁定群、活動、用途、收件帳號及有效期；僅取得 token 不能使用一般活動、群列表或成分 API。接受後只保存活動角色與准入，不新增群資格。
- 協辦、結算人唯一性、既有角色合併、所有權交接、其他待接受邀請作廢、同名交接 audit、通知與回執均同交易保存。合法改權後重新簽發同帳號／群／活動權威，再保存 audit。通知失敗仍只回滾通知 savepoint。
- 活動安排／草稿、報名、條件、生命週期、出席、分房及結果恢復接入 retained resource authority。群管理員原有協助修改已發布安排的功能保留；群管理角色仍不供應 owner、名冊、出席或結算 scopes。移除活動時只換發該 owner 的已移除資源權威供 audit／結果恢復，一般活動入口保持不可讀。
- scope 納入帳號、群、權威種類、具體資源、用途及 revision。接受 token 消耗後原請求可查回原結果；須符合原 signature、原操作 scope 或目前 scope，並重新驗證目前活動准入。輸入修改、撤權及跨群結果不能藉重試繞過。
- 群政策新增 `resourceActivityMusicRequired`，預設 false；群成員原有 `musicAccessRequired` 門檻不變。資源來賓沒有群成分編輯權，不能用強制群成分來迫使來賓取得整群資格；要限制其活動入口時由該群明確啟用資源門檻。
- 舊交接回執按具體協議、同群資源、token／target 摘要及操作者關聯辨識；撤角色結果須有同版 audit 證明。只保留可證明者的原 bytes 與查回關聯，未知者維持 unresolved。舊回執的 scope marker 不授予新寫入權限。

相關回歸 20 個檔案、131 項通過；新增已移除 owner 的驗證後，再跑活動交接／狀態／草稿 3 個檔案、21 項通過。TypeScript、300 個 HTTP contracts／OpenAPI、115 個 browser binding 檔案、固定錯誤產物及 API／前端／bot 建置通過。一般 outbox producer 明確拒絕尚未接受的 token 權威；token 不能產生群廣播或替其他活動建立工作。這些相關檢查不替代完整穩定全套、前端及 bot pairing 驗收。

同日已清理正式副本重新建立獨立候選，4 場活動的協辦／權限摘要與原服務一致；既有活動、成分、詞條、結算名冊及 5 份分房來源比較仍通過。群 B 保存、發布、分房與資源協辦接受後，原群 72 張表摘要不變，沒有群資格自動加入、外鍵有效且沒有投遞。既有可管理草稿仍為 0 筆，未宣稱真實舊草稿驗收。候選保持 `releaseEligible:false`。

活動補報名邀請與代報認領尚未接入；相關 token 權威基礎不代表完整入口已可用。其餘帳務／結算、投票、私人與群資料保全、成分聚合、前端／舊 URL／草稿／PWA、bot 消費者和外部依賴仍須完成。schema 20 runtime 防護仍啟用，不能開放正式第二群。

## P2 接入進展：補報名邀請

本批發布範圍為 `both`，僅本機開發與隔離副本驗證。

- 新增補報名邀請清單、預覽、發出及接受 4 個群 HTTP operations，清單為 304。token 限定群、活動及接受用途，普通活動讀取／列表 repository 明確拒絕 invitation 權威。接受只建立本人報名與活動准入，沒有新增群資格。
- 保留原備註、本人付款責任、安排同意、整組候補順序與關閉報名時的空位處理；接受候補須明確確認，不能自動遞補原隊列。同帳號重複本人報名、錯群、安排版本不符均不消耗邀請。
- 名冊、audit、權威、回執與結果關聯同交易保存。token 消耗後重試只查回原操作，重新核對原人員 ownership；撤權或改綁後不能用回執取得結果。舊回執須具同群人員關聯及同版 audit 才遷移，保留原 bytes，不猜已消耗 token。

相關回歸 5 個檔案、36 項通過。TypeScript、304 個 HTTP contracts／OpenAPI 邊界、115 個 browser bindings、固定錯誤、analytics 與 API／前端／bot 建置通過；工具仍回報 permissionBindingsComplete／openapiComplete 為 false，不把邊界清單核對誇大為完整權限驗收。

從同日清理正式副本另建私人候選，原活動、成分、詞條、4 場活動投影及 5 份分房來源比較通過。新群保存、發布、分房、協辦接受及補報名接受後，原群 72 張表摘要不變，受邀者沒有新增群資格，外鍵有效且沒有投遞。驗證腳本首次漏填既有輸入契約必要欄位，修正後重跑通過；沒有改動候選或來源。既有可管理草稿仍為 0 筆，不宣稱真實舊草稿驗收。

代報認領、帳務／結算、投票、其餘群業務、前端／舊 URL／草稿／PWA、bot 消費者與完整版本組合驗收仍未完成。候選保持 `releaseEligible:false`，schema 20 runtime 防護不解除。

## P2 接入進展：代報認領與限定回執權威

本批範圍為 `both`，沒有推送、部署、正式資料寫入或真實投遞。

- 新增認領清單、token 預覽、發出、申請、決定與完整結果查回 6 個群 HTTP operations，清單為 310。發出／決定要求原人員管理人或 roster scope，群管理角色不授予認領管理權。預覽與申請限定同群活動、人員、用途及七日有效期。
- 新增 sealed `receipt` 權威，限定本人、活動及 claim ID，交易內重新驗證帳號及權威版本。等待核對、退回或撤銷的本人申請仍可查回最小結果；此權威被普通活動、名冊、列表、成分及寫入 repository 拒絕，也不能用來取得群資格或活動准入。純回執查回不套用群成分門檻。
- 申請後只保存 requested 狀態、audit、通知及回執。核對通過才建立 event_access、綁定人員本人／管理人並凍結原付款身份。名額、候補／同行隊列、備註、同意紀錄、已發布帳單、款項與圖片引用不重算。來賓名稱沿用活動保存的名稱，不為此建立群會員 profile。
- 申請通知使用專用 producer，只能向該 pending claim 的原管理人／owner 建立私人工作；普通 outbox producer 繼續拒絕 invitation／receipt 權威。私人 bot payload 保留原一般提醒與 canonical 群連結，不帶人員姓名或認領 token。bot 保存失敗只回滾通知 savepoint，必要業務／audit／回執失敗整筆回滾。
- 重試核對原 signature／輸入、原 scope 或目前 scope、目前帳號及 exact receipt／活動權限。原管理人完成核對後可確認自己的 approval 回執，不授權新決定；撤銷活動准入後不可查回。舊認領回執以同群 claim、token／target 摘要、操作者及同版 audit 辨識，原 bytes 保留，未知者維持 unresolved。

新增認領檔案 8 項測試通過；首批相關回歸 9 個檔案、63 項通過。擴大回歸 12 個檔案、116 項通過、1 項失敗：群政策測試尚未納入先前新增的 `resourceActivityMusicRequired:false` 預設欄位；修正預期後群政策與認領 2 個檔案、15 項重驗通過。TypeScript、310 個 HTTP 邊界／contracts、115 個 browser bindings、固定錯誤、analytics 及 API／前端／bot 建置通過。固定輸入上的全套回歸完成：287 個檔案、4,551 項全部通過（命令使用 2 個 worker、單項 timeout 20 秒）。此結果涵蓋本批已接入模組，不代表尚未接入的前端、bot 消費者或完整版本組合驗收完成。

從同日已清理正式副本另建私人候選，原活動、成分、詞條、4 場活動／認領上下文及 5 份分房來源比對通過。副本實際既有 claim 記錄為 0 筆，因此既有認領內容／回執遷移只由最小隔離案例驗證，不冒稱真實舊紀錄验收。新群申請沒有活動准入，核對通過只取得指定活動准入；原群 72 張表摘要不變、沒有自動新增群資格、外鍵有效且沒有投遞。可管理既有草稿仍為 0 筆。

帳務／結算、投票、圖片與其餘群資料／保全、前端／舊 URL／草稿／PWA、bot 消費者和實際版本組合驗收仍須繼續完成。候選保持 `releaseEligible:false`，schema 20 runtime 防護維持啟用。


## P2 接入進展：群財務帳本與操作恢復

本批發布範圍為 `both`，只有本機開發與私人隔離驗證；没有推送、部署或真實投遞。

- 新增帳本、原款項身份核對、預覽、保存與完整結果查回 5 個群 HTTP operations，總數為 315。帳本、申報／決定、歷史帳單、房間、付款來源、角色、audit、通知及 outbox producer 均限定同群活動；群管理員本身不供應 settlement scope。
- 保留原 10 種款項、私人申報、本人撤回、接受／退回、依賴沖正、包間資金與不可跨房互抵、關帳／重開及數字分頁。付款身份沿用原 ID 與凍結來源，來賓帳本名稱使用活動保存的名稱；共用帳號及全站更名不新增群資格。預覽 token 綁定群 ID，不能沿用另一群預覽。
- 原款項 ID 的定位僅核對群／活動與協議歸屬，跨群或跨活動的已用 ID 不歸類為 missing，也不重建。純核對只回最小狀態。寫入與重播驗目前帳號、群 scope、成分門檻、活動權限及 command authority；回執及同群資源關聯同交易保存，必要 audit／通知／回執／關聯失敗整筆回滾，選用 bot hook 失敗仍保留業務。
- 完整財務結果與統一活動結果查回接入 retained resource authority；認領 receipt 權威不能讀帳本或財務結果。舊財務回執必須有同群活動、同 actor／revision 的 finance audit 及款項／申報關聯可證明才遷移，原 bytes 不改寫，未知者維持 unresolved。大序號在 wire 上為十進位字串，ledger／audit 中仍保留精確 JSON 整數 checkpoint。

新增群財務檔案 9 項測試通過；包含原 finance／認領／協辦的第一批回歸為 4 個檔案、46 項通過，加入群分房／試算／出席／bot 的回歸為 8 個檔案、65 項通過；資料庫隔離／群入口／草稿／狀態／bot producer 另有 7 個檔案、39 項通過。TypeScript、315 個 HTTP contracts／邊界、115 個 browser bindings、固定錯誤／analytics 與 API／前端／bot 建置通過。測試初次 fixture 使用重複全站人員 ID、漏啟用本機活動 bot 及兩個不符現有權限／URL 的預期，修正後重跑；沒有因此更改根 ID、防護或正式配置。這些相關回歸不冒稱本批已完成新的穩定全套或 P6 驗收。

從同日已清理正式副本新建獨立財務候選，29 場可存取活動的 finance view 与原 schema 19 結果相同；原活動、成分、詞條、4 場各種 activity 投影與 5 份分房來源比較仍通過。副本在這些活動中實際 finance entries／reports 均為 0 筆，不能宣稱真實非空帳本、申報或舊財務回執驗收；非空交易及回執由最小隔離案例驗證。群 B 本機記錄、資源來賓申報、owner 接受與結果恢復通過，沒有新增來賓群資格，原群 72 張表摘要不變、外鍵有效且没有投遞。候選與報告保存為新檔，没有覆寫來源或先前候選。

逐人結算發布、付款圖片與私人收款碼來源授權尚須繼續接入；投票、其他群資料／保全、前端／舊 URL／草稿／PWA、bot 消費者與實際版本組合仍未完成。候選保持 `releaseEligible:false`，schema 20 runtime 防護不解除。


## P2 接入進展：逐人結算與歷史付款圖片

本批發布範圍為 `both`，僅本機實作、模擬 producer 與私人副本驗證；沒有正式操作或真實投遞。

- 新增結算總覽／編輯上下文／歷史／單版／完整結果查回／預覽／發布，以及付款圖片描述／版本／收款碼／消費憑證／目前收款碼，共 13 個群 HTTP operations，總數為 328。讀取依本群會員、指定活動准入或明確公開政策；編輯、發布與結果恢復須具活動 settlement scope，群管理員本身不授予。
- 共用原結算分攤、份數、固定金額、比例、時長、退款／減免、最大余數補分及付款歸屬規則；原 schema 19 適配器行為保留，群適配器只供應同群名冊、安排、付款來源、房間、帳本與圖片。預覽 token 加入群 ID，journal checkpoint 保存精確 JSON 整數。
- 本版帳單、歷史、付款與憑證引用、商家款項、audit、通知、回執及同群版本關聯同交易提交；必要保存失敗整筆回滾，bot savepoint 失敗仍保留業務。保留原已發布帳單不可變、更正版本、包間付款與改收款人的限制。原結算回執只有在同群版本與必要同 actor／revision audit 可證明時遷移，原 bytes 不變。
- 圖片先經群／活動／版本引用驗權，再讀共用內容摘要儲存；沒有依 digest 直接讀圖的入口。原 inline QR／receipt blob 與已保存圖片引用都保留。群圖片描述使用 canonical API 路徑；圖片回應明確 private/no-store。本人私人收款碼只按本人 ownership 使用，重用歷史群收款碼要求原發布人；共用帳號不供應其他群圖片准入。

新群結算 8 項測試、原結算與舊協議 40 項回歸通過；財務／分房／認領／協辦／資料庫隔離／bot producer 共 10 個檔案、113 項通過。新增舊 inline 圖片測試第一次 fixture 漏建 receipt 的父層 settlement detail，補齊有效快照後整組重跑通過。TypeScript、328 個 HTTP 邊界／contracts、115 個 browser bindings、固定錯誤／analytics 及 API／前端／bot 建置通過。HTTP 工具的 permissionBindingsComplete／openapiComplete 仍為 false，未宣稱完整權限或 P6 驗收。

從同日清理正式副本新建結算候選，29 場可存取活動的最新帳單、3 個既有逐人帳單版本及 4 筆付款圖片描述與原服務一致；原活動、名冊、成分、詞條、4 場活動投影、5 份分房來源及財務比較仍通過。群 B 在既有本機記錄／申報／確認後發布逐人結算並查回，原群 72 張表摘要不變、外鍵有效且沒有投遞。沒有擷取正式外部圖片檔案，因此描述與歷史快照比對不代表真實舊圖片內容／UI 驗收；圖片內容與 inline fallback 由最小隔離案例驗證。既有草稿／認領／非空財務的資料數量限制仍維持前批紀錄。

私人收款碼從群歷史保存到個人庫的來源授權、舊 URL／原請求恢復、投票與其他群資料／保全、前端／切換／草稿／PWA、bot 消費者及實際版本組合仍需完成。候選保持 `releaseEligible:false`，schema 20 runtime 防護維持啟用。

## P2 接入進展：私人收款碼的群歷史來源授權

本批發布範圍為 `both`，僅本機開發與私人隔離副本驗證，沒有推送、部署、正式設定變更或真實投遞。

- 拆出共用帳號收款碼庫 registration，同一 app 只註冊一次全站本人庫。schema 19 使用原來源 reader；schema 20 使用群來源 reader，原 reader 明確拒絕 schema 20。這是 schema 適配，沒有固定原群 ID、預設群或公開來源 fallback。
- 原 source event ID 僅定位 group ownership，後續須具目前本群資格或指定活動准入、符合該群成分門檻，且為該版結算原發布人，才讀該版圖片引用。單純公開活動政策、同帳號另一群資格、群管理角色或共用 digest 都不供應來源權限。
- 原個人請求檢查／重試與 canonical committed replay 都重驗目前來源和私人碼 ownership；原 review token 加入來源權威 revision，撤權後重授亦須重新核對。保留原 source 輸入、201 legacy receipt、原 URL 和 bytes；保存後的個人庫仍屬本人，退出來源群不移除已保存的本人私人碼。本人圖片明確 private/no-store。
- 私人碼資料、圖片引用及回執同交易提交；必要回執失敗不留私人碼 metadata，不產生 bot 工作。

相關回歸 8 個檔案、90 項通過，涵蓋新群私人來源、原私人庫／個人恢復、群結算／入口／協辦／認領及資料庫隔離；TypeScript、328 個 HTTP contracts／邊界、115 個 browser bindings 與 API／前端／bot 建置通過。新 fixture 初次誤用活動建立模組及舊 source ID 格式，修正有效來源後通過；原圖片測試的快取標頭預期同步為 private/no-store。未宣稱本批已重新完成完整全套或 P6。

以同日已清理正式副本新建私人候選，74 個帳號的私人庫投影與原服務一致，共 5 張既有私人碼；原活動、成分、詞條、4 場活動投影、5 份分房來源、29 場財務 views、3 個歷史 detailed bill versions 與 4 筆付款圖片描述比較仍通過。新群發布結算、從其歷史保存本人碼後，原群 72 張表摘要及其他既有私人碼不變，沒有自動新增來賓群資格、外鍵有效且無投遞。驗證最初以記憶體 DB 測試檔案圖片保存而失敗，改為私人暫存 DB／圖片目錄後重跑通過並清除暫存，沒有修改來源／保存候選。舊外部圖片 bytes 仍未擷取，5 張真實私人碼只比較 metadata；新來源 bytes 使用本機最小隔離圖片，不宣稱真實舊圖片／UI 驗收。

時間投票、播放清單、本人參與、完整 legacy recovery、其餘群成分／設定／保全、前端切群／舊 URL／草稿／PWA、bot 消費者與實際版本組合仍需繼續完成。候選保持 `releaseEligible:false`，schema 20 runtime 防護未解除。


## P2 接入進展：群時間投票、定案與結果恢復

本批發布範圍為 `both`，僅本機開發、模擬 producer 與私人副本驗證，沒有推送、部署或正式投遞。

- 新增列表、詳情、管理讀取、結果查回、建立、投票與管理 7 個群 HTTP operations，總數為 335。建立意圖共用原群活動 intent 入口；舊資源導航加入 poll ownership 定位、驗權及 canonical 群 URL。
- 原投票 projection、票數與定案規則抽出共用，schema 19 仍供應原 reader。群版候選、票、歷史、bot、通知、回執與活動全在 SQL 限定同群。本群會員或明確公開政策可讀；公開投影沒有本人票或 owner 管理明細。只有本群會員可建立或投票，只有 owner 可管理；群 admin 與活動授權不供應投票權。
- 本人 ballot token 綁定群、投票、本人票與回執。其他人投票不使表單失效，同秒改票再改回則失效。重播與結果查回重新驗證目前帳號、群資格與 owner。回執及同群 poll 關聯在同交易保存；原 opaque vote/manage hash 維持 unresolved。
- 定案共用原安排檢查，在本群建立活動及 owner 同意／報名，不替投票者自動報名。通知只供應目前仍有本群資格的投票者，bot 使用同群 binding 與 canonical URL。保留 pending／sent／uncertain retry blocker；明確手動模擬重試另建工作，原模擬紀錄不改寫。
- 候選遷移只接入有同群 created history、actor、合法結果及 `poll-create-intent:` 協議的原建立意圖。原 bytes 保留，群 alias 由來源群及原 intent key 推導；不可辨識的原回執不猜操作。

相關回歸 10 個檔案、112 項通過，其中群投票 13 項；TypeScript、335 個 HTTP contracts／邊界、browser bindings、固定錯誤／analytics 與 API／前端／bot 建置通過。固定輸入全套回歸結果為 291 個檔案：289 個檔案／4,587 項通過，2 項失敗，不能宣稱全套通過。HTTP access 測試原數量写死為 10，群投票新增兩個 optional-scoped-device 入口後失敗；改為分別核對原 10 個及兩個新群入口，與群投票共 2 個檔案／28 項重驗通過。另一項舊 reset retirement 保全流程失敗，單獨重跑在不同 stage 再現，仍須釐清，未削弱保全驗證。

以同日清理正式副本新建獨立投票候選，1 場既有投票的投影與原服務一致；原活動、成分、詞條、4 場活動投影、5 份分房來源、29 場財務 views、3 個歷史帳單版本、4 筆付款圖片描述，以及 74 個帳號／5 張私人收款碼 metadata 比較仍通過。新群建立、投票、定案及查回通過，活動屬於本群，原群 72 張表摘要不變，外鍵有效且無投遞。既有草稿／claims／非空 finance 仍為 0 筆；舊外部圖片 bytes 未擷取，不宣稱這些真實非空流程或 UI 驗收。

播放清單、本人參與、完整 legacy recovery、其餘群成分／設定／保全、前端／舊 URL／草稿／PWA、bot 消費者與實際版本組合仍須繼續完成。候選為 `releaseEligible:false`，schema 20 runtime 防護保持啟用。


## P2 接入進展：群活動歌單、來源複製與結果恢復

本批範圍為 `both`，只有本機開發、隔離 HTTP 與私人副本驗證，沒有推送、部署或實際投遞。

- 新增群歌單、搜尋、封面、公開歌單解析、寫入及完整結果查回 6 個 HTTP operations，總數為 341。原 selected／proposed 可見性、本人／未認領同行回覆權、會唱／想唱統計、NFKC 去重、200 首限制、revision、曲目身份及複製不帶回覆等規則抽出共用。原 schema 19 reader 保留原行為，明確拒絕 schema 20。
- 群版 settings／songs／people／replies 及提交歸屬在 SQL 限定群與活動。姓名只取本群 profile 或該活動保存名稱；群 admin 不授予活動 schedule 權限。原本人私人歌曲庫仍由帳號持有，不因這批歌單操作而更改。
- 複製只准同群來源，另建立來源活動的 sealed context，重新驗證來源資格、活動准入與成分政策；不能把目的活動來賓准入擴成其他活動或群資格。撤銷來源准入後，原複製回執也不能查回。
- 非同步搜尋、封面與解析在 await 前後核對帳號、原群權威、政策及目前活動准入。封面只回仍可見的曲目，解析另核對目前寫入 scope、投稿權、開啟／鎖定與生命週期；不保存歌曲或產生 bot 工作。
- 寫入、回執與同群歌曲／人員／來源關聯同交易保存。群回執關聯禁止替換及更新；舊不透明 playlist hash 維持 unresolved。精確重播、完整結果與共用活動結果查回重驗目前原指令權限，包括已移除的本人候選投稿、認領後同行 ownership 與管理角色撤銷。
- 舊資源導航在 ownership locator 前驗 account scope，活動／投票不存在時也不跳過 stale account 檢查；缺失與無權資源仍回一致不可存取結果。

原歌單及导入抽取回歸 2 個檔案／37 項通過。新群歌單與資料庫隔離 2 個檔案／21 項通過；本批相關回歸 10 個檔案／114 項全部通過，涵蓋原歌單／導入、群投票／帳本／結算／認領、HTTP access、資料庫隔離與 bot producer。TypeScript、341 個 HTTP contracts／邊界、browser bindings、固定錯誤／analytics 及 API／web／bot 建置通過。初次群測試 fixture 重複本人報名、撤權後仍生成寫入 scope、以及撤權錯誤預期不符，修正後重跑通過。上一批全套中的舊 reset retirement 案例最新獨立重跑 3 項通過，額外隔離 diagnostic 的三個 stage 也通過；先前不同 stage 失敗原因尚未確定，沒有更改保全流程或將全套改記為通過。

從同日清理正式副本建立新的歌單候選，29 場可存取活動的歌單投影與原 schema 19 reader 一致；其他已接入活動、成分、詞條、投票、帳本、結算、圖片描述及私人庫比較仍通過。新群建立投票、定案、開啟歌單、原子批次導入及本人回覆／結果恢復後，原群 72 張表摘要不變，外鍵有效且無投遞。驗證腳本最初誤以導入結果必指向最後新增曲目，修正為依 result songId 查回（重複曲目亦可回既有 ID）後重跑，未改來源或候選。具體既有歌曲／回覆數量保存在私人報告；本批沒有 UI 驗收，也不替代真實非空資料不足的草稿／claims／finance 與舊圖片 bytes 驗收。

本人參與、完整 legacy recovery、其餘群成分／設定／保全、前端切換／舊 URL／草稿／PWA、bot 消費者及實際版本組合尚未完成。候選仍為 `releaseEligible:false`，schema 20 runtime 防護維持啟用。


## P2 接入進展：群參與紀錄與本人出席

本批發布範圍為 `both`，只有本機開發與私人副本驗證，沒有推送、部署或投遞。

- 新增群參與總覽、成員紀錄及本人紀錄 3 個 HTTP operations，總數為 344。原活動成團、已結束／預計結束、臺北開始日期、期間／分類、確定出席、缺席排除、未認領人數與分頁規則抽出共用；schema 19 adapter 保留原識別及行為，拒絕 schema 20。
- 群版活動、成團門檻、人員與 invitation access 在 SQL 限定同群。期間／分類與人數從該群資料計算；成員 hash 加入群 ID，不能沿用另一群 hash 查人。名稱使用本群 profile 或活動保存名，帳號抹除仍從公開成員統計移除。
- 個人紀錄要求目前群資格、實際 attendee user_id、confirmed／非 absent，且仍具邀請活動准入；owner、協辦、manager、同名或 payer 不算出席。活動來賓權威不能查整群參與紀錄或本人群列表。公開讀取須有該群明確政策並通過成分門檻。

原流程抽取回歸 12 項通過，原與新群參與 2 個檔案／19 項通過；本批相關回歸 10 個檔案／93 項通過，包括群入口／歌單／投票／認領／帳本、HTTP access、資料庫隔離與 bot producer。TypeScript、344 個 HTTP contracts／邊界、browser bindings、固定錯誤／analytics 與 API／web／bot 建置通過。首次 build 因測試 helper 將空匿名 headers 推斷成完整登入 headers 而 typecheck 失敗，修正型別後重新建置通過。

同日清理副本另建參與驗證候選，18 場既有活動、114 人次、46 位已綁定參加者的統計與原服務相同，本人紀錄亦一致。29 場活動歌單（2 首既有歌／2 筆回覆）及前批活動、成分、詞條、投票、結算、圖片描述、私人庫比較仍通過。新群完成建立／投票／定案／歌單操作並轉為本機過往活動後，其參與與本人紀錄只含本群活動，原群 72 張表摘要不變，外鍵有效且無投遞。既有草稿／claims／非空 finance 仍為 0，舊外部圖片 bytes 仍未擷取；未宣稱 UI 或完整版本組合驗收。

完整 legacy recovery、其餘群成分／設定／保全、前端切群／舊 URL／草稿／PWA、bot 消費者與實際版本組合尚未完成。候選保持 `releaseEligible:false`，schema 20 runtime 防護不解除。

## P3 接入進展：成分欄位、聯絡 QQ、群稱呼與結果恢復

本批發布範圍為 `both`，僅本機開發與隔離候選驗證；沒有推送、部署或正式投遞。

- 新增 5 個群 HTTP operations，總數為 349：本人欄位與聯絡 QQ 讀寫，以及 selection／fields／contact 操作結果查回。姓名、備註、性別公開規則、聯絡來源、revision 與群 epoch 沿用既有契約，SQL、歷史與回執限定群。保留原匯入超長欄位的未更動值、Unicode 正規化、固定 legacy 聯絡及 orphan reservation；查重只在同群進行。
- 群稱呼與成分名稱兩個入口共用同一更新規則。只修改該群 profile，不改共用 `users.nickname`、身份、報名人員或付款責任；同群受影響名冊與管理人名稱保存 event revision／audit。原關閉公開同步時的 bot skip 行為以同群 SQL／optional savepoint 保留，不新增廣播。
- 群稱呼歷史一般操作不可改寫、替換或刪除；帳號註銷清除本人全部群稱呼及名稱歷史，不刪其他成員。擴大回歸曾發現新歷史 FK 阻擋註銷，已改為引用群資格身份並在既有註銷交易內清除，原參加者隱私回歸重新通過。這不是全部群成分刪除／恢復流程已接入的宣告。
- 同一交易保存欄位、群稱呼、名冊 audit、結果與 profile 關聯；任何必要寫入失敗皆回滾。精確重試回傳原結果，不覆蓋後續編輯；查回重新驗證本人目前群資格、active profile、ownership 與 epoch。錯群、他人、撤權、退役或移交不能讀取原私人內容。無法辨識的舊 opaque 回執仍保全，不猜測其 operation。

新增群欄位／聯絡／稱呼／註銷邊界 12 項通過；相關回歸共 19 個檔案、135 項通過，涵蓋原欄位、聯絡、稱呼、群資格、名冊／邀請／認領／協辦、bot producer、遷移與 HTTP／browser contracts。TypeScript、349 個 HTTP contracts／OpenAPI、117 個 browser bindings 及 API／web／bot 本機建置通過。權限 metadata 生成仍標明 `permissionBindingsComplete:false`／`openapiComplete:false`；完整 runtime 及全套穩定驗收尚未完成。

以同日已清理的一致性正式副本重新建立獨立候選，68 位有效本人 profile 的欄位及聯絡讀取均與 schema 19 原結果一致。新群保存成分欄位、聯絡、透過兩個入口改名與結果查回後，原群 72 張表摘要不變，共用帳號名稱不變，外鍵有效，沒有正式投遞。既有活動／帳務／結算／投票／歌單／參與／私人碼比對也通過；真實舊草稿與非空 finance entries／reports 仍為 0，舊外部圖片 bytes 未擷取，不能宣稱這些真實內容或 UI 已驗收。私人候選／報告保留於忽略版控目錄，仍為 `releaseEligible:false`。

schema 20 runtime 防護保持啟用。後續仍須清理活動來賓名稱的全站 fallback、其餘成分與保全領域、完整 legacy／前端／bot 入口及成套驗收；目前不可開放正式第二群。

## P2／P3 接入進展：活動來賓與管理人名稱來源

本批發布範圍為 `both`，沒有推送、部署或正式投遞。

- 活動 actor／owner／協辦／manager 名稱改用統一來源：本群 profile、該活動實際 user_id 參加者保存名、該活動已接受管理邀請的 target_name；無資料時使用固定標籤。不讀全站帳號暱稱，也不引用另一群或另一場活動的姓名。同名不作為身份、群資格、報名或付款責任證據。
- 邀請接受與認領請求沿用其明確 token 的目標名稱；有本群 profile 時使用本群稱呼。pending claim 的 requester 顯示讀取同群／同活動／同 claim 的保存 audit，不從共用帳號改名取得新內容。保留認領核對與受邀來賓的資源權限，不增加群资格。
- 名稱規則接入草稿／安排、capabilities／協辦／交接、報名／名冊、邀請／認領、帳務付款人與結算收款人，並移除成分／分房來源的全站名稱 fallback。已發布結算、付款來源與歷史 actor 保存值不改寫。

新增 5 項跨群／跨活動名稱、邀請／交接／認領與身份邊界測試通過；與協辦、邀請、認領、帳務及結算相關回歸 6 個檔案、46 項通過。既有同名交接測試改以該群邀請名稱建立同名條件，仍驗證原 owner_id／新 owner_id audit、撤銷其他邀請與原發起者撤權。TypeScript、HTTP／browser contracts 及 API／web／bot 本機建置通過；整套回歸另行記錄。

在前批私人候選的全新臨時副本重新驗證，68 份本人欄位／聯絡、4 場可管理活動、29 場帳務／歌單、3 版詳細結算、既有投票與參與統計等原讀取仍一致；新群邀請／協辦／認領及後續操作通過，原群 72 張表摘要不變。來源與候選未改動；沒有新增真實非空 finance／舊草稿／外部圖片 bytes 或 UI 驗收證據。完整 legacy／其餘 P3／前端／bot runtime 及成套版本組合仍待接入，runtime 防護保持啟用。

本次默认並行完整回歸在多個原保全／恢復檔案出現大量失敗，已停止該次執行（exit 130），沒有記為完整回歸完成。改以 `--maxWorkers=1`，保持測試內容與 timeout 不變，重跑最早失敗的 generations／source rebase／board account merge，並加入先前不穩定的 retired reset proofs；4 個檔案、119 項全部通過。結果支持並行負載可能影響測試，但失敗根因尚未完全證明；其餘完整回歸仍須重新完成，不宣稱全套穩定通過。

## P3 接入進展：群成分配對、查找、比較與分享

本批發布範圍為 `both`，只有本機實作與隔離副本驗證，沒有推送、部署或實際投遞。

- 加入配對、卡片、比較、QQ／舊識別查找與本人分享 6 個群 HTTP operations，總數為 355。詞條、選擇、權重、來源排序、群稱呼、聯絡與成分身份在 SQL 限定群；同帳號及相同聯絡 QQ 可在不同群對應不同成分。保留 rare／familiar 排序、稀疏結果及首位配對備註規則，分享不輸出備註或性別。
- 讀取要求目前群資格，卡片及比較另需有效本人成分與群成分門檻。活動來賓授權不能讀整群配對、查找或頭像；頭像只從本群有效 profile 關聯到目前 QQ app 的安全圖片來源。本人可讀私人性別，其他人只讀公開性別；退休或已抹除成分不進入查找或配對。
- POST 比較／查找仍檢查 Origin、CSRF、帳號及群 scope，但不建立回執、成分或 bot 工作。canonical GET 只接受正式 profile ID；聯絡 QQ 與 legacy alias 保留在明確查找輸入。錯群與不存在的 profile 使用同一結果。

新群配對與權限邊界 8 項通過，原配對／聯絡／分享／頭像、群欄位／分房、HTTP／browser／domain 相關回歸 12 個檔案、68 項通過；該回歸執行時新增案例尚為 6 項，補充的 2 項另於整檔重跑驗證。TypeScript、355 個 HTTP contracts、browser bindings、固定錯誤／analytics 及 API／web／bot 建置通過。補驗 fixture 最初漏填 event access 時間；私人驗證最初未接入原成分門檻，均修正測試設定後重跑，未削弱 runtime 權限。

同日清理正式副本在全新私人暫存資料庫核對：68 個有效本人帳號、130 次首位卡片／比較及 6 次成分門檻拒絕結果與原 schema 19 一致；先前欄位、活動、投票、歌單、參與、帳務、結算及私人庫比對亦通過。新群操作後原群 72 張表摘要不變、外鍵有效，來源與保存候選不改。真實非空草稿／finance、舊外部圖片 bytes、UI 及完整版本組合仍未驗收。

其餘群成分／詞條管理／保全、完整 legacy recovery、前端與 bot runtime 仍須接入。schema 20 runtime 防護保持啟用，候選維持 `releaseEligible:false`，不可開放正式第二群。

## P3 接入進展：群詞條目錄、自建詞條與選用鎖

本批發布範圍為 `both`，只有本機修改與私人副本驗證，沒有推送、部署或正式投遞。

- 新增完整目錄、詞條選取者、本人自建清單與詞條寫入 4 個群 HTTP operations，總數為 359；成分結果查回擴充為包括詞條建立／修改／刪除。原分類、譯名投影、Unicode 排序與 revision 計算抽為共用純函式，schema 19 原 adapter 保持行為。
- 所有目錄、聯絡、名稱、譯名文件、來源建立清單、數量與建立時間都在 SQL 限群。保留原 2／8 配額、來源建立清單與編輯 ownership 的差別、類型修改規則及刪除後釋出名額。首次自建可建立本群空白成分，保留空選擇，不修改全站姓名或其他群成分。
- 群選用鎖讀取同群 current selections、原生前後 audit 與已保存的匿名證據。選擇保存前後將證據在同交易保全；其他人撤回不解除建立者修改／刪除限制。讀取本身不寫入鎖。保留根資源 ID 歸屬不可變，同名詞條可在不同群獨立存在。
- 詞條、空白成分、必要回執與 profile 關聯同交易保存；任何必要結果保存失敗整筆回滾。精確重播及結果查回重新驗證目前群資格、本人 ownership 與 epoch，不覆蓋後續修改；已刪詞條的原結果可查回，撤權或移交後拒絕。原 opaque 回執保持未辨識，不猜操作。
- 加入獨立 `publicMusicCatalog` 政策及僅供目錄的 sealed authority。來源遷移保留原公開目錄，新群預設關閉；公開目錄不能查成員聯絡、詞條選取者或活動。政策 revision 變更使舊 authority 失效，登入且有本群資格仍可讀本群目錄。

原詞條／統計／群欄位與新隔離案例 4 個檔案、42 項通過；補充同群 audit 證據後，群詞條／資料庫隔離 2 個檔案、21 項通過。其他相關回歸 15 個檔案初次為 96 項通過、1 項失敗：新群預設政策新增欄位後的完整物件預期未更新，補上明確 `publicMusicCatalog:false` 後整檔通過，未刪減原隔離斷言。TypeScript、359 個 HTTP contracts／邊界、117 個 browser bindings、錯誤／analytics 產物及 API／web／bot 建置通過。新測試曾誤把管理角色當成 users 欄位、使用不允許的空成分保存與跨群重用根 ID，均修正 fixture／操作步驟並重驗。

以同日清理來源重建最新獨立 schema 20 候選，完整目錄、74 個帳號自建清單及 762 次詞條選取者讀取與原 schema 19 結果一致；68 個帳號配對／分享、130 次卡片／比較與原活動等先前驗證仍通過。新群建立詞條、精確重試及查回後，原群 72 張表摘要不變、外鍵有效、無正式投遞。來源與保存候選保持不變；真實非空舊草稿／finance、舊圖片 bytes、UI 與實際版本組合尚未驗收。

其餘群成分／管理／保全、完整 legacy、前端與 bot runtime 仍待接入。runtime 防護未解除，候選 `releaseEligible:false`，不能開放正式第二群。固定提交 `25e1567` 的普通 archive 回歸已中止（exit 130）：測試呼叫 Git 時誤認父工作樹，後段 legacy snapshot 失敗；另有 reset recovery 失敗根因未證明。已改在固定 `027ab29` 的真實 detached Git 工作樹執行單 worker 全套，待完整結果記錄。

## P3 接入進展：群同好圈子、趨勢與抽樣

本批範圍為 `both`，只有本機實作及私人副本驗證，沒有推送、部署、啟用正式排程或 QQ 投遞。

- 新增群圈子、趨勢與新增成員 3 個 HTTP operations，總數為 362。圈子 SQL 只讀該群必要名稱、詞條與選擇，備註／聯絡／性別／授權資料不進入 worker。保留原傳遞連結、門檻、同名排序與獨立成員規則；worker 使用原隔離環境、時間／記憶體限制與斷線取消。
- 圈子與分房共用既有每群一項、全站兩項的計算預算。worker 結束後重新驗證原 sealed authority、帳號、群 scope、本人 profile、epoch 與全部來源摘要；撤權後重授、政策／名稱／詞條／選擇／身份變更使遲到结果失效。另一群變更不使本群結果失效，讀取不寫入資料。
- 趨勢只讀本群來源排序、歷史聚合、有效成分及原建立時間。公開目錄政策同時控制其統計／趨勢聚合，不供應成員身份；新增成員名稱與頭像另要求本群資格、有效本人成分與群門檻。保留原浮點 24 小時、整數顯示／七日計數及來源歷史規則，抹除成員只移除 live count 與身份，不重寫歷史聚合。
- 抽樣加入同連線 sealed 的內部 `music_trend` 排程 authority，不能由會員／公開／活動／partner context 或複製物件取得。每群在 IMMEDIATE 交易內保存僅含詞條計數的樣本，保留半小時門檻、時間回退／間隔／啟動去重與 48 筆上限；錯誤只記錄該群，其他有效群繼續，停用群跳過。舊 schema 19 sampler 保留原流程；新群 sampler 尚未在 runtime 啟動，schema 20 防護維持啟用。

圈子與原 worker／遲到結果回歸 3 個檔案、32 項通過，相關原圈子／分房／計算／契約等 8 個檔案、56 項通過。群／原趨勢 2 個檔案、17 項通過。最終整合回歸 11 個檔案、98 項全部通過；TypeScript、362 個 HTTP contracts／邊界、117 個 browser bindings、固定錯誤／analytics 與 API／web／bot 建置通過。曾修正圈子只讀型別及缺少 import、測試健康回應格式、測試停用函式名稱；整合測試初次的 analytics 生成檔落後路由更新，重建後整套重跑通過，未修改斷言或 timeout。

私人候選的全新暫存副本比對原群 4 種圈子門檻、完整趨勢與 68 次新增成員讀取，結果與原 schema 19 一致；前批 74 個自建清單／762 次選取者、配對／欄位／活動／帳務等比對仍通過。新群圈子、趨勢讀取及去重抽樣通過，原群 72 張表摘要不變、外鍵有效、無正式投遞；來源與保存候選不改。仍沒有 UI、真實非空舊草稿／finance、外部舊圖片 bytes 或實際版本組合的完整驗收證據。

其餘群找搭子／詞條管理／番劇／保全、完整 legacy、前端與 bot runtime 尚未完成。固定 `25e1567` 的普通 archive 回歸已中止，改以固定 `027ab29` 的真實 Git 工作樹執行單 worker 全套；已有舊 board account merge、source vault 與 account business 測試失敗，結論待整套結束，未將以上相關回歸冒稱為全套。候選維持 `releaseEligible:false`，不可開放正式第二群。

## P3 接入進展：群找搭子與管理刪除

本批範圍為 `both`，只有本機實作與私人副本核對，沒有推送、部署或正式投遞。

- 新增群發布、列表／歷史／詳情、群管理列表／詳情／刪除與管理結果恢復 8 個 HTTP operations，總數為 370；本人結果恢復新增發布 acknowledgment。SQL、TTL 歸檔、500 筆歷史裁切、ordinal、本人冷卻、名稱／聯絡來源與頭像全部限定本群。保留浮點期限、24 小時邊界與未觸動的匯入歷史；群管理可無成分，只有目前本群角色可管理。
- 匯入文件與平台來源 map 之間新增不可改寫的來源對應。更新 map 須符合來源群、原根資源 ID、原 map target／digest 及同群文件；另一群相同 kind／position 或同群重用刪除位置都不會改寫來源紀錄。profile erasure 的找搭子 trigger 也使用此邊界，只刪本群作者的內容、副本及最後發布時間。此項不代表完整群隱私恢復已接入。
- 發布／刪除、body-free audit、回執與同群結果關聯同交易保存；任何必要保存失敗整筆回滾。精確重試不重發，刪除後可查回 acknowledgment；本人恢復重驗原 profile ownership／epoch，管理恢復重驗本群管理角色。撤權、移交、退休與錯群拒絕，原 opaque hash 不猜操作，所有新入口 no-store。
- 統一路由參數上限提高至 256，配合既有 path 契約逐項驗證；128 字元的來源 ID 不再先被 router 的 100 字元預設值擋下，沒有另設原群路由或預設群。

新增 12 項隔離案例通過；原找搭子／完整權限矩陣、群詞條／欄位、資料庫遷移與成分門檻相關回歸 8 個檔案、142 項全部通過。初次新測試誤用不存在的 cohost 表、忘記 erased profile 必須解除帳號，並揭露 router 長度不足；修正 fixture 與 router 後重跑。TypeScript、370 個 HTTP contracts／邊界、117 個 browser bindings、錯誤／analytics 產物及 API／web／bot 建置通過。

以同日清理正式副本重新建立獨立候選：1 筆既有找搭子、204 次列表／歷史／詳情讀取與原 schema 19 一致；原配對、詞條、圈子／趨勢、活動、帳務、結算、參與及私人庫比較亦通過。先完成兩邊相同的來源歸檔，再保存原群基準；新群發布、精確重試、刪除及兩類結果查回後，原群 72 張表與平台來源 map 不變、外鍵有效、沒有正式投遞。來源與保存候選不改；真實非空草稿／finance、舊外部圖片 bytes、UI 及實際版本組合尚未驗收。

固定 `027ab29` 的完整回歸仍在獨立 Git 工作樹執行，已有 3 個舊保全測試失敗；其中 altered metadata 單項重跑通過，尚未確認全套失敗原因，未改斷言或 timeout。其餘群管理／番劇／保全、完整 legacy、前端及 bot runtime 尚待接入。schema 20 runtime 防護保持啟用，候選 `releaseEligible:false`，不可開放正式第二群。

## P3 接入進展：群管理詞條與根資源歸屬保全

本批範圍為 `both`，只有本機實作、隔離 HTTP 及私人副本驗證，沒有推送、部署或正式投遞。

- 新增群管理目錄、建立／修改／合併／刪除及結果恢復 3 個 HTTP operations，總數為 373。詞條、成分選擇、建立清單、譯名／別名與 revision 來源全在 SQL 限定群；只驗目前本群 admin，管理員可無成分且不受會員自建配額限制。全站管理、公開目錄與活動來賓權威不能管理群詞條。
- 保留合併時的熟悉度、選擇順序、建立清單與 ownership 差別、類型／分類及目標譯名；歷史匿名選用鎖在合併前後保存，必要時轉移到目標。別名超出上限整筆拒絕，不截掉既有資料。同交易保存業務變更、body-free audit、結果與同群 audit 關聯；任何必要保存失敗全部回滾。
- 精確重播及查回重新驗本群 admin 與原 audit metadata；來源及目標後來刪除仍能查回原 acknowledgment，不重新執行合併。所有入口 no-store，不產生 bot 投遞。
- 新增永久、追加式根資源歸屬 ledger；遷移捕捉各群表單一 id／seq 根的原歸屬，新建根在同交易保存，根 ID 不可改名，刪除後不能跨群重用。ledger 不存內容，不依賴可刪根的 FK；同群既有 UPSERT 保留。詞條來源 map 更新須在來源根刪除前取得同群歸屬證據。

群管理與資料庫隔離 2 個檔案、21 項通過；管理詞條／原管理／群詞條／欄位／找搭子／資料庫／選用鎖／統計 8 個檔案、79 項通過；再驗活動／草稿／协辦／歌單／找搭子／管理／群入口與 bot producer 8 個檔案、65 項全部通過。後者包括修正完整政策預期缺少 `publicMusicCatalog:false` 的群入口案例。TypeScript、373 個 HTTP contracts／邊界、117 個 browser bindings、錯誤／analytics 產物及 API／web／bot 建置通過，未解除 schema 20 runtime 防護。

同日清理正式副本建立最新獨立候選，164 個既有管理目錄項與 schema 19 原服務一致；前批找搭子、詞條、成分、圈子／趨勢、活動／歌單／參與／帳務／私人庫比對亦通過。新群建立、合併、刪除、精確重試、查回及刪後跨群重用拒絕後，原群 72 張表、原群根歸屬 ledger 與平台來源 map 不變，外鍵有效。私人驗證腳本修正合併後詞條總數及 main／sub 建立清單預期後通過，未改 runtime 或來源。真實非空草稿／finance、舊外部圖片 bytes、UI 與實際版本組合仍未驗收，候選保持 `releaseEligible:false`。

固定 `027ab29` 的獨立 Git 工作樹完整單 worker 回歸已完成：299 個檔案中 295 通過、4 失敗；4,667 項中 4,663 通過、4 失敗。3 個舊保全案例為原 5 秒 timeout，另 1 項為上述政策完整物件預期；主工作樹已修正並整檔通過。3 個超時檔案正在固定提交重跑，保持原斷言及 timeout，不能將相關通過或重跑冒稱一次全套通過。其餘群番劇／claims／保全、完整 legacy、前端與 bot runtime 尚待接入，不能開放正式第二群。

## P3 接入進展：群番劇、觀看標記與同好匹配

本批範圍為 `both`，只有本機實作、隔離 HTTP 與私人副本核對；沒有推送、部署或正式投遞。

- 新增群番劇目錄／詳情、搜尋、本人觀看與會唱標記、分享、同好匹配、主題曲搜尋／預覽、建立／修正及結果恢復 11 個 HTTP operations，總數為 384。作品、歌曲、關聯、音樂詞條連結、個人標記、分享、觀看人數與同好全部在 SQL 限群；名稱與成分連結只取本群資料。撤銷資格或關閉帳號後不計入同好與觀看人數。
- 新增獨立 `publicAnimeCatalog` 政策及專用 sealed authority；來源遷移保留原匿名目錄，新群預設不公開。公開權威只提供作品資料，觀看人數為 null，不能查本人標記／同好、取得編輯權或存取成分／活動。詞條修正只用本群建立者或目前群 admin，不使用全站 admin。
- 保留作品／歌曲身份去重、曲目用途與排序、手動名稱、觀看進度／喜好、分享與會唱程度。來源匯入與更新只取得作品 metadata／關聯；歌曲匯入仍需非空明確勾選，stable key 綁定來源、歌曲欄位與 attribution。音樂連結與歌曲關聯不能指向另一群。
- 所有 provider await 在成功與失敗後重驗原 sealed authority、帳號／寫入 scope 及編輯者／來源完整快照；撤權再重授、session 撤銷及同群來源更新會拒絕遲到結果，另一群修改不使本群結果失效。
- 寫入、群回執及 body-free operation 證據同交易保存；根引用以複合 FK 指向永久同群歸屬 ledger。必要保存失敗全部回滾；精確重播與查回驗目前群資格／編輯權及原結果 metadata，不重新 fetch、不覆蓋後續修正。本人番劇是帳號在該群的紀錄，不用成分 ownership 作為權威。舊 opaque 回執不猜操作，全部新入口 no-store，不產生 bot 工作。
- 原番劇純函式抽出共用；schema 19 原 adapter 保留行為，明確拒絕 schema 20。完整 API runtime 防護仍啟用，候選測試只組裝已接入的群模組。

新增 17 項群隔離案例；原與群番劇 2 個檔案、50 項通過。群番劇／原番劇／群入口／詞條管理／群詞條／欄位／活動／資料庫隔離／bot producer 最新相關回歸 9 個檔案、109 項通過。首輪曾發現群稱呼查詢使用錯誤表名、對帶 command／revision 的歌曲輸入重做 strict parse 而拒絕正常操作，已修正；測試直接改名未增加 revision 的 fixture 也改用正常群稱呼操作。新增政策的完整物件預期同步更新，沒有刪減隔離斷言或修改 timeout。TypeScript、384 個 HTTP contracts／邊界、118 個 browser bindings、錯誤／analytics 產物及 API／web／bot 最新建置通過。

同日已清理的一致性正式副本重建獨立候選：110 部既有作品、74 個帳號共 222 次目錄／本人／同好讀取與 8,140 次詳情讀取全部與原 schema 19 一致。前批管理目錄、成分、找搭子、圈子／趨勢、活動／歌單／參與／帳務／私人庫核對亦通過；新群新增作品、觀看／分享與查回結果後，原群 72 張表、根歸屬 ledger 及平台來源 map 不變，外鍵有效，沒有正式投遞。來源與保存候選未改動。仍無真實非空草稿／finance、舊外部圖片 bytes、UI 或實際版本組合的完整驗收證據；私人報告保持 `releaseEligible:false`。

固定 `027ab29` 的 3 個超時保全檔案已保持原斷言及 timeout 在同一獨立 Git 工作樹重跑：3 個檔案、146 項全部通過，測試工作樹已清理。首次全套仍記錄 4 項失敗；重跑通過不等於一次全套通過。群 claims／管理成分／設定／保全、完整 legacy、前端與 bot runtime 尚未全部接入，不能開放正式第二群。

## P3 接入進展：群成分認領、管理移交與 PIN

本批發布範圍為 `both`。使用者已要求繼續到符合部署條件；以下是持續開發的驗證紀錄，沒有推送、部署或正式 QQ 投遞。

- 加入群成分搜尋／詳情、關聯預覽／移交、PIN 重設／查回、兩種歷史及管理結果恢復 9 個 HTTP operations，另加入群認領 session／狀態／開始／完成／取消 5 個 operations。所有成分、選擇、聯絡、稱呼、資格、epoch、證據及結果均限群；管理移交只接受已有本群有效資格的目標，保留不覆蓋、明確解除與 no-op 行為。群管理與內部 proof retirement 都重新檢查本群角色／profile ownership；全站管理權不授予群管理能力。
- PIN 不授予名單制群資格。既有 `self_join` 政策允许訪客取得僅供找回／加入的 sealed admission 權威，不能讀群業務；本次 QQ 授權及最終確認完成後才同交易加入並關聯。`listed` 預設維持資格名單限制，撤權／離群不能藉 PIN 或 OAuth 恢復。OAuth 明確攜帶 group ID 與 claim ID，返回 canonical 群路徑，不使用可變「目前群」或 union_openid。schema 20 全站 session 不讀群門檻／epoch／管理角色，無群名稱註冊維持拒絕，待明確群註冊入口接入。
- 認領保存群、政策與資格 revision proof，每階段重驗 profile／PIN／ownership／epoch／目標與本次 OAuth。撤權再重授、PIN／政策變更、session 撤銷及十分钟過期均失效；失效狀態不輸出 profile／稱呼／QQ。已取消／刪除的 intent ID 由永久根 ledger 阻止重用，避免舊確認頁完成另一份認領。開始／取消只清本群 proof；全站登入輪替／登出仍清該裝置全部群 proof，保持帳號安全邊界。
- QQ 猜 PIN 計數按群，遷移保留來源群既有計數；IP 防濫用保持全站。錯 PIN 與後續業務衝突先獨立消耗次數。PIN 操作的冪等簽名使用獨立持久密鑰，重啟或 CSRF secret 輪替不改簽名；回執／audit／查回不保存 PIN 原文或單獨 PIN digest。
- 新增不可改写的 identity provenance，只有原群、table／row、payload digest 及來源 map target／digest 全部吻合才能標記平台來源 map。另一群相同 QQ／行號、刪後重建或變更原 payload 不取得來源權威。移交／認領只撤本群 proofs、epochs 與 member receipts；業務、audit、回執及結果證據同交易，必要保存失敗全部回滾。管理結果只回 acknowledgment，重新驗目前群 admin 與原 body-free history，精確重播不覆蓋後續移交。原 schema 19 成分管理／PIN／ownership／claims adapter 明確拒絕群候選。

新增群認領 15 項及群管理 11 項案例；最新群／原認領、群／原管理、群入口／欄位／番劇、資料庫隔離及原 auth 回歸 9 個檔案、125 項全部通過。曾修正 fixture 使用空 selections、membership history 欄位與 proof UPSERT trigger 衝突；來源 map 比對保持原斷言，沒有改 timeout。HTTP review 的 header 名稱先誤用 scheme 名，完整 OpenAPI 檢查拒絕，已改成實際 `x-group-scope` header；未削弱檢查。

最後將新入口接入現有 guarded 路由註冊，完整 `createApp` 的 schema 20 startup guard 保持原狀。HTTP runtime inventory 首次揭露遺漏的 14 個入口，已接入並保持逐項 equality 斷言；候選 factory 在註冊時不查資料，所有請求／OAuth hook 仍先檢查 schema 20。最終相關回歸含 HTTP contracts／access／完整 OpenAPI／response／browser bindings 共 14 個檔案、161 項全部通過；TypeScript、398 個 HTTP operations／邊界、118 個 browser binding files、固定錯誤／analytics 與 API／web／bot 建置通過。這不是最終全套回歸或完整 schema 20 runtime 驗收。

同日清理正式副本在全新 `candidate-claims-20261206-v2` 建立最新候選；初次指定的目錄已存在，工具拒絕覆寫，沒有修改舊候選。私人 verifier 在全新暫存 fileDB 比對 92 份既有成分、92 次 ownership history 與 92 次 PIN history，全部與原 schema 19 一致；此前番劇／詞條／活動／歌單／帳務等比對亦通過。新群受控 OAuth 認領、重播、PIN 重設、解除關聯及結果查回後，原群 72 表、根 ledger 與平台來源 map 不變，外鍵有效；正式來源與保存候選不改。沒有真實非空舊認領／草稿／finance、舊外部圖片 bytes、UI 或實際版本組合的完整驗收證據。

其餘群設定／外觀／保全、完整 legacy、前端與 bot runtime、最终完整回歸及成套升級／回退尚待完成。schema 20 完整 runtime 防護仍啟用，`releaseEligible:false`，不能開放正式第二群。

## P3 接入進展：群外觀與壁紙引用

本批發布範圍為 `both`，只有本機開發、隔離 HTTP 與私人副本驗證，沒有推送、部署或正式投遞。

- 加入外觀 manifest、群管理讀寫、操作結果、圖片及 digest 圖片 6 個 HTTP operations，總數 404。新增獨立 `publicAppearance` 政策；來源遷移保留公開外觀，新群預設關閉。專用 sealed authority 只讀 enabled 外觀引用，不授予群業務、成員或管理權限。管理讀寫、重播及查回只接受目前本群 admin；disabled 圖片只有目前本群 admin 可讀。
- 每張圖片由同群 item 引用驗權，manifest URL 必須包含同群與同 item，digest 不授權直接下載。共用 bytes 只有完全沒有群引用才收集；相同 digest 的既有資產不符合 mime／bytes 時拒絕，不能覆寫另一群共用資料。新增不可改寫的舊來源 URL 歸屬證據供後續通用 resolver 使用，未接入舊 alias runtime。
- 保留上傳、網站名稱、輪播設定、啟停、排序及刪除操作；revision 與 position 限群。await 解碼成功／失敗後重新驗原 sealed context、session、寫入 scope、admin 及本群完整外觀 revision。撤權再重授、session 撤銷及本群更新拒絕遲到結果；另一群更新不影響本群。精確重試不重做解碼，寫入、既有追加式 audit、receipt 與 operation evidence 同交易，必要保存失敗全部回滾。查回核對原 actor／command／item／revision，刪後仍可回 acknowledgment，不重複操作。所有新外觀／圖片回應 no-store，不產生 bot 工作。

新增 15 項隔離案例；原外觀／群外觀／群入口／資料庫隔離 4 個檔案、43 項通過。相關認領、成分管理、auth、番劇與 HTTP contracts／access／完整 OpenAPI／response 回歸共 12 個檔案、134 項全部通過。首輪發現遷移保留的既有 appearance audit trigger 與新增生成重名；保留既有 trigger 並移除重複生成。測試 fixture 的 snapshot 範圍及資產 size CHECK 也已修正，沒有刪減隔離斷言或改 timeout。TypeScript、404 HTTP operations、119 browser binding files、錯誤／analytics 與 API／web／bot 建置通過。

以同日清理正式副本建立全新 `candidate-appearance-20261206-v1`；私人 verifier 在新暫存 fileDB 完成前批業務比較與本批新群操作，原群 72 表、根 ledger 與平台來源 map 不變，外鍵有效。此副本既有壁紙 item／asset 為零，只證明來源外觀設定一致及合成圖片隔離，不能宣稱已核對舊外部壁紙 bytes。真實非空草稿／finance、外部圖片、UI、完整 runtime 及實際服務版本組合驗收仍待完成。

使用者要求持續做到部署條件，本批不是最終交付。schema 20 完整 startup 防護保持，候選 `releaseEligible:false`。下一步為明確群註冊／設定、保全、通用 legacy、前端及 bot 接入，再做完整成套驗收。

## P3 接入進展：明確群註冊與 QQ 准入

本批發布範圍為 `both`；只有本機實作、隔離 HTTP 與私人副本驗證，沒有推送、部署或正式投遞。

- 增加群註冊 session、名稱註冊及 QQ 開通 3 個 HTTP operations，總數 407。群路由明確帶 groupId，讀寫驗當前裝置／帳號與 sealed admission／member scope；`listed` 不授予未知帳號資格，名稱註冊另須 `self_join` 及 `nameRegistrationAllowed`。來源群註冊政策從原設定遷移，同一 handler 處理任何群。全站登入及 returnTo 不授權入群，schema 20 無群名稱註冊仍拒絕。
- QQ 開通證據固定保存原群／政策／資格 revision、authority、role、actor 及 device；callback 在 provider await 後重驗原權威，保存已驗證目標帳號／資格。全站 final confirmation 再驗原與目標 revision、綁定及帳號狀態，才同交易完成該群准入、identity、privacy consent、session rotation 與 audit。撤權重授、政策 ABA、session 撤銷、目標綁定／資格變更拒絕；另一群變更或導航不改目的地。停用／離群／註銷帳號不能藉此恢復，無 union_openid 前置依賴。
- 名稱註冊同交易建立帳號、該群 membership／profile histories、同意與 session，不授予其他群。proof 身份及已驗證目標不可改寫／替換；不能單獨刪掉群證據而保留其 OAuth attempt，只有刪除 attempt 才一併清除。cancel、失效回呼及過期不授予資格。新入口 no-store、returnTo 限同群 canonical 路徑；原 schema 19 註冊設定 adapter 加明確防護。

新增 17 項群註冊案例。群註冊／auth／claims／群入口／資料庫／外觀與 HTTP contracts／access／完整 OpenAPI／response 回歸 10 個檔案、112 項通過；加入 proof 刪除保護後，群註冊與 3 個契約檔案再驗 43 項全通過。曾因在 refined Zod schema 使用 omit 導致載入失敗，改由未加 refinement 的共用基底建構兩份 strict 契約；未修改既有斷言或 timeout。TypeScript、407 HTTP operations、120 browser bindings、錯誤／analytics 與 API／web／bot 建置通過。

同日清理正式副本重建全新 `candidate-registration-20261206-v2`，私人 verifier 在新暫存 fileDB 比較來源註冊政策及前批業務資料。新群名稱註冊、受控 QQ 新帳號開通與本批前所有操作後，原群 72 表、根 ledger 與平台來源 map 不變、外鍵有效；來源及保存候選不改。初次 verifier 的 updateGroupPolicy import 位置錯誤，修正為公開 database export 後通過。此驗證仍是部分 HTTP 組裝，沒有 UI、既有非空外部壁紙或實際服務版本組合證據。

仍須完成群／全站保全與恢復、通用 legacy、前端及 bot runtime，之後完整副本效果與成套升級／回退／全套回歸。schema 20 startup 防護與 `releaseEligible:false` 保持，本批不是部署交付。

## P3 接入進展：群成分刪除、重置與持久恢復

本批日期為 2026-12-07（Asia/Taipei），發布範圍 `both`；只有本機實作、隔離 HTTP、故障測試與 2026-12-06 清理正式副本核對，沒有推送、部署或正式投遞。

- 新增群本人隱私摘要／刪除／秘密回執、群管理成分刪除／整群重置預覽與執行／秘密回執共 8 個 HTTP operations，總數 415。本人操作驗本群資格、成分／revision／music epoch；管理操作驗目前本群 admin、完整本群資料快照及 DELETE／RESET。平台管理權不授予群管理能力。回執只回最小結果；本人秘密回執可在撤權後查回，管理回執仍須目前本群 admin 與寫入 scope，兩種 audience 不互通。精確重試不刪後來的新成分，所有新入口 no-store。
- v4 持久意圖固定 lineage、group、actor、根 ID 與歷史 document digest，沿用唯一 fsynced erasure journal，操作 marker 帶群，因此同 UUID 可分群使用。業務刪除、永久權威／根證據、管理 audit、秘密回執及 applied marker 同交易提交；任一必要保存失敗全部回滾，下一請求先恢復。append／fsync 不確定則持續拒絕操作，直到重啟核對。
- 已接受意圖在撤權／群停用後仍可依持久 sealed authority 完成，只刪指定群及捕捉的範圍。恢復拒絕外來 lineage／根、缺失／衝突 ledger，保留後來新增的詞條及同位置替換的歷史 document。舊無群意圖須在離線遷移前已完成並有相符 marker／回執，群 runtime 不猜原群或重播無群刪除。
- 保存匿名選用鎖；移除本群成分欄位、聯絡、歷史、認領／找回證據，撤本群 epochs／舊保存回執，保留 ID tombstone 與公開詞條並遮去建立者。整群重置亦清本群詞庫、找搭子、趨勢歷史及番劇歌曲的詞條連結。永久根刪除證據阻擋 UPDATE、REPLACE 及刪後重新插入復活。
- 補凍結成分來源歸屬，舊投影已不存在仍能核對並清原身份證據；來源 map 必須符合凍結 target／digest。回收的 QQ key 不能授權刪較新的身份證據或其他群相同 QQ。schema 19 隱私／管理刪除／來源刪除 adapter 明確拒絕 schema 20。

新增 20 項群刪除／故障／備份重播案例；群刪除／群成分管理／原隱私／資料庫隔離 4 個檔案、54 項通過。相關群詞條／找搭子／趨勢／番劇及 HTTP 回歸 10 個檔案、112 項通過，另 6 個契約／完整 OpenAPI／response／browser binding 檔案、45 項通過。首輪 fixture 欄位不符 schema 已修正；測試找出重置使用錯誤番劇欄位，改成 anime_songs.music_entry_id 並驗證清連結。未刪減斷言或改 timeout。新增入口尚未表示完整 schema 20 runtime、帳號註銷、備份工具、UI 或 bot 驗收完成。

私人新候選 `candidate-erasure-20261206-v1` 在獨立暫存 fileDB 核對 92 次成分刪除預覽與整群重置預覽，結果除群專屬 revision 外與原服務一致；前批活動／歌單／帳務／番劇／認領／外觀／註冊比較亦通過。新群本人刪除、精確重播、錯群回執拒絕、管理重置及查回後，原群 72 表、根 ledger、平台來源 map 不變，外鍵有效。正式來源與保存候選不改；沒有真實非空舊草稿／finance、外部壁紙 bytes、UI 與實際服務版本組合的完整證據。

下一步仍須全站本人 account／both 註銷、群／平台保全與恢復、完整 legacy、前端及 bot runtime，再完成最終副本效果、升級／回退和完整回歸。schema 20 完整 startup 防護與 `releaseEligible:false` 保持，不能開放正式第二群；本批不是部署交付。

本批最後 TypeScript、415 個 HTTP contracts／完整 OpenAPI、121 個 browser bindings、固定 errors／analytics 與 API／web／bot 建置通過；清理測試的 close 回傳型別及括號後，新增 20 項再次全部通過。建置與私人副本通過均不解除完整 runtime 啟動阻擋。

## P3 接入進展：全站本人帳號註銷與成套刪除

本批日期為 2026-12-07（Asia/Taipei），發布範圍 `both`；本機實作、隔離測試及 2026-12-06 正式一致性副本核對，沒有推送、部署或正式投遞。

- 增加全站本人帳號隱私摘要、account／both 註銷及秘密回執 3 個 HTTP operations，總數 418。摘要只提供本人群成分 ID／revision／epoch 及活動／投票限制，不給成分內容、群名、其他帳號或登入憑證；退休成分與撤權／停用群仍列入本人隱私處理。寫入只用當前登入／account scope／Origin／CSRF、明確確認及本人資料 revision，仍有本人管理的活動或未定案／取消的投票時拒絕。
- account 保留成分而清帳號關聯，both 在接受操作時固定本人各群成分 ID；全站帳號操作不根據「目前群」或群資格推斷範圍。單一 v5 fsynced 意圖與群刪除共用 journal，父／子 marker 分開；全站註銷、全部指定成分刪除、權威證據、回執與 marker 同交易。子操作 key 衝突及根歸屬先於 append 核對，拒絕操作不污染恢復紀錄。
- v4／v5 意圖增加持久 journal 簽名，認證完整 lineage、群／本人身份、actor／audience、secret hash 與捕捉的根／document scope；v5 同時認證全部子意圖。由同一持久 operation key 簽名，CSRF 輪替不影響。舊備份尚無資料庫 proof 時，也先驗完整簽名才信任 journal。未部署的先前 v4 草稿格式不作為可接受來源；正式 schema 19 刪除紀錄仍用原 codec，在離線遷移前對帳。
- 已接受的全站註銷不受撤權／群停用阻礙，清各群本人资格、稱呼／歷史、成分關聯與 proofs／epochs、偏好／觀看／私有結果正文，並撤平台與舊角色、QQ／登入裝置／同意、私人歌曲／收款碼及投票選票。引用中的操作證據與共享活動、帳務、歷史及 bot 工作保留；存在共享內容時回 shared_review，不宣稱已刪。秘密回執只回原 request ID／target／status，註銷後可查回，不互通群／管理回執。
- 重啟恢復即使已有 completed marker，仍清從舊快照回來的帳號私有紀錄，其他持有人與較新的獨立成分根不被刪除。重播不輪替既有註銷 tombstone token 或增加已撤角色／資格 revision。帳號根、privacy request、秘密回執及 scoped marker 不可復活／改寫。共用圖片只在 DB 提交後按全站引用清理，不刪其他引用。

新增 18 項本人跨群註銷／成套失敗／簽名／重啟案例。最後群／全站隱私、註冊／認領／管理、資料庫隔離與契約／OpenAPI／response／browser binding 共 13 個檔案、149 項通過；TypeScript、418 HTTP operations、122 browser bindings、errors／analytics 及 API／web／bot 建置通過。首輪兩項 fixture 預期被 revision guard 及 nested lineage 驗證先擋下，修正測試為有效 revision／一致的外來 lineage，保留邊界斷言；未改 timeout。子 key 衝突額外回歸亦通過。

私人新候選 `candidate-account-20261207-v1` 在新暫存 fileDB 核對 74 個原帳號的群成分歸屬、活動／投票限制，與 schema 19 資料一致；92 次刪除預覽、整群重置及全部前批比較亦通過。新帳號在兩個新群建立成分後，both 註銷、秘密查回及登入撤銷全部通過，原群 72 表、永久根 ledger、來源 map 不變、外鍵有效。來源与保存候選不改；本批仍沒有 UI／實際服務版本組合／完整備份工具或正式部署證據。

後續繼續群／平台備份与恢復保全、完整 legacy、前端及 bot／外部服務，再做最新副本效果、成套升級／回退與完整回歸。schema 20 完整 startup 防護與 `releaseEligible:false` 保持，不可開放正式第二群。

最後將全站秘密回執取值綁定持久 account authority 與原 signature；全站隱私及兩個 HTTP 契約檔案再驗 36 項通過。接受前驗根與子 key 衝突後，私人 verifier 再跑一次，所有比較及原群摘要保持不變；全套最終 runtime／部署建置仍待後續完成。

## P3 接入進展：群備份、匯出與離線恢復

本批記錄日期為 2026-12-06（Asia/Taipei），發布範圍 `both`。只有本機實作與隔離驗證，沒有推送、合併、正式部署或投遞。

- 群配對備份使用 v3 manifest，固定 schema 20、lineage 與 isolation source digest，沿用原 `paired-backups`、fsync、完整 DB／ledger／使用者圖片／番劇封面的保全流程。schema 19／20 reader 互相拒絕不相符格式；群保留期限處理不刪旧 schema 19 備份。讀取前嚴格核對 v4／v5 的完整簽名、父子 marker、actor／audience、根與 document 證據、秘密回執、tombstone 及已註銷帳號資料，不把待完成刪除當作可下載快照。
- 增加本群管理備份清單與成分匯出，HTTP operations 共 420。目前本群 admin 才可列出或匯出；平台／其他群 admin 不授權。完整全站備份留在私人維運目錄，群 admin 只取得本群投影，清單 size 也為本群匯出大小。歷史影像先在 disposable DB 套用最新 signed erasures，再以目前 ownership、PIN 與明確清空的聯絡資料覆蓋歷史身份，保留歷史業務欄位與順序。
- 群管理寫入在授權、receipt 查回與 CAS 後、業務改動前，同一 writer transaction 完成 checkpoint。精確重播不重做備份；備份或必要 media／ledger 核對失敗回 `BACKUP_REQUIRED`，不改業務。群管理刪除／重置亦在持久 intent append 前保存 checkpoint。
- `restore:groups` 建立新的私人、阻擋啟動候選。在兩份 disposable image 套用最新刪除，再核對全部業務資料與 bot identity／binding／policy history；較新業務資料不一致就拒絕舊快照。保留最新已送、待重試、模擬與不確定投遞，以及全部固定目的地及限流記錄；不把 sending 轉 pending。清除登入／認領／裝置 proofs 並輪替帳號 tokens，保留 signing key、資格、業務與 delivery 證據。
- 清理副本遷移工具改為嚴格核對並原 bytes 保存非空來源 ledger。來源 DB／mapping／ledger 固定，缺失、pending、衝突或 partial intent 在建立候選前拒絕；DB checkpoint／fsync 完成前保留 incomplete marker。此工具仍只接受 sanitized source，正式停機保全遷移另須完成。

備份、匯出、恢復、遷移與群／帳號刪除回歸 9 個檔案、165 項通過。實際 HTTP contracts／access／完整 OpenAPI 與 browser bindings 4 個檔案、27 項通過；原管理備份／response／跨語言 erasure authority 回歸 3 個檔案、84 項通過。HTTP／browser 檢查及 API、web、bot 建置通過。早期 poster fixture 欄位誤用已修正；沒有削弱 backup guard 或用合成 bytes 替代來源 media。

2026-12-06 正式一致性清理副本以新版工具建立 `candidate-backups-20261206-v1`。從正式來源只讀補取原副本固定 digest 引用的 115 個媒體檔，SHA／size 全相符；擷取紀錄時間為 `2026-12-06T17:15:55.861125Z`。新私人 scratch 驗證原群成分匯出與 schema 19 完全一致，5 張使用者圖片與 110 張番劇封面在 capture／read／restore 後逐檔相符；新群刪除重播及全部 bot rows 保留，原群 72 表、根歸屬與 source map 不變、外鍵有效。全部前批業務比較亦通過。來源 ledger 與舊壁紙為零，非空 ledger／wallpaper 的邊界保全以單元案例驗證，不能宣稱已驗收真實非空舊資料或 QQ 投遞。

## P3 接入進展：群恢復啟用與獨立刪除權威延續

- `createGroupRetainedErasureJournal()` 延續原獨立 authority baseline／records／head、OS lifetime lock 與 record→head→local ledger 的 fsync 順序。接受 signed v4／v5，群 scope 及 nested conflicts 加入 authority codec，原 board／music codec 保留。原 schema 19 factory 拒絕群資料；group factory 不猜原群，不替換 authority baseline。
- 啟動恢復先驗群 HMAC／lineage，才補寫 local ledger 或發布 pending head。已遷移的無群 source intents 必須有既存 applied marker 與相符 receipt；後來新增無群 intent 要先完整 forward projection，不能直接補到群 ledger。外來 scope／lineage、未簽名與無群新增紀錄均在寫入前拒絕。中斷階段恢復測試保留。
- `activate:group-recovery-copy` 接受外部 pin 固定的私人 review、完整恢復候選及 source／capture／versions／bot evidence，核對當前 retained head、原 authority checkpoint、群 source digest 和每筆不確定投遞。review 記錄兩個 TypeScript／systemd 服務的完整 commit／tree、release manifest 及 Node 摘要；這些 metadata 本身不等於 runtime 相容性證明。
- v2 activation manifest 同時保全原 schema 19 authority checkpoint pin 與實際 schema 20 source checkpoint，延續同一 lineage／獨立權威鏈。只在新的 disposable image 將 recovery flag 從 1 改 0，獨立核對全部表、storage classes、rowids、sequence、DDL 與 delivery review；所有來源、權威、media、bot evidence 不改。retained startup 再核對 source digest 及原 operation signing key。復原後新增 signed intent 仍追加同一 authority chain，已送與不確定工作不重播。
- 啟用副本保留完整檔案 inventory／摘要，私有來源與目的地隔離；發布前後核對來源 inode／bytes／head，source 改動、缺失 evidence、錯誤 review 或非同步 guard 拒絕。沒有服務啟動或外部投遞。schema 19 activation tool 明確拒絕群 review。

群啟用、原啟用／邊界與 retained 群權威回歸 4 個檔案、60 項通過；加入無群新增拒絕後，群權威／群啟用 2 個檔案、24 項再次通過。首輪首項測試在同時跑多份重複完整核對時超過 5 秒；改以獨立 SQL 比較全部 rowid／表／DDL，移除同案例重複呼叫同一 verifier，原保全斷言保留，未修改 timeout。

尚須完成完整正式 quiescent migration、舊历史安全投影、平台保全入口、通用 legacy／unknown pending、前端路由／切群／cache／draft／PWA、bot scoped runtime／排程／consumer、外部服務與最新副本成套驗收。schema 20 完整 startup guard 及 `releaseEligible:false` 保持；本批不是部署條件完成，繼續 P4–P6。

## P2／P4 接入進展：活動可見邀請、分享、複製與舊邀請導航

本批發布範圍為 `both`，沒有推送、部署或正式投遞。

- 補齊活動可見邀請預覽／接受、分享與複製來源，共 424 個 HTTP operations。有效 token 僅預覽指定活動的標題與版本；接受後只取得該活動的 event_access，不建立群資格。群範圍、token 用途、權限 revision、CSRF、確認與操作結果在同一交易核對；grant／receipt／不可變 authority evidence 同時保存，撤權後不能靠舊回執重建。
- 分享一律產生 canonical 群路徑；邀請可見連結只限發起者取得。複製來源要求該群資格與活動存取，保留既有安排欄位，不帶入日期或 bot 通知同意。邀請 token 輪替再恢復會增加 authority revision，拒絕 ABA 舊權威。
- 通用 legacy resource locator 支援活動可見、補報名、協辦與代報認領四種 token。必須同時提供 purpose／token，逐項核對原資源、用途、收件人、到期與群狀態，只回 no-store canonical 頁面；不授予一般活動或整群存取。錯 token／用途／活動與缺失資源使用同一 404。普通導航繼續執行群成分門檻，token 導航與專用預覽保持一致。
- 恢復 verifier 只快取程式生成的 schema 19／20 參考 DDL 字串；每份外部資料庫與權威 evidence 仍完整驗證。避免同 process 重複建構參考 schema，沒有快取來源驗證或延長 timeout。

群邀請、導航、舊恢復與資料庫回歸 8 個檔案、117 項全部通過；恢復 guard／共享 HTTP 與 browser bindings 4 個檔案、62 項通過；群／原 retained authority、原活動邀請與 HTTP responses 4 個檔案、67 項通過；完整 HTTP inventory／access／OpenAPI／browser bindings 4 個檔案、27 項通過。TypeScript、424 個 HTTP contracts／122 個 browser binding 檔案及 API／web／bot 完整建置通過。未將相關回歸視為最終全套或 UI／實際服務組合驗收。

同日正式一致性清理副本重新建立候選，29 場既有活動的分享與複製安排結果及 29 個有效邀請內容均與原 schema 19 一致。另核對 29 個原匿名入口因全站成分門檻返回 401，而群版 token 預覽只回指定活動的最小內容；這是明確的資源邀請邊界調整，不冒稱原匿名行為完全相同。前批活動、成分、番劇、帳務、結算、參與與 media 比對仍通過，原群 72 張表、根歸屬及來源 map 不變，外鍵有效。私人結果不提交，候選仍為 `releaseEligible:false`。

繼續完成前端 captured 群上下文／路由／草稿／PWA、bot runtime、正式遷移與維運入口，再做最新副本、原群 UI 流程、B01–B15 與成套升級／回退驗收。schema 20 startup guard 保持，尚未達到部署條件。

## P4 基礎：固定請求目的地、遲到回應與群草稿命名空間

本批發布範圍為 `both`，共用 HTTP 契約及前端儲存／傳輸變更；沒有推送或部署。

- 新增 captured group client：固定群 ID、帳號與權威 scope，請求只能使用該群 canonical API。不讀取可變 URL，不將找不到的群操作回退到全站 API；其他群參數與錯 scope 在 fetch 前拒絕。匿名 client 只可讀取，取得指定資源的權威後須明確建立同群 client。頁面退休同步封鎖衍生 client，不能改送下一群。
- Web HTTP 延遲 binding 載入前保存群上下文副本，載入後核對群／帳號變化。共用 transport 在 fetch 完成及 JSON body 解析後再驗群與帳號；晚到成功或拒絕內容不能回填另一個頁面。明確 canonical 路徑的相容 API boundary 接受 x-group-scope，保留原 UUID 與帳號 header。
- 群 IndexedDB key 包裝既有 reviewed key，帳號仍保留原 scope。群 A／B 的原稿、歷史版本、music／admin／group epochs 分開；清理與 fence 同交易提交，尚未產生 row 的舊 handle 也失效。整帳號刪除／登出會 fence 所有已登記群 namespace。一般 retire 禁止把原稿搬到別群；舊無群 session／IDB bytes 不自動複製到任何新群，須由後續通用 resolver 遷移。
- 群清單草稿讀取需明確 group ID；無群讀取只提供原無群來源。群音樂清理一併 fence 番劇草稿，管理清理保留本群一般會員原稿；平台本人私人庫不受单群清理影響。

固定請求／傳輸／群 key 回歸 7 個檔案、128 項通過；完整 HTTP inventory／access／OpenAPI／browser bindings 4 個檔案、27 項通過。TypeScript 與 API／web／bot 完整建置通過。最初新 wrapper 對全部 HTTP input union 做 spread 導致 TypeScript Map 容量耗盡，改成既有 runtime-validated 動態邊界的單一 Record，沒有移除型別檢查或契約驗證。

真實 Chromium IndexedDB 的隔離儲存邊界另有 4 項通過：同帳號雙群原稿／版本分開、舊 session bytes 不自動匯入、禁止跨群 retire、單群 music／整群／admin 清理與跨分頁遲到 handle fence、全站清理所有 namespace，以及私人庫／另一群操作保留。此測試只載入本機儲存模組，不連接 API／bot／正式資料；最小邊界案例不冒充正式副本頁面效果驗收。

這批是待接入頁面的共用基礎，不表示完整切群 UI、既有 pending 原稿遷移、PWA 或 bot 已完成；仍須持續 P4–P6。schema 20 startup guard 與 `releaseEligible:false` 保持。

## P5 接入進展：bot 群公開查詢與回覆

發布範圍 `both`，本機實作及隔離副本驗證，沒有推送、正式部署或外部投遞。

- 群公開指令只接受由 app／QQ 來源群綁定建立的 sealed bot context。活動列表、短碼、序號、名冊、出席、待辦與結算均在同群一致性交易內查詢；其他群相同短碼、非公開／草稿／刪除活動不混入。指定資源 facts 重新核對活動存取，不相信呼叫者傳入的舊或外群內容。
- 與原版共用回覆 composer、別名、模板和 sanitizer。活動及 home／mine／create 連結統一使用 canonical 群 URL，privacy／contact 保留全站入口。公開回覆與活動 broadcast opt-in 分開，實際指令 admission 尚須接入 runtime。
- readonly wrapper 必須有明確 app／來源群綁定，不讀 deployment group 或回退全站資料。既有 schema 19 回覆仍由原交易及來源 callbacks 提供。

群及原回覆、outbox、dispatch 和群 bot DB 邊界共 5 個檔案、66 項通過；其中原回覆保留 Python 精確比較。TypeScript、424 HTTP contracts／122 browser bindings 及 API／web／bot 建置通過。私人副本核對 850 份回覆，只正規化 canonical URL，其餘逐項一致；全部前批業務及 media 比較通過，原群 72 表不變。

本批 library 尚未由 gateway／dispatch／outbox runtime 使用，不能視為 bot 驗收完成。持續接入群政策、送出前固定綁定、welcome／buttons／縮寫、排程與 consumer；schema 20 完整 startup guard 及 `releaseEligible:false` 保持。

## P5 接入進展：實際 dispatch、送出前權威與 welcome／縮寫

發布範圍 `both`。實際 production dispatch worker 依資料庫 schema 選擇 scoped service；沒有新增原群 ID、部署群 fallback 或群專用環境配置。完整 runtime 的 schema 20 啟動仍拒絕，尚不連接正式 QQ。

- worker 接收明確 app ID，按來源 QQ 群綁定查詢政策與公開資源。回覆攜帶固定群／綁定／政策 revision、政策摘要及涉及活動的 authority revision，取得 QQ token 後、每個 POST 前由獨立授權工作重新核對。群停用、綁定 ABA、政策 ABA、活動撤公開權限及缺失／外群 preparation proof 均阻擋送出；不能把準備好的 A 回覆轉成 B 授權。
- button ACK 保留原 lifetime／dedupe／lane，回覆與 outer event ID 綁定。welcome 使用群 canonical 網站連結與 keyboard；POST 前同一 writer transaction 核對政策／平台授權封鎖並保留平台及本群 pacing。無群授權文件不作為新群 fallback。
- 縮寫延遲查詢保留原單獨 lane、字典、mask、page cursor、cache／cooldown 及不確定投遞語意。續讀儲存權威固定 app／內部群／綁定 revision，目的 QQ 群不變；其他群及重新綁定後不能續讀舊結果。舊無群 cursor 暫不自動遷移。
- 觀察紀錄以 sealed 內部群鍵保存，不依 caller QQ 值推斷群；ignore retention 僅清該群。診斷仍不賦予站內身份，schema 20 不查全站 unionid 存在性。

新增 8 項實际 worker／callback／延遲 token／群撤權／pacing／續讀／完整 runtime 拒絕案例。群 dispatch、原 dispatch／workers／production split chunks／縮寫回歸 5 檔 52 項通過；原 runtime、群 dispatch、續讀、群公開回覆與群 bot DB 回歸 5 檔 37 項通過。兩批有重疊，未相加為總數。完整 TypeScript、424 HTTP contracts／122 browser bindings 及 API／web／bot 建置通過。

私人副本原有 sanitized policy 含人工加入、非正式契約的 `send_mode=simulate`；首次实际 dispatch verifier 因此拒絕，沒有放寬正式解析器。唯讀補取正式 bot policy 與兩個原生服務路徑，policy 擷取時間 `2026-12-06T18:40:43.302958Z`。正式 policy 有兩個允許來源，只有一個主動通知來源；scratch 明確選擇主動通知來源的群旗標映射為 synthetic binding，停用 broadcasts、mock API 無網路路徑，核對 850 份实际 dispatch 回覆及送出前權威，與原公開回覆除 canonical URL 外完全一致。scratch 完成後恢復原 sanitized policy；原來源／保存候選不改、原群 72 表及全部前批比較通過。

仍須正式 quiescent migration 明確拆分原允許群清單與固定 delivery contracts，不能把整份舊政策塞進原群。outbox／公平排程／maintenance、前端、外部依賴、完整遷移／回退與最新副本驗收繼續；`releaseEligible:false` 保持，本批不是上線條件完成。

## P5 接入進展：群通知 consumer 與管理操作

本批發布範圍 `both`；只做本機實作、私人副本與無外部投遞驗證，沒有推送、合併或部署。

- 實際 `BotOutboxWorker` 依可信 schema 選擇群 consumer，保留 schema 19 原路徑。群工作使用同 DB 的 sealed claim、不可變 intent／delivery contract 與固定 app／QQ 目的地；領取、續租、關閉及 proof 核對同 writer transaction。pending 按群交錯，持久 monotonic claim sequence 保證 batch=1 或 clock 不變時仍輪流；壞 metadata 只標記該群工作失敗。不 reclaim 過期 sending，不領已送、模擬、失敗或未 adopt 的舊工作。
- 每個 QQ POST 前重新核對 binding／policy revision 與 digest、活動公開存取、投票取消、提醒安排、結算版本與發布者權限、authorization block。token 取得後才保留平台與本群 pacing；上傳與圖片訊息沿用同一工作 reservation。實際 POST barrier 才標記開始送出，token acquisition 的取消不冒充不確定投遞。結算 parent、版本及 media 先按本群核對；private 工作不改發群。維持原 composer、模板、retry／limits、confirmed-save failure containment 與未知投遞保全。
- 提醒 due 比較使用實際時間，避免 ISO 與 `+00:00` 字串格式把有效提醒判作失效；schema 19 規則不改。群排程、活動移除／關閉、群稱呼更新、投票取消及 bot 政策改動只取消 pending，sending 保留由 consumer 記錄確認／未知结果，避免管理操作抹去平台已收到請求的證據。
- 補齊本群 bot 設定、預覽、歷史／runtime／observe、投遞清單、單場核對、重送與操作回執，增加 13 個 HTTP operations（共 437）。設定須目前本群 admin；全站 admin、救援 session 或平台角色不授予本群權限。政策只接受本群目前 verified binding，不列出其他群來源；重綁後有獨立的停用管理投影與 `bindingReviewRequired`，必須明確保存有效設定。worker 的嚴格 policy parser 不放寬，舊版設定不能恢復外群／已失效來源。
- 政策 CAS 後、業務變更前完成配對 checkpoint；精確重播不重做備份或業務。設定及 retry 回執各有 immutable group／user／request evidence；讀回與重播重新驗目前群及單場 authority。活動 owner 或僅 settlement 的協辦只能核對對應通知，poll 僅 owner；群 admin 的投遞清單為唯讀。review token 固定群資格／binding／policy／entity／prepared payload；已送、pending、sending、未知及未 adopt legacy 契約都禁止直接重送。新工作固定原目的地、同群 audit 與 contract，不能搬去別群。

群 consumer／store、原 outbox、dispatch、producer 與資料庫回歸 7 檔 67 項通過；HTTP／完整 OpenAPI／browser bindings 與配對備份／恢復回歸 7 檔 61 項通過。補管理 API 後，群／原管理及 consumer 回歸 5 檔 46 項通過；account erasure／備份／離線恢復／啟用回歸 5 檔 66 項通過。最後原 runtime、群 dispatch／consumer／store 與 4 個契約檔案共 8 檔 61 項通過；加入 sending 保全後的 contracts／account erasure／backup／restore／activation 8 檔 79 項通過，群政策／投票／活動／資格 6 檔 49 項通過。各批有重疊，不相加為總數。TypeScript、437 HTTP operations、browser bindings 及 API／web／bot 完整建置通過。沒有把局部回歸當作全套部署驗收。

以同日保存的正式一致性清理副本重建 `candidate-outbox-20261206-v1` 及 `candidate-bot-admin-20261206-v1`。私人 verifier 比較 29 場既有公開活動、406 次通知組合、388 筆工作；381 筆到期工作中 380 次 mock API 請求與 schema 19 除 canonical URL／synthetic destination 外完全一致，兩版同有 1 筆失敗，7 筆未到期不領取。immutable payload、狀態及原群 72 表保持一致，全部前批業務與媒體比較通過；另核對 bot 設定／歷史及 31 份管理／活動／投票投遞清單 HTTP、新群設定保存／精確重播／回執，外鍵有效。最初投票非 owner 錯誤文案與原版不同，已修正並再次通過。通知比較只在另外兩份 disposable DB 明確開啟原公開活動 opt-in、抑制 pacing／quiet、恢復捕捉的正式政策並映射主動通知來源；主來源與保存候選不改，mock 沒有網路路徑。另一個允許來源尚未 adopt，非空正式 pending、真 QQ 投遞、runtime status 與完整 legacy retry 遷移不屬於這批驗收。

完整 maintenance／native runtime 與前端群路由尚未完成，schema 20 startup guard 與 `releaseEligible:false` 保持。繼續前端 captured context／切群／cache／draft／PWA、群 maintenance／panels、正式停機遷移／history 安全投影／回退、平台保全入口與外部依賴，再做最新一致性副本、原群 UI、B01–B15 及實際運行版本組合驗收；這批仍不具部署條件。

## P5 接入進展：逐群維運政策與面板權威

發布範圍 `both`，本機隔離驗證；沒有推送、合併、部署或外部投遞。

- 維運 worker 只新增明確 app ID，仍不接收 secret 或父程序環境。owned maintenance state 依資料庫 schema 選擇群處理，按 active app／verified binding 枚舉群，逐群記錄 applied revision／checked time；不使用 deployment group 推斷來源。政策失效只清該群 applied marker，保留其他群，SQL／儲存失敗繼續拒絕。群健康採完整版本向量摘要與逐群狀態，不能以最大 revision 代表所有群。
- 群面板權威固定 app／內部群／QQ 目的地／綁定／群與政策 revision／政策 digest。實際 runtime 同步邏輯逐群處理且保留未改群的成功狀態；任一面板失敗不阻止其餘群。token 取得後、每個 GET 與 POST 前後重验捕捉權威；停用、重綁與 ABA 拒絕。schema 19 保留原面板選配行為，新增固定 destination／revision 核對。
- 群面板查詢依官方 list／detail 契約讀完分頁，詳細關聯須精確對應單一目的群與原指令內容；不依任一 group panel 判為已設定，不修改共用／外群面板。缺失／循環分頁、失敗或含糊回應不建立新面板。原 `setupPanels` 相容路徑保留。

維運狀態／原 runtime／平台 API／群 dispatch／consumer／store 6 檔 50 項通過。先前 fixture 把原政策 revision 0 誤當 1，已修正預期且仍確認完整版本摘要、乾跑群不含面板及另一群權威不變。完整建置另行核對，不以單元測試取代。

保存的 2026-12-06 私人一致性副本上，獨立記憶體候選明確映射主動通知來源，核對原 applied revision／checked time／dry-run，三群新增及單群壞政策不改主來源。發現保存候選尚未承接原 bot last_attempt_at；驗證只在 disposable image 明確承接後確認 refresh 保留，未冒稱正式限流遷移完成。來源／保存候選 bytes 與 FK 核對通過；另一個正式允許來源仍未 adopt，無外部投遞或完整 runtime 啟動。

完整 schema 20 startup guard 與 `releaseEligible:false` 保持。維運核心及同步路徑已完成，本批尚未解除完整部署門檻；前端、正式停機遷移／歷史投遞／限流／回退、平台保全及最新副本成套驗收繼續。

## P4 接入準備：逐群引導、成分資格與搜尋

發布範圍 `both`，涉及群 schema、共用 HTTP 契約、網站及隱私恢復；本機實作與隔離副本驗證，沒有推送、部署或外部投遞。

- 補齊群引導 GET／POST、成分門檻與搜尋，共 441 個 HTTP operations。群 session 投影本群成分資格；引導只讀本群進度／成分／epoch，基本資料建立、名稱、聯絡方式與進度同交易保存，原帳號名稱不變。UUID 回執固定群／帳號並重驗目前成分；撤權、epoch／成分改變及 CAS 衝突拒絕。
- 遷移明確投影來源 account_audit 的完整引導歷史，保留 source／audit id 和原始 details bytes；運行時不查無群歷史。永久群序列防止隱私清除後重用進度版本；音樂清除只刪 captured profile 的進度，帳號關閉清除該使用者全部群進度（包含無成分與已離群的資料）。配對備份／離線恢復保留序列及來源資訊，拒絕較新進度或序列遺失。
- 搜尋在同一讀取交易中獨立解析群資格、公開活動及公開詞庫政策；資源邀請不授予列舉權限。詞條結果不載入作者名稱，人名查詢先驗本群成分門檻；私密欄位不參與搜尋。已登入但無本群資格使用 `group_required` 提示，不引導使用者重複登入。原 schema19 適配器在 schema20 拒絕。

群／原引導及搜尋、群音樂／帳號清除、備份／離線恢復／啟用 9 檔 117 項通過；補充搜尋權限與 browser／HTTP 回歸 3 檔 17 項通過（有重疊，不相加）。HTTP／browser 生成檢查、TypeScript 與 API／web／bot 建置通過。初次搜尋 fixture 使用了不符 schema 的 note_at／重複聯絡 QQ，已修正測試資料；門檻測試另抓出不必要的 creator 名稱查詢，已改成只載入詞條搜尋資料，未放寬斷言。

由保存的 2026-12-06 正式清理副本重建新候選，核對 74 個帳號引導與 222 次搜尋 HTTP、原群進度保留及新群引導保存／精確重播。全部前批業務與媒體比較再次通過，原群 72 表、根歸屬及來源 map 不變。bot mock 仍為 388 工作／380 平台请求一致，兩版同有 1 筆失敗；未宣稱真 QQ 或完整 runtime 驗收。私人來源、候選與報告留在忽略目錄，不提交。

這批是前端依賴 API 的補齊，前端群路由／切群／cache／draft／PWA 尚須接入。正式停機遷移、兩允許來源／delivery contracts／限流承接、舊歷史／回退、平台保全、外部依賴與最新一致性副本成套驗收仍未完成。完整 schema20 startup guard 與 `releaseEligible:false` 保持，繼續後續實作。

## P4／P5 接入進展：群頁生命週期、原稿恢復與排行

更新日期：2026-12-07（Asia/Taipei）。發布範圍 `both`：涉及群 API、共用 HTTP 契約、網站上下文與 bot 網站入口。本機開發及隔離副本驗證；沒有推送、合併、正式部署或外部投遞。

- 原頁面接入 `/g/:groupId/...`，集中處理 Link、導航、查詢參數與 OAuth 返回位置。單群舊列表入口自動進入；多群使用目前仍有效的資格選單。舊活動、投票、成分／詞條／找搭子與番劇入口經資源定位及授權解析，含糊的舊成分別名不套用導航偏好猜群。
- 每次群頁掛載持有固定 client、帳號／群權威與獨立 QueryClient。群切換、帳號或權威／成分 epoch 改變會永久停用舊 client，取消並清空其快取；StrictMode 重掛載使用新 client。Viewer 的頁面綁定跨 session refetch 保留，遲到回應及非同步契約載入後重新驗權威。送出前固定原 body、params、query bytes，呼叫者後續修改不改變原命令。
- 群草稿新增帳號、群及原權威 envelope；群成分清除與群管理撤權只失效相應群／類型。全站本人歌曲、收款碼、裝置與帳號保全維持本人入口。群管理角色與全站救援權威分開；收件匣、待辦及活動歷史使用群資料。匿名公開頁、活動資源及邀請引導不取得群資格，保持其明確返回位置。
- 群政策／資格操作的未知結果可在失去管理權後，以目前有效成員身份唯讀核對原 UUID 與原內容 signature；不回傳已失效的管理資料、不重播寫入。確認後保存原 bytes 為歷史版本，保留原 authority，僅對相同原命令標記 resolved；其他內容、損壞原稿或 UUID 衝突仍保留。這批完成特定群管理操作恢復，未宣稱一般舊草稿／建立意圖來源映射完成。
- 修正切群選單開啟後 refetch 造成 callback 改變、立即關閉的問題；實際 PopupMenu 點擊及導航列入永久瀏覽器回歸。補齊匿名公開詞條詳情 bootstrap；關閉的群目錄仍拒絕。公開目錄不載入或回傳建立者姓名／識別，不讀完整私人 profile fields，近期人數只讀建立時間 scalar；本群成員保留原建立者標籤，統計與排序保持一致。
- 群稱呼頁與設定連結明確標示「本群稱呼」。群頁從具名群 session 讀取目前稱呼／revision，使用具名群 PUT 契約與原 account／group scope、UUID 保存；不沿用群 API 尚不存在的舊 profile GET 或以舊回應契約套用群寫入。既有 schema 19 稱呼頁與原稿／未知結果重試流程保留。
- analytics 生成器解析共用靜態 route array，保留舊路徑及 canonical 群模板；群及資源 ID 只記模板。群 HTTP bindings 拆為較小模組並由 generator 清除過時產物；449 個 operations、225 個 browser binding 檔。前端負載預算未提高。預快取檢查分別驗證最後產生的 load diagnostic 摘要及完整離線網站依賴，診斷報告不作為網站執行依賴。
- bot 新增來源群 `/排行`、簡繁／英文分類、別名、按鈕回呼及 help；聚合在 SQL 中限定群並排除刪除／退休成分，維持網站排序與每類前十名。取得 QQ token 後、投遞前重驗綁定／公開目錄與聚合摘要；設定關閉 keyboard／markdown 時保持原限制。主群及子群不共用排行結果或 URL。
- 離線 legacy 恢復改用 disposable memory image 的匯出／刪除範圍檢視及既有 ledger 重播；不建立 runtime privacy／backup 服務，不追加新刪除意圖。退休證據 fixture 使用完整且相互綁定的 manifest；混合資料的修復測試先在有效原服務建立真實 intent，再還原損壞副本。原服務啟動拒絕斷言保留。Python identity verifier 的內部期限由 30 秒改為有界 60 秒，超時只回報來源保全錯誤，不回傳私人 stderr；三次離線 bot CLI 驗證有各 15 秒子程序期限及 60 秒測試期限。

正式一致性清理副本擷取於 **2026-12-07 09:57:29 Asia/Taipei**：74 個帳號、34 場活動、181 個 attendee、95 份成分、164 個詞條、110 個番劇條目、115 個已固定媒體檔。使用副本中的管理員、成員與單群帳號，以及另建的隔離 B／C 群驗證；正式登入憑證與待送工作已清除，群通知與所有外部投遞停用。私人來源、候選、螢幕截圖及報告保持忽略版控，目錄 `0700`、檔案 `0600`。

最終新建副本再次通過 42 個群業務／全站本人頁面、單群自動進入與標籤、多群實際選單切換，以及子群 self-demotion 遺失回應後的精確唯讀核對、原稿 bytes／authority 保全、不重播及已確認歷史隱藏；無 JS page error 或外部請求。另實際修改 B 群稱呼，核對只有 B 群 PUT、A 群成分欄位／名冊及共用帳號資料不變；360px 手機頁無水平溢出，已檢視稱呼頁截圖。另使用擷取時核對的正式 bot 來源 `ea5b228a2521d70691d7886f24ec3de69188ffe0` 的 helper／排序／markdown／政策，在獨立記憶體副本比較排行聚合及 11 種回覆：只正規化 canonical 群 URL 與群排行標題，其餘文字、排序、keyboard 與 unsupported-client 提示一致。此證據只涵蓋排行，不代表全部線上 bot 版面或 B01–B15 已驗收。

最終 API／web／bot 建置、449 operations／225 browser bindings 檢查及 built smoke 通過。實際 entry 為 222,916 bytes、gzip 69,147 bytes；初始頁 gzip 355,038 bytes、CSS gzip 34,773 bytes，原預算保持。補充匿名正式副本驗證通過公開詞條／統計、無建立者身份或選取者請求，以及私密 B 群拒絕；活動列表、音樂排行與匿名詞條截圖已檢視。

擴大瀏覽器回歸中，群草稿／生命週期、HTTP module、頁面 code loading、route prefetch 及 PWA 身份／離線／升級等 32 項通過；另 3 項完整預快取／最後批次延遲／失敗重試在獨立測試端口重跑通過。首輪完整資源驗證約 8 秒，測試改用 20 秒有界下載等待；保留每批最多 4 項、所有網站資源逐檔 bytes／摘要、舊快取不變及失敗新快取清除斷言。另一個 chat 的端口衝突輪次不算功能失敗，也不記為通過。

最後新增群稱呼的具名讀寫及跨群保持回歸，連同群頁生命週期 6 項通過；既有帳號稱呼、跨分頁同步、原稿／UUID／衝突／儲存受阻及重新授權 7 項亦通過。群頁測試與上述 32 項有重疊，不相加為全部總數。最初實際副本稱呼驗證發現舊 GET 未接入，修正後才記錄通過。

本輪完整 Vitest 回歸結束：337 檔中 336 通過、1 檔在 beforeAll 的 Python reset-member disposition relation 驗證失敗，5,024 項通過、該檔 16 項未執行。原錯誤未提供足夠資訊判定是否超時，未放寬恢復檢查；該檔獨立重跑的 16 項全部通過。這是跨輪補驗，不記成全套一次通過。先前 336 檔全套為 335 通過／1 個 Python 子程序失敗，後續並行輪次已中止，不記為通過。已通過的針對性測試包含離線恢復、群帳務與退休證據、排行／dispatch，以及群頁上下文／原稿／公開目錄；各輪有重疊，不相加為完整總數。

完整 schema 20 startup guard 與 `releaseEligible:false` 仍保持。未完成項目：完整 API／bot runtime 接入；一般舊原稿／來源及未知結果映射；停機遷移允許 QQ 來源、投遞 contracts／sending／uncertain／歷史／限流；平台維運／全站保全介面；合作方 API 與群名服務授權；保持多群隔離的安全回退；全部原 bot 功能與 B01–B15／實際版本組合，以及最新副本的升級／回退／多群負載成套驗收。不可把本輪頁面預覽、局部 mock 或編譯成功當成正式啟動許可。

## P5 接入進展：合作方 API 與群名提醒

更新日期：2026-12-07（Asia/Taipei）。發布範圍 `both`：涉及群服務授權、草稿 schema、API 與獨立 QQ 群名 worker 契約。本機開發與隔離副本驗證；沒有推送、合併、正式部署、真 QQ 請求或改名。

- 新增 `/api/public/v2/groups/{groupId}` 的 readonly 合作方入口，以及獨立 `/group-name/events` 窄快照。單一 Bearer 由 `group_service_grants` 解析指定群及 `partner_read`／`group_name` 用途；sealed context 保存 credential digest／servicePurpose，交易中重新核對群、policy、grant revision 與 active。全域舊金鑰、cookie、群 admin 或匿名公開政策均不能擴大 service grant。服務可讀的是該群宣告公開的活動，不包含 invitation／draft／deleted；明確 service grant 與匿名 `publicActivities` 各自核准。
- 活動條件、數量、分頁、名冊與最新分房／結算快照查詢均在同群 readonly transaction 內完成。名冊／owner 使用本群 profile 或同活動保留名稱，共用 nickname 不作回退；實際房間凍結名稱與金融欄位隔離維持原契約。合作方分頁續讀須帶 snapshot，群／filter／資料／grant revision 改變時拒絕混讀；群名快照單次完整回傳，不分頁。上限 10,000 個符合條件的活動及每回應 4 MiB，超限拒絕而非截斷。
- 補 service grant 的 no-delete 保全，撤銷／恢復必須增加 revision，禁止刪除再建 rev1 讓舊權威復活。新增服務拒絕缺少 retention trigger 的較早 schema 20 草稿副本；本批從清理來源重建新候選。仍屬未上線 schema 20 開發，不在正式 DB 安裝或更新草稿。TS 與保留 Python 的 legacy public reader／GroupNameWebhook 明確拒絕群 DB，舊 schema 19 功能與完整 runtime 啟動限制保留。
- 群名 notifier 每群獨立 fingerprint／pending／ACK／退避，body 只帶 v2、groupId 與刷新 UUID，沒有活動／身份資料。發送前重新檢查 grant，持久化失敗不送出，ACK 寫回失敗仍可重試，較舊 ACK 不消耗較新訊號。配置在建構時保存不可變副本，呼叫者後續修改不能換群或目的地；state 綁定群／DB lineage／URL／憑證摘要，舊版、損壞或重新綁定 state 阻擋，不自動重建／覆寫。
- Python v2 配置明確 source_group_id 與唯一 numeric QQ group_id、每群 API credential／HMAC secret；不採用頂層 v1 共用 key。窄來源嚴格驗群、版本、欄位、身份用途、時間及完整性；一群來源失敗不改其名稱，也不阻擋其他群。webhook 只處理其群，poll／時間邊界維持；持有、手動暫停、pending_name、接收／去重與完成狀態按群保存。先讀回可能成功的改名再按最新快照計算；dry-run 不改名、不消耗 pending。v2 新檔名保留原 v1 state／status／webhook-state，換綁或回退需要離線對帳。
- 新增未發布的網站／worker 私人配置範例，更新群名指南與 service map 的規劃維護影響；沒有更動正式服務版本行、端口、防火牆或 QQ runtime。grant 的正式核准／配置、輪換及安全回退尚未完成，範例不能直接作正式啟用來源。

群／原合作方及 notifier、group isolation／backup／recovery activation／account erasure 與 group dispatch 的 9 檔 101 項通過；最後補充共用 nickname 缺省／舊 retention guard 與配置 mutation 回歸，群 API／notifier 2 檔 16 項通過。Python 群／原 reminder／webhook 49 項通過；補保留 Python v1 直接讀取守衛後，連同舊公開 API 的 5 檔 65 項通過，TS legacy public API 16 項再次通過。各輪有重疊，不相加為完整總數。首次 file fixture 的 WAL 序列化與 raw HTTP 缺 Host 錯誤已修正；新群讀取限制、legacy 比對及未知結果斷言未放寬。

API／web／bot 完整建置及 built smoke 通過，包含 legacy 合作方、原 bot transport／outbox／dispatch、native runtime、拒絕恢復／群儲存啟動與完整 PWA 逐檔 bytes／摘要驗證。HTTP 檢查最初因 app／group authority source pin 漂移拒絕，review 後更新相關精確 pins，沒有關閉檢查。瀏覽器 operations 保持 449／bindings 225；服務 v2 使用獨立 readonly wire contract，未把它冒稱新增的 browser OpenAPI operations。前端預算未提高，entry gzip 69,147、initial gzip 355,038、CSS gzip 34,773 bytes。沒有再執行完整 Vitest；上節 beforeAll 失敗／獨立補驗的全套限制仍保留，不宣稱全套一次通過。

使用 **2026-12-07 09:57:29 Asia/Taipei** 擷取的最新保存正式清理副本重建 `candidate-services-v3`。與擷取時 web 實際來源 `c044f114e1331c0e155be48a784792cd8491f2ed` 的 public API helper 比較 32 場公開活動及 101 次列表／詳情／名冊／分房／用途 HTTP 或直接讀取，除 v2／群欄位與 canonical URL 外一致。B 群空清單與錯群 grant 拒絕，原群資料表與來源／刪除紀錄不變、外鍵有效；私人目錄 0700、檔案 0600、忽略版控。

清理副本的 bot_enabled 已全部關閉，因此原樣群名快照為 0；另在兩份 disposable memory images 只把公開活動 opt-in，保留真實時間／地點／狀態／分布，32 場窄投影與原 helper 一致。以保存且有發布紀錄的 reminder 來源 `9f5981e40e6eedcd99fab03b5405735bf4017478` 比較 171 個真實開始／結束前後與日期邊界的 name／reason／next_boundary，全部一致；該來源不冒稱本次重新核對的 server5 運行版本。Python fake OneBot 驗證只讀指定來源／只改指定 synthetic numeric QQ 目的地及重啟不重播，沒有網路投遞路徑。主來源與保存候選的通知 opt-in 不變，不把受控資格測試記為真 QQ 或正式配置驗收。

這批完成服務邊界與隔離適配器，完整 schema 20 startup guard、`releaseEligible:false` 保持。仍須完整 API／bot runtime 接入、一般舊原稿／未知結果來源、正式群及 service grant 核准、停機遷移允許來源／sending／uncertain／限流與歷史承接、平台保全、安全回退、全部 B01–B15 與實際服務版本組合，以及最新副本升級／回退／多群負載成套驗收。這些項目未完成前不安排正式切換。

## P4／P5 接入進展：舊操作原稿與自動成團

更新日期：2026-12-09（Asia/Taipei）。發布範圍 `both`：涉及不可變舊回執來源、群資料庫、瀏覽器恢復及 bot 取消通知。本機實作與隔離副本驗證，尚未正式發布。

- 舊瀏覽器原稿從已審核 local key 與 pending target 導入，保存原 bytes、UUID、來源及回執 fingerprint；不接受原稿內任意目的地、不自動改寫為群操作或重送。原結果核對重新驗證目前群／資源權限與精確 typed 回執，確認後仍保存歷史原稿。
- 恢復涵蓋既有活動草稿、投票、成分選擇／欄位／聯絡／引導，以及音樂詞條與其 profile 回執、番劇建立／修改／個人狀態、活動報名／同意／生命週期／出席／現場／分房／帳務／結算／歌單、邀請／認領／委派。修正 arrangements 原 signature 必須使用 `activity-management:arrangement:<id>:<hash>`。尚未支援的認領 PIN／recovery、activity access 等協議仍封鎖並可下載原稿；不宣稱所有舊原稿已完成恢復。結算 parser 與授權已涵蓋，但本批 native integration 尚未建立實際結算回執。
- 新增分群自動成團模組，維持原版 future enrollment、開始時成團／取消、斷線 catch-up、歷史與手動決策語意；writer transaction 重新核對群資格，計數、audit、站內通知與 bot cancellation 均限本群。scheduler 只有指定活動與取消通知權限，沒有一般 member、poll、private delivery 或其他 scheduler 的權限；bot hook 失敗保留業務寫入。完整 runtime 排程接入仍待完成。

使用 **2026-12-09 14:38:48 Asia/Taipei** 擷取的正式清理一致性副本，範圍 77 users、36 events、190 attendees、99 profiles、164 music entries、110 anime entries 與 115 pinned media。919 原回執 bytes／fingerprint 保持，B 群操作不改 A 群；最新副本 42 頁與群切換／單群自動進入／自行降權恢復通過。實際 native 詞條修改、番劇個人狀態共 2 次命令／6 次唯讀重驗保持原回執；該身份沒有 authored anime，實際副本未驗 anime edit。9 個實際 eligible 活動、25 個時間點、9 個結果與原版 events／attendees／audit／notifications／finance／settlements 完全一致。副本不连正式寫入端、待送與通知停用；不可變清理來源未改。

built web 的實際舊活動原稿導入、唯讀核對、canonical 原結果連結與確認封存再次通過，沒有 page error、外部請求或業務寫入；截圖已檢視。先前因私人候選目錄已存在而未啟動 server 的一輪不計通過；本輪另建 `candidate-browser-v2`，保留舊證據。

native recovery／page draft 的 3 檔 24 項、最後瀏覽器回歸 19 項、完整 API／web／bot build（451 operations／227 bindings）、built smoke 與 diff whitespace 檢查通過。formation 初輪為 29 通過／1 個 ownership fixture 錯誤，修正為獨立群資源後該檔 5 項通過，沒有放寬 ownership ledger。各輪不相加為單次全套。完整 Vitest 一輪因昂貴 rollback history 超過預設 5 秒而中止；單項也確認為 timeout，未證實資料斷言失敗，未放寬保全斷言，仍需有界 timeout 下重新跑穩定版本全套。

**2026-12-09 15:43:00–15:43:09 Asia/Taipei** 唯讀核對 server2，實際 web／bot 皆為 `4563395fff44e62e88a6292f73377dd904b68328`，每個版本包 8,442 檔完整摘要／mode、實際程序 exe digest／cwd、active/running 及既有健康紀錄通過，Node v22.22.3；發布工具来源獨立為 `b6e390e5838a7a843e34a0c63e19711cbfc3798f`。此核對沒有重啟、觸發健康服務、讀出 env 或真 QQ 投遞。舊紀錄中的 c044／ea5 不代表目前線上版本。

完整 schema 20 startup guard 與 `releaseEligible:false` 保持。還需整合最新主線及核對現行活動管理員／bot 注意事項、星期、按鈕和排行；完整 API／bot runtime、privacy／paired backup／formation／trend 排程、服務開啟與來源／delivery handoff、sending／uncertain／retry／history／pacing、平台保全、正式群與 grant 核准、未支援舊原稿、安全回退，以及 B01–B15／最新副本升級與多群負載成套驗收。局部測試與建置不是正式切換許可。

整合主線前另以 60 秒單項 timeout 跑 native recovery、page draft、群／原自動成團、群 activity bot 與 trend 的同一輪驗證：**7 檔 54 項全部通過**（146 秒）。這個結果有界且含修正 ownership fixture 後的成團測試，不取代完整回歸。

## 主線整合：現行活動權限與 bot 行為

更新日期：2026-12-09（Asia/Taipei）。發布範圍 `both`；功能分支整合本機 `main` 的 `a20ca9f`，保留完整歷史，尚未整合回 main、推送或部署。

- 保留現行 Python bot、星期與通知按鈕、歡迎／help、排行普通文字連結及重複連結處理；群 bot 使用同一純模板，來源與所有網址仍限定本群。保留 maintenance worker 的明確 app ID 及 keyboard 配置，不改正式設定。
- 同群 active admin 取得與現行網站一致的活動管理權限，涵蓋草稿、私密活動、安排、名冊、出席、分房、結算、委派與操作回執。平台角色、全站帳號 admin 及其他群 admin 不授予本群權限。保留實際 owner，管理員代改不替 owner 同意重要安排；同群降權／撤權在重播與 token 使用時重新核對。
- 網站保留群上下文、captured transport 與切群生命週期，帶入主線活動安排捷徑、待確認／拒絕 UI 及現行管理頁面。HTTP source pins 逐項 review 更新，沒有關閉契約檢查或解除發布限制。

最後同一輪群／原活動權限、草稿、狀態、委派、結算、bot 模板、回覆、排行、dispatch、outbox 及舊回執恢復 **18 檔 141 項全部通過**（60 秒有界單項與 hook timeout、2 workers）。兩個舊 fixture 修正為現行歡迎 keyboard 精確比對，以及 owner 轉交後仍為 admin 的合法重播；新增明確降權後 stale scope 409、fresh scope 與回執 403，未放寬權限斷言。API／web／bot 完整建置通過，451 HTTP operations／227 browser bindings。完整 Vitest 與整合後最新副本瀏覽器驗證另行記錄，局部結果不冒稱完整驗收。

建置產物 smoke 通過：原 bot transport／outbox／dispatch／native runtime、拒絕恢復與群資料庫完整啟動、API／配對備份及 PWA 完整資源摘要均維持。沒有正式 worker、QQ 投遞或正式資料寫入。

完整 schema 20 startup guard 與 `releaseEligible:false` 保持；目前正式運行版本仍以先前唯讀核對的 `4563395fff44e62e88a6292f73377dd904b68328` 為準。繼續完整 runtime 接入、保全與新舊版本組合驗證，未安排正式切換。

## P5 組裝進展：共用 HTTP、群排程與配對保全

更新日期：2026-12-09（Asia/Taipei）。發布範圍 `both`：群服務、HTTP 組裝、保全與前端統計涉及共用行為及切換後的 bot 相容性。本機實作，沒有推送、整合回 main、正式部署、真 QQ 投遞或正式資料寫入。

- 原 `createApp` 與群演練入口共用 HTTP host、請求驗證／錯誤、健康／版本及靜態前端註冊；保留 cookie、CSP、限流、記錄遮罩、API no-store、語言與 SPA 深連結。40 個群路由集中註冊，平台 music compute budget 沿用同一份，不拆分負載上限。HTTP source ownership／pins 逐項 review，451 operations／227 bindings 保持，未把未完成的權限／coverage flags 改為通過。
- `createGroupApplicationServices` 共用 durable journal、privacy、paired backups 與認領服務；每次請求及背景工作先驗 schema／recovery 與刪除權威。演練入口接入 readiness／request-arrival 成團、每小時配對備份、半小時趨勢及逐群群名 notifier；close 清理 timers。趨勢的全域 guard／枚舉失敗被保留與記錄，避免未捕捉 timer exception，錯誤期間不寫抽樣。
- `testsupport/group-app.ts` 僅為 integration／rehearsal bootstrap，群及本人帳號／私人庫走各自路由，不註冊 schema 19 無群業務 writers。它沒有接到正式 native entry；正式 `createApp`／native 與 bot 的 schema 20 startup guard 及 `releaseEligible:false` 保持。retained authority 的正式來源、平台保全與完整 runtime 尚未驗收。
- 主線合併後首次完整 Vitest 為 **348 檔：334 通過／14 失敗；5,156 項：5,118 通過／27 失敗／11 skipped**，約 1,479 秒，沒有記成全套成功。13 個檔案的 fixture／期望尚未反映目前 admin 活動管理權；另一個 reset-member disposition beforeAll 的概括錯誤不足以證明是 timeout。保留完整來源／relation 檢查，Python verifier 期限改為有界 60 秒，僅明確 `ETIMEDOUT` 回報期限，不輸出私人 stderr。
- 權限矩陣修正後 **14 檔／404 項全部通過**。admin fixture 不添加 event_access／event_roles，仍證明目前角色本身授權；私人庫 publisher、同群降權 stale scope 409／fresh scope 403、private read 404 及 CPU 完成後撤權檢查保留。與組裝、trend、原 runtime／formation／static／frontend 合併的同一輪 **20 檔／462 項全部通過**（68 秒，2 workers、單項 60 秒／hook 120 秒）。這些是針對性回歸，不能替代穩定提交的新完整輪次。
- 首次共用 host 的副本 browser 掃描觸發保留的 HTTP 180/min 限流，後半頁 429，切群與降權恢復未完成；該輪不記通過。另查到「我的」頁統計只传 account scope、失去 captured group viewer，錯呼叫舊 `/api/v2/me/participation` 返回 404。改為保存 viewer 與 AbortSignal，新永久 browser 回歸驗證 A／B 統計與 canonical link 各自獨立；同一輪群頁生命週期 **11 項全部通過**。新增測試第一輪因 route fixture 註冊順序失敗，修正後才記成功，未放寬實際請求斷言。

完整 API／web／bot 建置與 451 operations／227 bindings 檢查通過。最終建置產物 smoke 通過；節奏受控的最新保存副本 42 頁及舊原稿恢復驗收正在核對，結果另行追加，不能先宣稱通過。新完整 Vitest 將固定本輪提交執行；前輪失敗與局部補驗限制仍保留。

未完成：正式 scoped native／bot runtime 接入及 retained authority／平台保全介面；正式群與 service grant 核准；來源／delivery handoff、sending／uncertain／retry／history／pacing；未支援舊 PIN／recovery／activity access 原稿；保持隔離的回退及 B01–B15／實際運行版本組合、最新副本升級／回退／多群負載成套驗收。尚未達成正式切換條件。

## P5 共用組裝副本驗收與完整回歸結果

更新日期：2026-12-09（Asia/Taipei）。本節證據固定程式提交 `65ed731a141818c7c336724c59ca34cbc6696fea`；文件發布範圍 `none`，所記錄功能的評估範圍仍為 `both`。本機驗收沒有推送、正式部署、正式資料寫入或真 QQ 投遞。

使用 **2026-12-09 14:38:48 Asia/Taipei** 擷取的清理一致性副本完成 v7 共用組裝瀏覽器验收：42 頁的文件、靜態資源、標題及 HTTP 檢查全部通過，含切群、單群自動進入、群標籤與 B 群自行降權後遺失回應的精確唯讀核對。原 bytes 與原 authority 保存，已確認歷史隱藏且不重播；page error 與外部請求均為 0。未採用 bot binding 的管理投遞頁返回 409 是預期拒絕，不能當作投遞功能通過。另以實際舊活動原稿完成導入、唯讀核對、canonical 原結果連結及確認封存，沒有業務寫入；截圖與「我的」參與統計已檢視。產品 HTTP 180/min 限流保持，verifier 每 110 次 API 請求等待 60 秒。

前輪 v4 限流及參與統計 404、v5 建置期間舊 index／被清除 assets 的空殼，以及 v6 verifier 只認 h1／挑到本人後誤判正常 COMPARE_SELF 400，均保留失敗證據，不計為完整通過。v7 verifier 同時接受 h1／h2 並選其他人，沒有放寬產品驗證。v7 演練服務已正常停止，維護入口見 [服務分布](service-map.md)。

retained composition v2 在副本 schema 19 checkpoint 上演練共用 app、durable journal 與獨立保全權威：A 群刪除、authority append、歷史配對備份排除已刪成分、B 群資料與外鍵保持，close／reopen 後原 receipt 保存且不重播；回繞 authority head 時 HTTP 503 且備份 capture 拒絕。baseline 的實際 ledger 為空，使用的是明確 synthetic rehearsal retention authority chain。v1 私人 verifier 未正規化 capturedAt 而被 datetime schema 拒絕；v2 修正 verifier 並新建證據，沒有覆寫 v1。本機 inherited FD／Python flock helper 不等於正式 Linux 鎖驗收；`linuxProductionLockVerified:false`、`formalAuthorityAdoptionAccepted:false` 與 `releaseEligible:false` 保持。

兩群並行讀取以 A 群 captured 資料、B 群空的新演練群，涵蓋活動、我的活動、參與統計、音樂／番劇、我的成分、引導及通知數 8 類。16 次 baseline、8 波各 16 並行，共 **128 次精確回應比對**通過；另 8 次 B 群讀 A 群活動／番劇資源均拒絕 404。candidate serialize bytes、原來源與外鍵保持，外部請求為 0。p50 35ms／p95 63ms／max 63ms 是本機結果；`productionLoadVerified:false`，不代表正式負載或公平排程通過。

現行 bot 對照固定為 15:43 唯讀核對的實際線上來源 `4563395fff44e62e88a6292f73377dd904b68328`。私人原始封存 **2,267 個 Git blobs** 全部驗 SHA1，4 個共用套件 alias 指向封存來源。34 場實際公開活動的 **244 次 alias parse、1,005 次精確公開回覆與 26 次 B 群空結果**通過；只正規化 canonical 群 URL 與「全站成分→本群成分」。原來源與 memory candidate 不改、外鍵有效，無外部投遞。這不是完整 B01–B15、正式 worker 或真 QQ 驗收，不以舊 c044／ea5 冒用現行來源。

固定 `65ed731` 的完整 Vitest（2 workers、單項 60 秒、hook 120 秒）結果為 **349 檔：347 通過／2 失敗；5,175 項：5,156 通過／19 skipped**，耗時 1,720.64 秒。兩個 beforeAll 都明確在 `forward-legacy-reset-member-disposition.ts` 的 Python `verify` 子程序觸發 `ETIMEDOUT`，超過原有 60 秒期限；不是資料斷言失敗，也不能只改 hook timeout。保留全套失敗結果，沒有記成一次完整成功。

原程式與期限的單 worker 補驗 **2 檔／19 項通過**（28.59 秒）。另以私人 preload 記錄子程序 phase／大小／耗時與有界 traceback，2 workers 的同兩檔診斷 **19 項通過**（21.96 秒）：44 次被觀察的 startup／extract／verify 均完成，最大 input 289,140 bytes，最慢約 196ms，沒有 traceback dump。此輪未重現全套逾時，仍未證明根因；不擴大 deadline、不刪 relation／來源保全斷言、不把補驗替代完整回歸。

私人 `composition-acceptance-evidence-v7.json` 保存 10 份報告、截圖及 log 的 SHA256／size 與固定來源，後續診斷另留版本化證據。原清理來源摘要 `8db010a44fef01f496f1363d945b7945c3869f7b826088861aa5ea83bbe0c300` 保持；私人目錄 0700、檔案 0600 且忽略版控。正式 schema 20 startup guard 與 `releaseEligible:false` 保持；未完成項目仍阻擋正式切換，不能承諾目前上線完全無感。

## P4／P5 舊活動查看邀請原稿恢復

更新日期：2026-12-09（Asia/Taipei）。發布評估範圍 `both`：API 恢復、群資格與網站邀請入口涉及切換後的共用資料契約；服務紀錄文件範圍 `none`。本機開發與清理副本驗證，沒有推送、正式部署、正式資料寫入或真 QQ 投遞。

- 恢復原 `PendingActivityAccess` 的 top-level `{key,input}`，保留 UUID 與原 bytes。請求目的地僅由已審核的 account／group local key、活動 ID 及 token 推導，嚴格拒絕任意 path／token 欄位、錯帳號／群或损壞輸入；舊原稿的核對連結帶原 UUID，收件匣維持唯讀恢復路徑。原 HTTP path 字元限制保持，不因測試放寬。
- 後端比對 frozen provenance／receipt fingerprint 與原 `activity-access:` signature，嚴格核對 `{id,granted:true}`。要求目前同群、同 actor 的明確 `event_access` 與活動存取；token 輪換後仍可唯讀確認已接受結果。owner 或 public 權限不能替代已撤銷的接受 grant；不重送 token、不建立 grant、不返回原 token 或私人回執。此原協議不要求成分資格，其他活動操作既有 music gate 保持。
- token 頁的 client authority 與會員 source scope 分別使用。durable hook 把已 captured `page.session.scope` 交給原稿導入，來源 scope 必須與會員 scope 相同；token 的 captured page assertion 保持。沒有會員 session 時不讀取會員來源、不導入 unscoped 原稿；資格變更時保留原稿並拒絕導入。

針對性同一輪 **6 檔／78 項通過**，含原 API 產生回執後遷移、token 輪換、錯群／actor、撤銷 grant、嚴格 result／signature 與群 HTTP 契約。永久瀏覽器回歸 **14 項通過**，含實際邀請頁下會員／token scope 分離、導入、唯讀核對、canonical 原結果、確認後保全，以及錯會員 scope／無資格拒絕。初輪單元 fixture 使用被既有 path contract 拒絕的非 ASCII ID，修正為支援 ID 並保留拒絕案例；瀏覽器 fixture 的 descendant route、不存在的離開確認、cached membership 與不完整 error body 已逐項修正，失敗證據保留，不計通過。

API／web／bot 完整建置及 built smoke 通過，451 operations／227 browser bindings 保持。新增依賴與兩份變動 API 的 HTTP source pins 經 review 更新，`permissionBindingsComplete:false`、`requireAllOperations:true`、`boundaryCoverageComplete:true` 未放寬；首次建置的 stale／missing pin 拒絕保留，不記成功。完整正式 schema 20 startup guard 與 `releaseEligible:false` 保持。

沿用 **2026-12-09 14:38:48 Asia/Taipei** 的最新保存正式清理副本，在隔離 schema 19 由原 API 接受一筆查看邀請，再遷移 schema 20。這筆回執來源為 `new-isolated-command-on-real-data-copy`、`capturedPendingOperation:false`，不能冒稱捕捉到的正式待確認操作。3 次唯讀重驗、B 群拒絕、旋轉 token 後核對及 public／owner 仍拒絕已撤銷 grant 通過，外鍵有效。建置後實際邀請頁完成 top-level 原稿導入、原結果核對、canonical 連結與確認封存，events／event_access／原及群 receipts／music profiles／notifications／outbox 摘要不變，page error、外部請求與接受邀請 POST 均為 0；截圖已檢視。驗收入口正常停止，原清理來源不變，證據存私人忽略目錄。

token 已失效而無法掛載原邀請頁的通用原稿來源清單、舊 PIN／recovery 協議仍未完成；本節不代表所有舊操作可恢復。另需完整回歸逾時原因、正式 scoped native／bot runtime、正式保全來源與平台介面、核准群與 service grants、delivery handoff／sending／uncertain／retry／history／pacing、安全回退、B01–B15 與實際版本組合及最新副本升級／回退／正式多群負載驗收，未達成正式切換條件。

## P4／P5 接入進展：未分群原稿清單與保全驗證輸入

更新日期：2026-12-09（Asia/Taipei）。功能評估範圍 `both`，涉及網站原稿恢復與跨服務保全工具；服務分布文件範圍 `none`。在獨立工作目錄實作，原 `6de25c5524a03b6aa3830829d01591cdab501939` 的完整診斷回歸固定來源繼續執行。沒有推送、整合 main、正式部署或外部投遞。

- 收件匣新增舊操作原稿與結果入口，不依賴原資源／token 頁能掛載。先由已捕捉的會員 scope 核對 frozen browser source 與原群，再讀此帳號可恢復的未分群原稿；錯群／無 source／token authority 不讀取未分群 payload。清單只顯示操作類型及狀態，目的地來自已審核 key；不使用導航偏好、不顯示 payload、token、PIN 或帳號保全內容。
- 使用者明確保全時再次核對 source，保存原 bytes／UUID／來源 fingerprint 到本群 recovery envelope；不轉成可重送的群命令。支援 active、session 與歷史原稿；歷史保全不覆寫來源或目的地現有輸入，重複保全不新增版本。既有 group／music／device epoch、來源版本與頁面權威守衛持續拒絕清除、撤權或跨分頁競爭。損壞與未支援協議可下載原稿；未送出的普通表單維持原頁恢復。
- 完整診斷輪次捕捉到 288,864 bytes 的 verify 輸入在 Python 完成匯入約 91 ms 後停於 `sys.stdin.buffer.read()`，10 秒 traceback 重複 5 次、60 秒後 `ETIMEDOUT`；未進入 JSON parse 或 relation 驗證。這證明此次逾時的阻塞位置，尚未證明 Node／作業系統 pipe 的底層失效機制。新保全 verifier 改以 0700 臨時目錄內的 0600 regular file 作 stdin，傳遞前 unlink，子程序仍按原 60 秒期限執行；不傳 payload 到 argv／env，成功與失敗均關閉 descriptor 並清除暫存目錄。完整 relation、回執與來源斷言未放寬。
- 原 public-service-lock fixture 使用 creation mode，會受 077 umask 影響成為 0600，造成原拒絕案例實際沒有公開 lock。現在明確 chmod 0644 並核對，再檢查維運拒絕、錯誤遮蔽與業務資料不變；正式 lock 驗證規則未修改。

本批單元原稿／page draft **2 檔 16 項通過**；永久瀏覽器原稿 store／頁面生命週期 **29 項通過**，含失效邀請不開原 token 頁、不重送接受、歷史保全、錯群拒絕、損壞原稿下載及原稿 bytes／scope 保存。保全 stdin／原 disposition／retired recovery／board／retirement sources／erasure authority **6 檔 111 項通過**，使用未加 instrumentation 的程式、原期限及私人 077 umask；此局部成功不替代尚未完成的完整回歸。初次 TypeScript 檢查的 nullable source、可選 account scope、flatMap union 與 fixture 型別錯誤保留，修正型別與資料準備，未關閉檢查。

`50a715871675f8c242f9afab4b30a0ca8161161e` 的 API／web／bot 建置及 built smoke 通過，451 operations／227 browser bindings 與權限門檻保持，預算未提高。沿用 14:38:48 的正式清理副本及隔離原 API 接受回執，只在新候選輪換 token；建置後實際收件匣入口、未分群原稿保全、唯讀核對、canonical 原結果與確認封存通過。沒有原邀請頁／接受邀請請求、業務表變更、外部請求或 page error；截圖已檢視，驗收服務核對 PID 後正常停止，原清理來源不變。回執仍為 `new-isolated-command-on-real-data-copy`，不是擷取到的正式未知操作。

固定 `6de25c5524a03b6aa3830829d01591cdab501939` 的完整 instrumented 回歸已結束：**349 檔中 347 通過／2 失敗；5,179 項通過／2 失敗**，1,967.67 秒。失敗是 `forward-retired-reset-recovery` 的單項 60 秒 deadline（私人診斷證明 Python stdin 阻塞）及 `rollback-erasure-authority` 的 public lock fixture（沒有實際建立 0644 而未拒絕）。原期限與完整來源／回執斷言保留；上述 6 檔 111 項重驗通過，不冒稱這輪全套成功。

檢視時補上來源 API 暫時不可用的情境：只阻擋未分群原稿導入，已有本群原稿仍可下載，並提供重新核對來源。外層 device epoch 與 captured page assertion 避免來源錯誤處理吞掉登出清除／群權威失效。接著把 checked receipt 綁定當時核對的完整 envelope bytes；同一 key 經其他分頁更新、重新讀取後，舊回執不再顯示確認或原結果，必須重新核對新 UUID／內容。最後永久瀏覽器 **32 項全數通過**；29／30／31 項為先前輪次，有重疊不相加。`50a7158` 與 `b648adb` 的完整回歸因上述補強有意中止（退出 130），原證據保留、不記成功；最終修正版本另做固定來源完整回歸。`b648adb8845eccb08210a0f1f190111dc98b687e` 建置亦通過，未將後續 bytes 綁定變更冒用為已驗收版本。

舊成分找回使用獨立 `requestId`／`legacyQQ`／`action` 與 QQ 授權階段，不是一般 `{key,input}` 回執。PIN 不進本機儲存，尚須原 claim 狀態與授權來源核對；不能只擴充一般原稿 parser 當成恢復完成。完整正式 schema 20 startup guard 與 `releaseEligible:false` 保持；舊 PIN／recovery、正式 scoped native／bot runtime、正式保全來源與平台介面、核准群及 service grants、投遞交接／未知狀態／重試／歷史／限流、安全回退、B01–B15 與實際版本組合、最新副本升級／回退及正式多群負載仍未完成，不能安排正式切換。

## 原稿恢復完整回歸與分群成分找回

更新日期：2026-12-09（Asia/Taipei）。功能評估範圍 `both`：群找回入口與 QQ 返回依賴共用身份、群資料及切換後的 bot 版本；本節及服務分布文件範圍 `none`。沒有推送、整合 main、正式發布、正式資料寫入或真 QQ 投遞。

原稿清單固定 `68155a66b9534cfeaf5469644f39e922a0be33e5` 的完整回歸為 **351 檔：350 通過／1 失敗；5,191 項：5,190 通過／1 失敗**，1,122.74 秒。唯一失敗是 notice scanner 發現來源重試按鈕位於公告內容；`553f64190d1d140f2f2c34940b13fed5fa1c9fa4` 將按鈕移至 `ErrorNotice.actions`，沒有放寬 scanner。4 項相關測試通過後，同版本原期限、無 instrumentation 的新完整輪次 **351 檔／5,191 項全部通過**，1,264.81 秒（4 workers、單項 60 秒、hook 120 秒）。前輪失敗證據保留。

`68155a6` 的 API／web／bot 建置、built smoke 及實際原稿清單副本 v2 均通過；沿用 14:38:48 清理來源及隔離原 API 產生的接受回執，前端與演練 API 都固定 `68155a6`。token 輪換後完成收件匣入口、未分群原稿保全、唯讀核對與原 bytes 歷史保存，沒有原 token 頁請求、接受邀請重播、業務表變更、page error 或外部請求。截圖已檢視，服務已停止。私人 `inventory-acceptance-evidence-v7.json` 分別記錄 `68155a6` 的 build／副本來源與 `553f641` 的 notice 修正／完整回歸，不冒用成相同提交。

- 分群找回頁先讀指定群的 sealed admission；非會員只取得找回資格，不能讀一般群業務。QQ 找回使用 account `POST /api/v2/auth/qq/start`，明確帶 captured `musicClaimGroupId`，不套用一般群註冊契約。成功、取消、衝突、過期與未知登入結果均保留 canonical 原群返回。
- 本群安全 pointer 只保存 requestId、可選 legacyQQ 及 action；沒有 QQ 的紀錄只允許取消。PIN、digest 與 OAuth proof 不入本機儲存；不讀取或移動 unscoped PIN 原稿。群權威變更後僅允許解碼安全 pointer，每次 HTTP 仍由後端驗原裝置／UUID／current intent proof；其他業務寫入與 legacy envelope 防護保持。
- 唯讀核對在請求前後驗 local device／music／group epoch 與同 key revision，不重包原稿；結果確認保存原 bytes 歷史。登出、刪除、跨分頁修改及遲到回應拒絕。本頁自己保存新操作造成的舊讀取以 AbortError 退出，避免誤標記永久衝突。
- `ed578a3fbea8c613ca37a2b4c711e74c661f4e73` 修正成功關聯後立即開啟成分頁的競爭：尚未確認會員資格的頁面變更目的地時重新讀資格，避免沿用舊 admission 的 404；一般會員導航保持原群頁 owner／cache。永久測試固定阻塞舊頁的資格刷新，同時點擊編輯；原 `c9c8c7b` 失敗，修正後的新頁不等 30 秒 polling 即可讀取會員成分。初次 `527a799` 對全部路徑更換 membership key，造成既有同群頁生命週期斷言失敗（47 通過／1 失敗）；沒有放寬斷言，調整為只重查未取得會員資格的目的地後，**48 項全部通過**。最後固定 `3eb23fd762126a4ccc616307fb06095c89b181f4` 及本工作目錄 workspace 依賴的群瀏覽器重驗 **48 項全部通過**，41.3 秒；API／web／bot 建置與 built smoke 亦通過。

`c9c8c7bd06f737f2978c3f47dc361e83684eb5df` 的完整 API／web／bot 建置、built smoke、分群瀏覽器 **47 項**與原 schema 19 找回／durable 瀏覽器 **25 項**通過，451 operations／227 bindings 與原預算保持。固定此提交的新完整 Vitest 為 **354 檔：352 通過／2 失敗；5,201 項：5,199 通過／2 失敗**，933.81 秒；未記成功。identity-member Python verifier 明確 ETIMEDOUT，仍使用原 60 秒期限；另 error-display 的 metadata 因整份 node_modules 指向主工作目錄，alias 與相對路徑載入不同 worktree 的 WeakMap 而不相通。相同簡繁失敗單檔再次重現，後續修正本機依賴連結，不改產品文字或斷言。保全 identity-member 與同管線 generations 改用既有 unlinked private regular-file stdin，原 60／30 秒期限、來源／relation／回執斷言保持；固定 `3eb23fd`、本工作目錄 workspace 連結的六檔重建／stdin／簡繁回歸 **6 檔／122 項全部通過**，165.70 秒；不把前輪 timeout 宣稱為已捕捉 Python 阻塞位置。

原 schema 19 初輪有 3 項因本頁保存被誤判衝突而失敗；相同 baseline 3 項通過，修正後才重跑完整 25 項，不歸因於 fixture。額外登入／引導回歸初輪 21 通過／1 失敗；baseline 同樣因未展開現行「更多活動操作」而找不到編輯成分連結。只修正測試先開選單，產品入口與原斷言保持。固定 `3eb23fd` 的現行建置重新驗收原 schema 19 找回／durable 25 項及登入／引導 22 項，共 **47 項全部通過**，3.4 分鐘；與先前重疊輪次不相加。

實際副本 v4 固定 `c9c8c7b`，來源為 **2026-12-09 14:38:48 Asia/Taipei** 的清理一致性副本（77 users、36 events、190 attendees、99 profiles、164 music entries、110 anime entries、115 pinned media）。一份實際未關聯成分只在 disposable copy 設 synthetic PIN，本機 QQ provider 走原 callback／finish 邏輯，外部 fetch、通知、投遞與背景排程停用。完成訪客 PIN 找回、account QQ 授權、關聯已成功但回應損壞、reload 後唯讀核對與精確原稿封存；start／finish 各一次，B 群及 107 張不相關群表、原選擇／欄位不變，外鍵與來源摘要有效，page error／外部請求均 0，390px 無溢出。v1 OAuth 返回錯頁、v2／v3 verifier 未等待儲存完成及 v5 成功後立即導航的產品競爭均保留失敗證據；v4 只證明 reload 後恢復，不代表 v5 情境通過。

實際副本 v6／v7 的前端與演練 API 均固定 `3eb23fd762126a4ccc616307fb06095c89b181f4`，分別使用新的私人候選。v6 正常關聯回應後立即點擊編輯，在原 10／15 秒期限內讀取會員成分，不等 polling；v7 重新驗證關聯已完成但回應損壞、reload 後唯讀核對及精確原稿 bytes 歷史保存。兩輪 start／finish 各一次，B 群、107 張無關群表及原選擇／欄位不變，來源摘要／外鍵有效、page error／外部請求均 0，390px 無溢出；截圖已檢視，服務均核對端口／PID／入口後 SIGTERM 正常停止（退出 0），5101 已無 listener。

另以同一實際清理來源建立新的私人離線診斷副本，僅在副本製造一筆 synthetic 的原 schema 19 pending claim。遷移前為 pending；遷移後原欄位 bytes、到期時間及原群歸屬都保留，但缺少 `group_music_claim_authorities`，scoped reader 明確返回 unavailable，私人欄位空白。來源不變、外鍵有效且未啟動服務；這是尚未接入的舊授權延續重現，不能記為找回相容性驗收通過。原清理副本工具拒絕 active credentials／claims 的防護保持。

固定 `3eb23fd` 的完整回歸結果：**354 檔／5,201 項全部通過**，978.16 秒（4 workers、單項 60 秒、hook 120 秒、無 instrumentation）。私人 `music-recovery-acceptance-evidence-v3.json` 記錄固定來源、最終完整結果、v6／v7 副本、舊授權診斷，以及前輪失敗證據；不覆寫 v1／v2。私人副本及報告維持忽略版控，目錄 0700／檔案 0600。

這些命令為 `new-isolated-command-on-real-data-copy`、`capturedPendingOperation:false`，不是擷取到的正式 in-flight PIN／OAuth；舊 unscoped 找回來源、原 claim 授權狀態及正式憑證承接仍未完成。正式 scoped native／bot runtime、retained authority／平台保全、群與 service grants 核准、投遞交接／未知狀態／重試／歷史／限流、保持隔離的回退、B01–B15／實際版本組合與最新副本升級／回退／正式多群負載仍阻擋切換。完整 schema 20 startup guard 與 `releaseEligible:false` 保持，不能承諾目前直接上線完全無感。

## 原群操作一致性的硬性要求

2026-12-09 使用者明確要求：加上多群支援後，在尚未新增其他群的情境，現有群所有操作必須與切換前實際正式版本一致，不能有偏差。本批範圍 `none`，將要求加入 AGENTS、實施計畫、[逐項一致性驗收](multi-group-single-group-parity.md)及發布政策；不改產品、測試斷言、正式服務或資料。

原計畫的「操作步驟盡量保持」與將後台權限收斂視為默認可接受改動均已收緊。入口、步驟、資料／排序／計算、權限／設定、登入與找回、草稿／未知結果、bot／外部服務／投遞及維運操作須逐項對照；任何偏差或未驗證項目阻擋正式切換。已重現的舊 pending claim 變 unavailable 明確列為待修偏差，不能用新找回流程通過或完整單元回歸成功取代。現有驗收結果保留其原範圍，尚不宣稱整體一致性完成。

## 原群單群實際對照與活動列表修正

2026-12-09 22:44–22:45（Asia/Taipei）重新唯讀核對實際 `4563395fff44e62e88a6292f73377dd904b68328` web／bot 版本包與前端入口，於 22:45:13 擷取新的清理一致性副本。候選只遷移原群，不建立 B／C；兩份資料使用相同時間與本機測試身份。72 張原群表的原欄位完整一致，HTTP 讀取沒有副本寫入；四種身份與 244 個 bot 別名解析對照一致。原始回覆、錯誤、排序與 URL 沒有正規化後冒稱通過。

本批程式範圍 `both`，固定提交 `63f17bab77d8cdd9d6923958fa882a9bc3611342`：活動列表補回正式版的候補位置與待確認狀態，依本群 party／attendee 原隊列排序；未填成分的會員草稿列表恢復原讀取規則，仍驗會員與跨群權限。實際副本重驗及 11 檔 74 項相關回歸、TypeScript rebuild 與 API／bot 建置通過，未重跑該提交的完整回歸；合成候補案例沒有冒稱副本現存 waiting 資料。

五個原 PIN／QQ 切換階段透過最新副本與 fake provider 完整執行原 callback／finish，再逐項遷移比較。原身份、claim 欄位及期限一致，但 pending／authorized／completed 均 unavailable，三個 pending 原 UUID 重試另外因 input signature 不同變成 409 REQUEST_CONFLICT。這些均是待修偏差，並非正式 pending 擷取；清理候選工具防護保持。原管理／API 入口、訪客權限及錯誤語意、bot 文字／深鏈、原 token／匿名識別與未完成操作承接、維運／投遞／回退等仍阻擋切換。

完整觀測數、固定來源、證據及驗收限制見[2026-12-09 單群對照](multi-group-single-group-parity-20261209.md)。最後私人報告為 `single-group-read-report-v5.json` 與 `claim-handoff-report-v2.json`；早期無效 period、工具與 fixture 失敗紀錄保留。文件範圍 `none`，沒有推送、整合 main、部署、正式資料寫入或真 QQ 投遞，startup guard 與 `releaseEligible:false` 保持。

## 原群公開讀取與拒絕順序保全

更新日期：2026-12-10（Asia/Taipei）。功能評估範圍 `both`，文件範圍 `none`。程式修正 `2ad9c607d14fb5ae7447e78a954dbeecd8695256`，path 契約與審核同步後的最後程式為 `403eaffb70fdd83cf0083bca82bfcf434fc1c74d`。本輪沒有推送、合入 main、正式部署或真 QQ 投遞。

08:22:36 正式唯讀核對 web／前端／bot 仍為 `4563395`，web／bot 各 8,442 檔、固定 Node、實際 exe／cwd 與既有健康紀錄一致。08:22:37 取得最新清理一致性副本，117 份 DB／ledger／媒體逐項摘要核對，78 個帳號、100 份成分；正式憑證／PIN／outbox 清除，群通知與外部投遞停用。

公開詞條恢復原匿名讀取、目錄恢復原建立者顯示名稱，公開政策仍獨立、私人群仍驗 scoped membership。公開詞條回應不輸出作者 ID、QQ 聯絡、留言或性別，也不授予成分／身份／寫入權限。查詢 pre-handler 恢復原身份／scope／成分門檻與錯誤參數的拒絕順序；每條路由明確綁定 path parser，保留 token／receipt／mutation 的授權。更新已核對 source pins 與兩份生成 binding，451 operations／227 browser bindings 及原審核門檻保持。

最後相關 **16 檔／163 項通過**，完整本機 web／API／bot 建置含 TypeScript 檢查通過。最新副本在沒有其他群下，門檻開／關 **240／240 原始觀測一致**。補齊固定原版 worker 後，同一副本、變更前 archive 與最後程式的直接對照為一般讀取 87 → 96／100、活動 881 → 1,161／1,260 一致；原版 728 個活動成功回應全部一致，拒絕差異 379 → 99。99 個剩餘拒絕為原出席／結算 code 與提示被通用 ACTIVITY_PERMISSION 取代；原投票 token、參加紀錄 ID／名稱／排序也仍有差異。

原版驗證包先前缺圈子／分房 worker，使圈子回傳 CIRCLE_FAILED；補建並核對固定原版輸入後，兩個成功回應與候選一致。早期 503 保留為驗證包診斷，不推論為正式功能。原找回五階段在最新副本重驗仍有 10／20 偏差；是副本上 synthetic PIN／記憶體 fake QQ provider，capturedPendingOperation:false。原身份與 row／expiry 保留不足以完成授權承接。

此階段更新時完整回歸尚未完成：中間修正輪次及 4 workers 超過原 5 秒測試時限的診斷均保留，三輪退出 130，不算全套成功；期限與斷言未放寬。固定 `403eaff` 以 1 worker 執行 `full-regression-v4.log`，最終結果與單檔重驗見後續紀錄。本輪沒有新增瀏覽器視覺／完整操作驗收。schema 20 startup guard、releaseEligible:false 保持；原授權／管理／舊入口、完整 bot B01–B15／投遞交接及升級／回退仍阻擋正式切換。詳見[本輪原始對照](multi-group-single-group-parity-20261210.md)。

## 出席、結算及包間原始拒絕回應一致性

2026-12-10，功能評估範圍 `both`，文件範圍 `none`。當時為保持正在執行的 `403eaff` 完整回歸來源固定，在獨立工作樹 `codex/multi-group-parity-denials` 提交 `6d362b56c3b6aeb3f1d9733aaa64dcb8b6bbfac9` 與 `f568db671f40811cd50b3bb615843501d82fedda`；獨立修正階段沒有整合回主工作樹、推送或部署。

保留原出席／現場補錄、結算及包間的拒絕代碼、完整提示與 display 欄位；包間保存與結果恢復使用相同 owner 授權。群資格、精確活動授權、權限集合、錯群限制、同群資料查詢、撤銷重驗及回執 bytes 保持。最後 13 檔 133 項、TypeScript、API／bot 建置與 451 HTTP 契約操作通過。獨立工作樹的套件解析診斷保留；私人測試設定固定 domain 來源，原斷言、時限與測試檔保留。

沿用 08:22:37 的最新清理一致性副本，在僅原群下直接比較原版 `4563395` 與固定 `f568db6`：活動 **1,260／1,260 一致**、原成功 728 個全部一致；拒絕差異 **99 → 33 → 0**。門檻開／關各 120 個公開與 query 拒絕觀測也全部一致。72 張群表原欄位與順序一致、兩份 HTTP 副本讀取前後摘要不變、source 不改寫、fetch 0。一般讀取仍有 4 個投票 token／參加紀錄差異，完整 session、管理／舊入口與 bot 原文／URL 仍有偏差，找回最後觀測也仍有承接缺口。

固定 `403eaff` 的完整回歸當時仍在執行，最終結果為 5,206 通過／2 timeout，見下述紀錄；不能計為全套通過，也不是 `f568db6` 的完整回歸。其餘全操作、實際寫入／瀏覽器、原找回／登入／維運、B01–B15／投遞交接與升級／回退仍阻擋正式切換。schema 20 startup guard 與 `releaseEligible:false` 保持。最後私人對照採 `public-read-report-v5.json`、`single-group-read-report-after-v6.json`；2,638 個 Git blobs 及 17 個封存本機建置檔案已核對。詳見[本輪對照](multi-group-single-group-parity-20261210.md)。

### 2026-12-10 參加紀錄、投票延續及完整回歸結果

範圍 `both`；本輪僅本機修改與隔離驗證，没有推送、合入 main 或正式部署。獨立修正 `b69db77026ec5e409e4a69ed0671e2cf345832c9` 保留固定原群會員識別碼／排序／舊連結；`0d567a66608a3dd6d193417651279de2dbfe0ace` 保留原投票 token、回執簽章／時間與建立草稿識別碼。凍結來源選擇不授予權限，原不可判定請求未被猜測採用，新群隔離及撤銷後重驗保持。

最新實際副本只有原群：一般讀取 100／100、活動讀取 1,260／1,260、門檻開／關公開觀測 240／240 一致。投票延續、回執、重送、同秒改答衝突及 72 張群表原欄位共 95／95 一致；未改時間以製造可投票狀態、未改寫來源副本、無外部 fetch。最後相關回歸 19 檔／181 項及型別、451 HTTP operations／227 browser bindings、API／bot 本機建置通過；獨立工作樹的私人解析設定及未涵蓋項目保持記錄。

固定 `403eaff` 的完整回歸已結束，退出 1：355／356 檔、5,206／5,208 項通過，2 timeout。原期限與斷言不變，無其他重負載時單獨重跑失敗檔案 35／35 通過；不能將整輪改記成功，最新版仍需標準設定的完整驗證。原 session／管理／unscoped API、原找回／未知結果、bot 原文與 B01–B15、完整瀏覽器及升級／回退仍未驗收，正式守衛與 `releaseEligible:false` 保持。詳見[本輪證據](multi-group-single-group-parity-20261210.md)。

同日整合階段：`a758c3b77a478d37ec9bea08349ab2067b9c0181` 已含四個獨立修正，runtime 輸入與 `0d567a6` 一致。主工作樹標準設定 **21 檔／205 項通過**，型別與 API／bot 建置通過；原版直接對照保持一般 100／100、活動 1,260／1,260、公開 240／240、投票回應／回執／72 張表投影 95／95 一致。私人源碼／17 個實際建置檔案核對及 v9／v7／v2 原始報告保留；歷史 glob 建置封存不計成功。完整回歸另記 `full-regression-v5.log`，最終結果見下一階段。沒有合入 main、推送、正式發布或新 listener；其餘發布阻擋保持。

## 原群 Bot 原文與深連結保全

2026-12-10，功能範圍 `both`、文件範圍 `none`。固定 `980b8e726881fea632e350962423fd296b274a5a` 恢復原群回覆、排行、活動／投票通知、迎新及預覽的原文與 URL；新增群仍使用群內網址與文案，群 SQL、授權與投遞前重驗保持。最新清理副本的原群回覆 **1,030／1,030**、別名 **244／244**、活動訊息 **1,120／1,120**、入列 **455／455**、投遞結果與完整本機 QQ POST **442／442**、投票 **1／1**、迎新內容 **4／4** 直接一致。相關 8 檔／73 項、型別、451 HTTP operations／227 bindings 及 API／Bot 建置通過；2,640 個 Git blobs 與 17 個全新建置檔案核對。不是正式 QQ 投遞或 pending 交接驗收，目的頁與原入口仍待驗。詳見[本階段證據及限制](multi-group-bot-parity-20261210.md)。

修正前固定 `ac04245b7e90d272aafc73f6406c35a76f2bc28d` 的標準完整回歸 v5 已退出 0，**357 檔／5,232 項全部通過**；此輪不含最新 Bot 修正。原 v4 的 2 timeout 及獨立整檔重驗保留；沒有推送、合入 main、部署或正式寫入，原群全部操作一致的發布門檻與 startup guard 保持。

## 原款項與結算表單協定保全

2026-12-10，功能範圍 `both`、文件範圍 `none`。固定 `0fcbff05a2b79efae193dc8721c2879211daedd3` 保留原群的款項／結算 token、request signature、回執時間及衝突拒絕，新群仍維持群協定與隔離。原群實際副本最初 360 個觀測有 95 個偏差；修正後 360／360 一致，擴展已完成結果切換後的恢復，最後乾淨來源 **514／514 一致**，兩種已完成結果重送均沒有重複寫入。原 72 張表逐欄及順序直接比對，沒有正規化。

相關 **7 檔／99 項**、型別、API／Bot 建置及 451 operations／227 bindings 通過；2,642 個 Git blobs、17 個全新建置檔案核對。原 namespace、瀏覽器草稿／cached 前端與全部寫入仍待驗，並非整體無感上線完成。較早完整 v5 不包含本修正，原失敗輪保留。詳見[本階段證據與限制](multi-group-finance-parity-20261210.md)。

本機整合後以專案標準設定重跑款項、授權、HTTP 及 Bot，共 **20 檔／222 項全部通過**。下一輪完整回歸 `full-regression-v6.log` 包含本次 Bot 與款項修正；來源、開始時間及結果另保存，沒有最終成功結果前不計完成。原 session／入口、PIN／QQ 授權及全部投遞／升級回退門檻保持。
