# 原群單群一致性驗收

2026-12-21 正式切換準備：前三批本機範圍維持結案。候選 `8a8be86ec78b70619981e78f269b6e1a903b21ba` 已同步正式 web／frontend `e81da5c9845dc4dc88f65ce2136f5606df91125b` 的未放行名單；69 項回歸、兩套型別／兩個契約、4 項 Chrome 與最新真實副本 121 HTTP／112 原表通過。03:58:42 最新副本為 89 users／49 events／276 attendees；財務／結算 586 HTTP／65,744 原表、B06 6,893 比較再次通過，完整 stream 及兩份最終資料庫已獨立核對。最新副本 Bot 4,361 比較／8 workers／864 本機回覆與 8 原政策跳過亦獨立通過；正式 authority／checkpoint 與 224 檔來源 provenance 本輪核對完成，04:08 sole sender 只有原 bot 持 owner lock；這是唯讀現況，不是實際交接。P6 最終固定候選驗收、真在途保全／交接與 P7 正式發布仍未完成，`releaseEligible:false`。產品 `both`、名單同步 `web`、文件／私人驗證 `none`；未推送、合入 main、部署或啟停正式 sender，Beta 保持。見[正式切換前進度及更正](multi-group-cutover-progress-20261221.md)。

原第三批 2026-12-20 16:15 副本及其固定產品結果保持，詳見[第三批本機結案](multi-group-third-batch-progress-20261220.md)。

以下保留歷史輪次，當時的待驗清單不代表目前狀態。

2026-12-20 第三批最新副本收尾：正式 API／frontend `abf8daa84c54beb37512c681cca8336fa17b61c7`、bot `867e40008afbc4817bcfc62d06fa68cc080d096e`，16:15 最新清理副本 89 users／49 events／275 attendees。財務／結算、66 原網址頁面＋4 草稿、真 Chrome PWA、128 本機授權與 11 PIN 情境已完成，相關完整 stream／typed 原表／來源已獨立核對；原 FAIL 保留。新增修正原 alias 重綁 500、通知列表 policy 409，並補人工核對／重送／查回原群 registrar。最新副本 B06／媒體／舊素材池、完整 bot 組合與最新全套仍在收尾；P6 未结案、P7 未開始、`releaseEligible:false`。產品 `both`、驗證／文件 `none`，未推送／合入 main／部署。詳見[第三批最新證據與剩餘](multi-group-third-batch-progress-20261220.md)。

2026-12-20 第三批續驗：原群結算版本 0 通知去重鍵已修正，固定候選 `98e0f5bc14c0e90232d0a72a56239766c0480e1d`。47 個未刪除活動 × 14 種通知、658 次嘗試、644 次本機投遞，**3,967 比較／0 差異**；另 14 筆未到期提醒保持，351 來源 pins、完整 durable stream／POST 與最終 typed outbox／integrity／FK 已獨立核對。原 bot 公開回覆／dispatch **4,272 比較／0 差異**及 29 檔／309 項 bot 回歸保留原執行版本；8 個 Bot 模組完整 bytes 與新候選一致，沒有重跑已通過組。新增兩項 red→green、相關 7 檔／73 項與兩套型別通過。原產品 FAIL、驗證紀錄引用錯誤與較早保全缺口保持；第二批本機範圍已結案，第三批其餘原群業務、browser／media／在途授權及 B01–B15 未完成，P6 未結案、P7 未開始。副本仍為 12 月 17 日，正式 authority／最新副本最終接受仍待完成。修正影響 `both`、本輪驗證／文件 `none`，未推送／部署、`releaseEligible:false`。見[第三批已完成與剩餘](multi-group-third-batch-progress-20261220.md)。

以下保留各輪結果；最新狀態以上段及第三批紀錄為準。

2026-12-20 第二批本機驗證結案：retained authority／checkpoint 最後一組 **16 項 PASS**，15 次實際 API／4 次 bot runtime 啟動、3 次真 SIGKILL。原版／候選 native、最新多群與既有 activation 都完成實際服務恢復；114／177／177 張完整 typed 表、三組六筆投遞、authority 鏈／ledger 與 505 來源 pins 獨立核對通過，平台請求／OOM 0。成功暫存／容器已移除。這是隔離 authority 的本機驗證，正式 authority 未擷取；舊 protected provenance 更正及較早失敗 tmpfs 保全缺口保持。完整原群操作、瀏覽器／在途授權、B01–B15、正式 authority 與最新副本最終切換驗收仍阻擋正式發布。P6 整體未結案、P7 未開始，發布 `none`、未推送／部署、`releaseEligible:false`。見[第二批完整結果與界線](multi-group-second-batch-progress-20261220.md)。

以下為歷史輪次；最新狀態以上段為準。

2026-12-20 最新續驗：依使用者澄清，累積容量只作完整觀測與持续清理，不阻擋正常開發／驗證；实际空间、完整盤點與本輪合理新增量仍檢查，容量政策 7 項測試通過。B 群 bot 恢復 **3 項 PASS**，含 B pending／retry 投遞、冪等／真重啟不重播、真 SIGKILL 後 sending 保全與平台存取前拒絕重啟；130 張表內原群 typed rows、4 筆原群投遞與 2 筆 B terminal 列保持，原群／fallback POST 0、OOM 0。成功暫存／容器已移除，原失敗保持；第二批只剩完整 authority／checkpoint 接回原服務一項。證據 `bounded-stage-tjl_hfv2`，本輪範圍 `none`、未推送／部署、`releaseEligible:false`；見[最新結果及剩餘](multi-group-second-batch-progress-20261220.md)。

歷史前一輪 2026-12-20 第二批準備（當時的阻擋及兩項剩餘不是現況）：六個 API／bot 服務模組記憶體編譯、503 個固定來源核對；尚未啟動 retained authority 成套服務。B 群 bot 的完整 9 MiB 新增量 gate 受全專案／artifacts 上限阻擋，保留使用者要求的 Beta 預覽，未進入功能驗證。原清理副本未刷新，既有 PASS／FAIL 均保持；第二批仍剩 B 群 bot 與完整 checkpoint／authority 接回原服務兩項，不能以準備完成或共用 checker PASS 宣稱原群全部操作通過。發布範圍 `none`，`releaseEligible:false`；見[具體來源、清理與阻擋](multi-group-second-batch-progress-20261220.md)。

2026-12-20 第二批續驗：固定產品 `182119587daafec7dab85fd34498d62f0aa076be`，本機 activation 12 項與 Linux activation 12 項通過；固定原版 native API 在最新 checkpoint 的 3 次 HTTP 讀取／正常回退通過；原 TypeScript native bot 與候選的實際 sender 持鎖、停止、接手、不重播及 SIGKILL 後 sending 保全，共 4 項通過。B 群 API forward recovery 通過：2 次服務啟動、12 次 HTTP 讀取、2 次寫入（含冪等重播），同時間無 B 寫入對照的 130 張表內全部原群資料一致，6 筆投遞列保持。checkpoint 10 項及同一清理副本 3 情境／471 比較結果保持，未重跑。第二批剩下 B 群 bot 恢復、保留權威的成套原服務恢復兩項，尚未結案；P6 未結案、P7 未開始，`releaseEligible:false`。本輪文件／私人驗證範圍 `none`，未推送或部署。見[第二批進度與具體剩餘](multi-group-second-batch-progress-20261220.md)。

2026-12-20 第一批本機續驗完成：固定產品 `56275fe7f24dac4f99af7acebd34de19c48bcf6d`，完整群函數 **5 情境／803 比較／0 偏差**、native 函數 **13 情境／461 比較／0 偏差**保持完成；新增完整實際 restore CLI **12 情境／315 比較／0 偏差**、activation CLI **5 情境／320 比較通過**，實際啟用副本的 retained authority **3 情境／5 個完整物件比較通過**，含整份表集合、6 種投遞狀態、signed erasure／durable record 中斷恢復／close-reopen 冪等。原 activation 整輪 fixture 失敗保持，續驗實際副本完成；全部新結果已獨立重算。維護回歸23項通過，原五檔100項及型別結果保持。第一批本機範圍已完成；synthetic authority 不冒稱正式權威、Python bot 組合或 Linux default lock 驗收。沿用12月17日副本，未刷新或核對現在正式版本。後續 checkpoint／rollback、業務／瀏覽器／在途授權、完整 bot／Linux 及最新副本最終對照仍待完成；P6未結案、P7未開始、`releaseEligible:false`。產品 `both`、本輪維護／驗證／文件 `none`，未推送或部署。見[第一批結果與界線](multi-group-current-original-backup-parity-20261218.md#2026-12-20-第一批本機驗證完成)。

2026-12-19 備份／原生還原續驗：固定產品 `db8b566af0c8c5993ec0a86098c3ef183cba3404`，同一 12 月 17 日 23:33 清理副本對照固定正式 API 8931990；DELETE 12、RESET 12、新增備份 11，完整 **35 比較／0 偏差**，原 schema 21→22 列表偏差已關閉。13 個 native offline restore 情境完整 **461 比較／0 偏差**；8 檔／147 項回歸及兩套型別通過，兩批觀測與 gzip／decoded SHA 均獨立重算。9 次 capture／1,089 圖片輸入及 18 個完整 SQLite checkpoint 證據另行核對。此段只代表該較早固定版本；P6未結案、P7未開始，`releaseEligible:false`。沒有重新核對目前正式版本或部署；產品 `both`、驗證與文件 `none`。見[固定版本結果](multi-group-current-original-backup-parity-20261218.md#2026-12-19-最新固定版本結果)。


較早的 2026-12-19 DELETE／RESET續驗：固定91d612b（apps／packages與6112948相同），同一真實清理副本完整24比較／22一致／2列表schema21→22偏差。自動sequence兩邊為2；實際自動與原歷史／live下載、POST、原表及舊archive一致。兩項已跑完，不再列未執行。整批失敗與原中止保持，0外部呼叫，仍阻擋切換。見[具體續驗結果](multi-group-current-original-backup-parity-20261218.md#2026-12-19-deletereset-完整續驗)。


2026-12-18 備份續驗：固定 ff82465，普通／pending／第二群候選落地 restore 及指定版本讀取 **33 比較、0 偏差**；新備份四情境完整44比較有1項 schema21→22偏差，原整批失敗保持。6112948 修正共同備份目錄序號，兩個新案例 red、三檔完整80項及兩套型別通過。原版 restore 完整對照與其他原群／在途／bot／Linux／回退仍未完成；DELETE／RESET最新結果見上方19日追加，`releaseEligible:false`。見[備份與還原具體狀態](multi-group-current-original-backup-parity-20261218.md)。

2026-12-18 管理續驗：修正原PIN／成分關聯入口並固定於 `7ce137f3edfa13f4c2de27f67b47c77998e11919`。206情境的PIN／關聯／壁紙及109份成分刪除／三種身份RESET完整對照、獨立重算通過；原管理19項、outbox／bot41項及兩套型別通過。救援／設定134情境與bot管理182情境另外保留95a來源，不能冒稱最新提交全部重跑。具體已關閉與尚未驗收操作見[管理逐項對照](multi-group-current-original-management-parity-20261218.md)，`releaseEligible:false`。

2026-12-18 續驗：12月17日23:33擷取的清理副本的原群帳號管理及成功回執通過，7,474次HTTP／837,200次原表比較，加上回執續驗5,200次HTTP／582,512次原表比較，0指定偏差；433組重播、重啟及成功回執均核對，兩套獨立重算通過。這是帳號管理指定範圍，仍未完成全部原群／在途／bot／Linux／回退，`releaseEligible:false`。見[本輪來源、原失敗與剩餘工作](multi-group-current-original-admin-parity-20261218.md)。

2026-12-17 本輪固定正式 API 8931990、bot 867e400、frontend b748704，產品 ab07caf／測試 28b036c：19:58 清理副本（89 帳號／48 活動／254 報名）完成 44 場記帳、11 場非空結算、681 HTTP／76,384 原表比較，0 偏差；55 組重播／重啟與完整觀測／最終 SQLite 獨立重算通過。首頁原入口與 A／B 群專項、兩套型別通過；不是全部原群、在途／PWA、bot／Linux 或升級回退驗收，`releaseEligible:false`。完整 SHA、原失敗、證據及具體待驗操作見[最新正式副本對照](multi-group-current-original-parity-20261217.md)。

2026-12-16 原群准入／群管理續驗：固定候選 `267ba92bd03f1f34a36d76de89e5672b3e2aace8` 已納入實際正式 API／frontend 4ac40c3、bot 867e400 的來源。8 檔／112 項、完整 23 個瀏覽器案例、兩套型別／四個生成檢查通過；原 248 HTTP 生成宣告保持，原失敗保留。這不是最新真實副本的全部業務／bot／在途／Linux／回退對照，`releaseEligible:false`；見[本階段範圍與證據](multi-group-original-admin-access-20261216.md)。

2026-12-15 **00:30:31（Asia/Taipei）**：基於 e248 的 rollback 組合驗證修正，六檔完整專項 **361 PASS／0 FAIL／0 pending**，357 原案例加四项新拒絕測試、全部原60失敗均已逐項涵蓋並通過；標準設定、原5秒期限、既有斷言、来源及全部原失敗報告保持。保留 mutation red 的原失敗與補 guard 後 smoke／兩套 TypeScript 證據；runner 高峰25,587,712 bytes，成功暫存已清除。此為提交前專項，固定新提交完整回歸、最新同一清理副本全部操作、PWA／在途授權／B01–B15／投遞與Linux交接仍未完成，`releaseEligible:false`、`fullOriginalAcceptanceComplete:false`。未推送、合入main或部署。見[目前進度與證據範圍](multi-group-current-schema-progress-20261214.md)。

2026-12-14 **23:50:43（Asia/Taipei）**：本機已整合 main369954 的 HEAD 為 `e2485345333da9ab7e3c0f770fcc0bd2c419ac39`，另有未提交 codec 草稿。五檔完整專項 294 項為 **284 PASS／10 FAIL**，全部原 60 失敗均涵蓋（本輪52 PASS／8 FAIL）；10 失敗仍為原 5,000ms 逾時，來源與原案例／斷言保持。不是新固定提交完整回歸，也不能取代同一最新清理副本的全部原操作對照。23:40:44 正式唯讀基準為 web／frontend `f88bd09f7cb2c5af45a55f287e91380816a6ac7d`、bot `276a29cc34b1c3621c55b67d34385ea1d46e1e15`、單群schema21。原完整回歸與全部失敗保持；`releaseEligible:false`、`fullOriginalAcceptanceComplete:false`，未推送、合入main或部署。見[目前進度與原證據範圍](multi-group-current-schema-progress-20261214.md)。以下較早的「最新」僅指當時。

2026-12-14 19:27本機目前格式整合：新群22候選保全單群21訪問功能，20檔／217項與113表實際副本遷移通過。ed8完整6,546項全綠不適用新来源。正式web／bot版本已由另一輪發布更新，須以最新實際版本組合與最新清理副本重做全部原操作對照；`releaseEligible:false`保持。見[目前資料格式進度](multi-group-current-schema-progress-20261214.md)。以下較早的「最新」只代表當時。

2026-12-14 最新正式基準 `658f448db47a5e22fcca4b48e16dda5d754e37b2`／單群schema20，候選 `c7ffffd4b7be910f2ce104ac0f590ecffd3a5cf9`／群schema21。同一 **14:10:29.533（Asia/Taipei）** 最新清理副本（41活動／220報名／86帳號）：原32瀏覽器入口、時間投票草稿4檢查點、原PWA＋候選API4檢查點、36個本機授權情境44,092比較及server草稿6情境4,138比較均有指定對照通過；不等於新PWA更新／離線、全部原操作或真在途交接完成。c7完整serial回歸 **405檔／6,541項，6,531 PASS／10 FAIL／0 pending**；原結果保持，修正後7檔77項通過不能取代新來源完整回歸。最新正式唯讀15:13:51核對web／bot仍為658。`releaseEligible:false`、`fullOriginalAcceptanceComplete:false`保持，未推送、合入main或部署。詳見[本日候選證據與限制](multi-group-original-candidate-progress-20261214.md)。以下較早的「最新」屬該階段歷史紀錄。


2026-12-13 最新固定候選 `9abc1ac03f65dbee299e2b1ef73abdbe46f7d150`：原 outbox 29 場景／69 步、28,581 scalar 比較無偏差；同一最新清理副本的帳號／QQ 授權 15 項、26,275 比較與 PIN／QQ 在途 21 項、15,929 比較均無偏差，bot 回覆／通知及 481 完整模擬投遞也一致。這些是指定對照，不是全部原群操作或真在途切換的完成證明。最新完整回歸為 399 檔／6,483 項、7 個失敗，原結果保持；修正審核摘要及過期啟動預期後指定 151 項通過，不能取代新完整回歸。正常 schema20 接線已在前階段完成，未知 sending／recovery 等防護保持；歷史段落的 blanket startup refusal 是當時狀態。`releaseEligible:false`、`fullOriginalAcceptanceComplete:false`，未推送或部署。詳見[最新 runtime／授權／回歸證據](multi-group-runtime-continuation-progress-20261213.md)及[outbox 固定正式對照](multi-group-original-outbox-progress-20261213.md)。


更新：2026-12-13（Asia/Taipei）。本文件範圍 `none`；多群實作按 `both` 規劃。狀態：要求已明確，完整驗收尚未完成，不能據此發布。

2026-12-13 原群 outbox 本機來源 `8edb8545ccdea55697743f63bf30409f2b72dac7`、驗證器來源 `4206bcd358cf0aaa03ef505fbe366d805a6e7153`：直接執行固定正式 4563395 編譯 worker，原 20 場景差異由 34 降至 14；最後固定來源重驗仍為 21 場景／47 步、5,123 原表對及 19,393 scalar 比較，19 場景完整一致，仍有 expired sending／uncertain pending 的 14 差異。原失敗保持；相關 6 檔 54 項及 rebuild 型別通過。僅受控 synthetic intents，沒有重驗最新正式副本／Linux 原生 exe／真 QQ／完整版本組合／切換回退，原 sanitized 遷移 CLI 也不接受真 active auth 或待送。實作 `both`、文件 `none`，未推送或部署，正式切換仍阻擋。見[本階段對照與限制](multi-group-original-outbox-progress-20261213.md)。

2026-12-13 財務／結算候選 `949943b24a2a30003db5b79e67ace8003d9a7420`：04:23:30 最新清理副本（81 帳號／39 活動／211 報名），固定正式 4563395，指定三檔 34 項完成 **25,622 比較／0 偏差**（6,656 完整 HTTP／18,966 原 109 表的欄位、rowid 與排序）。相關 171 項、兩套型別、451 HTTP／227 browser 契約通過；原 245 個入口 metadata 0 缺失／0 偏差，僅屬配置盤點。04:27:45 正式 web／bot 各 8,442 manifest 檔案唯讀核對仍為固定 4563395／schema19。原 v1 啟動失敗、v2 timeout／未限定控制活動的斷言、v3 結算驗證器載入失敗保持；不把 v3 整個 runner 改記通過。完整邊界／瀏覽器／授權／bot 交接／正式 startup／版本組合／切換回退及最後全原群對照仍阻擋，未推送或部署，實作 `both`、文件 `none`、`releaseEligible:false`。見[本階段證據與限制](multi-group-original-financial-progress-20261213.md)。

2026-12-13 個人操作恢復固定候選 `718a8f0ffc9650c1c382bedc899e5e211c02956e`：03:13:57.842947 最新 118 檔清理副本（81 帳號／39 活動／211 報名）、固定正式 4563395，**114,734 比較／0 偏差**（2,339 完整 HTTP／108,237 原 109 表投影／4,158 invariants）。修復 recovery token 的 `sourceAuthority:null` 真偏差與 frozen 收款碼來源新增資格門檻，保留原帳號權限／稱呼、global library、membership 撤銷後原操作及群資料邊界。最終 3 檔 142 項、兩套型別、451 HTTP／227 browser 契約及 2,751 blobs／17 新 runtime 通過；v1 真偏差、v2 中止、v3 fixture 不對稱及所有原失敗保持，v4 完整重跑及獨立 seal 通過。metadata **241／245、4 缺失、0 option 偏差**只屬入口盤點，剩 settlement／finance 四恢復入口。03:10:14.866081 正式 web／bot 各 8,442 manifest 檔案唯讀核對仍為固定 4563395／schema19；前端與外部服務未重驗。三份固定來源及三份副本均實際還原核對後退役，無永久重複展開。完整瀏覽器／授權／bot 交接／checkpoint／切換回退及最新全套、最後刷新副本的全原群對照仍阻擋；未推送或部署，實作 `both`、文件 `none`，`releaseEligible:false`。見[本階段證據與限制](multi-group-original-personal-progress-20261213.md)。

2026-12-12 原生活動發布固定候選 `666d443c6c682fc75793be1583e4edbc5c937256`：01:19:21最新118檔清理副本（81帳號／39活動／206報名），固定正式4563395，**30,558觀測／0偏差**（256完整HTTP／30,302原109表比較）。修復原生立即／草稿發布漏掉原bot工作及遞補私訊，保留原帳號名冊稱呼、membership暫停／離群、重播／重啟及本機frozen承接；9檔277項、兩套型別與451 HTTP／227 browser綁定有通過結果。v1載入時鐘缺少限流記錄的未完成結果保持，v2完整重跑通過。01:35:26正式web／bot各8,442原生檔案、來源／Node／exe／cwd唯讀核對仍為固定4563395／schema19；未遍驗前端／外部服務。來源2,750檔與副本118檔實際還原後立即退役。前階段metadata233／245、12缺失，本輪未重盤；其他完整原操作／瀏覽器／授權／bot交接／checkpoint／切換回退／最新全套仍阻擋。未推送或部署，實作 `both`、文件 `none`。見[本階段證據與限制](multi-group-original-native-publication-20261212.md)。

2026-12-12 包間階段固定候選 `7ce5abf1f36b06b4cf10d47960ed8a37e6a9fe34`，使用2026-12-11 23:55:11最新清理副本（81帳號／39活動／206報名）與固定正式4563395，**17,892觀測／0偏差**，包括3,286完整HTTP／14,606原109表比較；實際原生保存成功28次，另有3組新舊交錯及2組本機原版產生的frozen承接，不冒稱正式待辦。相關10檔140項、兩套型別、451 HTTP／227 browser與2,728 blobs／17新runtime檔通過。原入口metadata **231／245、14缺失、0 option偏差**，不替代功能驗收；完整原操作／瀏覽器／授權／bot交接／checkpoint／切換回退及最新全套仍阻擋。來源2,745檔、副本118檔均實際還原核對後立即退役，原失敗保持。2026-12-12 00:01正式web／bot原生來源、manifest、Node與exe／cwd唯讀核對仍為固定4563395／schema19；未推送、合入main或部署。見[本階段證據與限制](multi-group-original-rooms-20261212.md)。

最新時間投票建立固定候選 `34b1c5124634fdc788a834857bff80bcada17683`，使用 **2026-12-11 22:36:35.376350（Asia/Taipei）** 新清理副本（81帳號／38活動／204報名）與固定正式 `4563395fff44e62e88a6292f73377dd904b68328`，兩批 **123,074直接觀測／0偏差**，含1,103完整HTTP及121,971次109原表比較。涵蓋建立／預設／授權、12組舊新交錯、2組原生與6種舊frozen承接／錯誤、重播、核對後改變；受控輸入不當成真正式待辦。30項新增檔測試、前批318相關測試、兩套型別、451 HTTP／227 browser及2,724 blobs／17新runtime檔各有通過結果，不冒稱最新全套。metadata **229／245、16缺失、0 option偏差**；其他恢復／瀏覽器／授權／完整bot交接／checkpoint與切換回退／最新全套仍阻擋，未推送、合入main或部署。來源2,741檔與副本118檔已實際還原核對後退役展開，按私人引用恢復。見[本階段完整證據與限制](multi-group-original-time-poll-create-20261211.md)。以下保留各先前候選當時的結果。

時間投票恢復最新固定候選 `248ba4864cba370c95ff0ced73175f618dd04dcf` 通過本階段：同一2026-12-11 18:28:54清理副本、固定正式4563395，**73,541直接觀測／0偏差**，包括620完整HTTP、109原表的72,921內容／rowid觀測及bot待送。4真實投票／81帳號與明確受控48狀態分別記錄，不把受控資料當真實交接；舊UUID回執與新版ballot交互首次2失敗已修正並保留。相關10檔238項、兩套型別、451 HTTP／227 browser及2,721 blobs／17新產物通過；最後一項測試參數型別修正不改執行行為。原入口metadata **227／245、18缺失、0 option偏差**仍只屬盤點。原生時間投票／瀏覽器、其餘恢復入口、登入／授權、完整bot交接及schema切換回退／最新完整回歸仍阻擋；未推送、合入main或部署。見[本階段證據與限制](multi-group-original-time-poll-20261211.md)。

最新候選固定來源 `25d17761735cf6907b2b77b7fca298b24e4732cd` 已恢復原 legacy 請求結果唯讀 check；同一117檔清理副本 **6,429／6,429觀測一致，0偏差**（4,685 HTTP／1,744原表），五份相同初始狀態與輸入、完整wire及來源／產物已獨立核對。2檔／32項、型別、344 source pins、451 HTTP／227 browser通過；2,706 Git blobs／17新原生產物核對，只有API start相較ffec171改變。副本原收據為0，受控收據不當成真待辦。最新metadata **223／245、22缺失、0選項偏差**只是入口盤點；ffec171完整回歸已因2,400秒期限中止，最新25d1776尚無完整回歸。其餘legacy、真checkpoint、瀏覽器／OAuth／PIN、完整bot與交接、版本組合／切換回退及最終新副本仍阻擋；未推送、合入main或部署，`releaseEligible:false`。詳見[本日最新進度與證據限制](multi-group-validation-20261211.md#原-legacy-請求結果唯讀查詢)。

最新草稿與建立識別本階段已通過：raw固定運行 `e1bd3d89af0c934efd28d66e231064e417fd2551`，最終來源 `ca595e551dbf997b1f77528098661d44c876a063` 只補齊投票測試收據，應用來源與17個全新API／bot dist逐檔相同。原四種草稿命令保留global UUID／signature／receipt、授權／解析順序、20次限流、frozen／restart及pending／sending刪除；持久建立識別保留global key、跨UUID不重建、target權限先於內容衝突、40次查詢限流與唯讀／原成分門檻差別。原合法resource操作不因缺少membership要求重新加入。

沿用 **2026-12-10 11:37:10.315049（Asia/Taipei）** 的117檔副本，本階段未刷新。草稿 **31,440／31,440**、71個實際帳號完整流程 **16,707／16,707**、4個實際投票建立識別 **1169／1169**一致；首輪260偏差完整保留並消除。同一raw來源重驗生命周期、結果GET、access、個人清除、管理、收據、隱私與一般／bot，合計 **201,195觀測／0偏差**。最終乾淨archive **12檔／246項單輪**、兩套型別、451 HTTP／227瀏覽器契約及error compiler通過，2695 blobs／17 dist／完整wire與來源獨立核對；受控收據／outbox不冒稱真pending。v33保留此前全部20765份證據及24 archives，再保存本階段3 archives。

management／consent與registration／preview寫入、26個缺失入口、真checkpoint／快取瀏覽器與OAuth、完整B01–B15與投遞交接、實際版本組合、升級／切換／回退含後續寫入、最新完整回歸及最終刷新副本仍未驗收，不能無感切換。metadata **219／245、26缺失、0選項偏差**仍退出1；先前367檔／5373項全套只屬f9949b49。實作 `both`、文件 `none`，未推送、合入main或部署，`releaseEligible:false`／`allActivityWriteDomainsAccepted:false`保持。見[草稿、建立識別與完整流程](multi-group-original-entry-20261210.md#原草稿寫入持久建立識別與完整流程)。

前一階段原生命周期寫入固定來源 `4f4ad928b190d5aa039a4b8acc277980eed57fd6`：保留原入口、授權／UUID／收據／revision順序、原signature與global receipt，以及pending／sending移除語意。同一 **2026-12-10 11:37:10.315049（Asia/Taipei）** 清理副本，33個實際活動的9種生命周期操作與frozen重試／restart／受控outbox，共 **38,973／38,973觀測一致、0偏差**；修復前同批38,973觀測／337偏差完整保留。前次331觀測中的2個global receipt偏差也已消除。另以同一新來源重驗結果GET、活動access／分享／複製、個人清除、管理、其他收據、隱私與一般／bot讀取，合計 **151,879觀測一致、0偏差**。相關 **8檔／132項單輪**、兩套型別、451 HTTP／227瀏覽器契約、error compiler與2,693 blobs／17新dist通過；獨立核對完整wire／摘要／來源通過。33筆frozen receipts與5種outbox狀態是隔離受控資料，不冒稱真pending；副本本階段未刷新。其餘draft／create intent、management／consent、registration／preview寫入仍未驗收，metadata仍 **219／245、26缺失**；最新全套、真checkpoint、前端／OAuth、完整bot及投遞交接、版本組合／切換回退與最終最新副本仍阻擋上線。未推送、合入main或部署，`releaseEligible:false`。見[生命周期寫入與重試驗證](multi-group-original-entry-20261210.md#原生命周期寫入重試與收據保全)。

前一階段原活動結果恢復固定來源 `623c276c4a6b85d194298f1e7a6d20f95f708379`：補回草稿／管理／生命周期／報名4個結果GET，保留原權限、解析順序、忽略query與已刪除活動的原恢復規則；同一 **2026-12-10 11:37:10.315049（Asia/Taipei）** 清理副本 **1,788／1,788觀測一致、0偏差**，含1,352完整HTTP與436原109表投影。副本實際收據為0，另有144筆相同受控收據，不冒稱真pending。新生命周期操作、retry與restart結果HTTP一致，但 **331觀測中有2次原全域 `request_results` 缺失偏差**，仍退出1；結果GET通過不等於原寫入／重試／跨領域操作編號已保全。同來源活動25,789、個人53,489、管理23,885、收據1,750、隱私3,212、一般／bot2,662重驗均一致；加結果讀取合計112,575一致，新增寫入331單獨保留失敗。相關10檔／120項單輪、兩套型別、451 HTTP／227瀏覽器契約與compiler通過，完整乾淨archive2,691 blobs／17新dist及獨立wire／來源核對通過。metadata **219／245、26缺失、0選項偏差**仍退出1；原寫入收據、其餘入口、真checkpoint、最新全套、前端／OAuth、完整bot與交接、版本組合／切換回退及最終最新副本仍阻擋。未推送、合入main或部署，`releaseEligible:false`。見[結果恢復與收據差異](multi-group-original-entry-20261210.md#原活動結果恢復與新操作收據差異)。

前一階段活動 access／share／copy-source 固定來源 `1450999b2d94b1f4c1289b2c834cd016ef2dbc83`：同一 **2026-12-10 11:37:10.315049（Asia/Taipei）** 清理副本，36活動／78帳號、完整HTTP與原109表投影 **25,789／25,789一致、0偏差**。保留原分享URL、複製欄位、忽略query、成分門檻先於解析、token／signature／receipt／current-access／revision順序、撤銷及30次限制；受控token接受71成功／7次原成分門檻403，全部帳號結果一致。副本實際有效token為0，受控token不冒稱真待處理邀請。同來源個人清除、管理、收據、隱私與一般／bot讀取另 **84,998觀測一致**，合計110,787。相關26檔／450項有分輪通過證據，非單輪全套；兩套型別、451 HTTP／227瀏覽器契約與compiler、2,689 blobs／17新dist及獨立wire／來源核對通過。metadata **215／245、30缺失、0選項偏差**仍退出1；首輪286687e的8,978觀測／716偏差與中止保留。最新全套、剩餘入口、真checkpoint、快取前端／草稿／OAuth、完整B01–B15與投遞交接、版本組合／升級回退及最終最新副本仍阻擋。未推送、合入main或部署，`releaseEligible:false`。見[活動入口完整對照與限制](multi-group-original-entry-20261210.md#原活動-access分享與複製的完整對照)。

最新稱呼修復固定來源 `418c4757cc418756dcdb9b334e835f2ad36b3642`：同一2026-12-10 11:37:10.315049清理副本全部**78帳號／47,388個回應、109張原表投影、receipt與狀態觀測全部一致**，其中1,940完整HTTP、390成功保存、78舊回執承接；21個成分／帳號名稱不同的真audit及history、原2次稱呼重複409與拒絕後DB不變保持。相關5檔／71項、型別／compiler／451 HTTP／227瀏覽器契約及固定2,673 blobs／17新dist通過，一般讀取另重驗**2,662／2,662一致**。首輪verifier誤把原409當應成功而中止，2,840觀測／0偏差與無最終報告保留，v2完整重驗未改產品。options **198／245、47缺失、既有選項偏差0**只是metadata、退出1。此新來源完整回歸／實際舊操作／cached UI／OAuth／完整Bot與投遞、backup metadata／其餘入口／切換回退仍阻擋；未推送、合入main或部署，`releaseEligible:false`。詳見[原稱呼保存完整對照與限制](multi-group-original-entry-20261210.md#原稱呼保存與舊回執完整對照)。

2026-12-11 原稱呼草稿v5相關 **5檔／71項**、兩套型別、error-display compiler及**451 HTTP／227瀏覽器契約**通過；完整原群稱呼raw對照與新來源完整回歸尚待驗證。舊receiptscope承接、損壞／撤銷拒絕與必要交易回滾已有最小隔離測試，正式群操作與真投遞未改；發布保持阻擋，`releaseEligible:false`。見[稱呼修復測試與範圍](multi-group-original-entry-20261210.md#原稱呼修復測試與固定來源準備)。

2026-12-11 02:02:13（Asia/Taipei），固定建置修復來源 `f9949b49b38e766484aa8e832fcd5d7ba9c50c41` 完整v3最終 **367檔／5,373項全部通過，0失敗／0 pending**，耗時3,097.81秒，標準設定／原timeout與斷言不變。2,671 blobs／17 dist及固定Node執行後核對一致，最低可用磁碟981,573,632 bytes。v1測試前錯誤、v2中止與窄重驗仍各自保留，不改記成功。這不是新稱呼草稿或全部原群操作的驗收；備份真metadata偏差、48缺失入口、實際舊操作、瀏覽器與投遞／版本組合／升級回退仍阻擋。發布範圍實作 `both`、文件 `none`，未推送、合入main或部署，`releaseEligible:false`。見[完整回歸結果與限制](multi-group-original-entry-20261210.md#固定來源建置修復與完整回歸重驗)。

最新 bot 管理候選固定為 `e37df64b71c88c2e9092b459f9e0f2ad9ec21d16`：相同 **11:37:10.315049** 清理副本、時間與輸入，直接使用乾淨 archive，**78 帳號、139 情境、17,646 個完整 bytes／全部 headers／資料與狀態觀測全部一致**。原空 runtime 的 GET 400、訪客 401 與 20 次原 pending 私訊提醒作廢均保全；合法設定輸入的 DB inspection 不當成成功 GET。提醒場景啟用 4 個實際未來活動並建立 224 個本機受控待辦，並非正式待送工作；已關閉帳號 tombstone 名稱另有最小成對測試。相同來源重驗管理登入／設定 **123 情境／14,459 觀測**及名冊／角色／備註 **276 情境／35,171 觀測**全部一致。相關 **11 檔／135 項**、型別／HTTP／瀏覽器契約與乾淨 archive **2,667 blobs／17 個 API-Bot dist**通過；前端未重建，最新候選完整回歸未完成。

原網址 v9 **2,659／2,662 一致、3 偏差**（backups 2、profile 1），options v10 **196／245 一致、49 缺失、選項偏差 0**，兩個盤點仍退出 1。保留 missing-runtime 500、關閉帳號提醒偏差及驗證器／runner 失敗，以完整 raw v4 重驗，不正規化原回應。新原 pending bytes 尚未交給 verified sender；實際 binding／sender adoption、舊待辦交接、完整 B01–B15／回呼、其餘原入口／寫入／瀏覽器／草稿及升級回退仍阻擋正式切換。未推送、合入 main 或部署，`releaseEligible:false`。見[本階段證據與剩餘阻擋](multi-group-original-entry-20261210.md#原-bot-管理提醒狀態與既有管理重驗階段)。

## 必須達成的結果

多群支援上線後，在尚未新增其他群的情境，現有群全部操作必須與切換前實際正式版本一致。操作入口、步驟、資料、排序、計算、權限、設定、錯誤與恢復，以及 bot 指令、回呼、通知與投遞語意均須保全。任何偏差或未驗證項目都阻擋正式切換，不採「盡量保持」或只驗證主要流程。

原使用者不因群模型新增而被要求選群、加入、重新設定、重新登入或重做仍有效的 PIN／QQ 找回授權。原管理者的業務與維運操作須承接原授權；職責拆分與跨群隔離不能成為遺失原操作的默認豁免。新群的隔離另依[多群驗收矩陣](multi-group-isolation-plan.md#10-驗收矩陣)核對，不能以原群專用 runtime 或無群查詢保全舊行為。

## 對照方法

1. 切換前唯讀核對實際 web frontend／API、bot、群名服務的完整來源與運行產物，以及 schema、設定和依賴。基準取自實際正式服務，不能用本機 main、歷史功能清單或較舊介面替代。
2. 使用同一份最新清理一致性副本建立兩份獨立候選。保留刪除紀錄，核對來源摘要、擷取時間與範圍；清除正式憑證與真實待送工作，停用外部投遞。舊流程與新版流程使用相同初始資料、身份權限、時間、設定、輸入及受控外部回應。
3. 新版候選僅有遷移得到的原群，不先建立 B／C 群。以基準相同的操作者逐項完成全部操作，包含成功、拒絕、取消、衝突、過期、斷線、重啟與未知結果恢復等原有分支。
4. 比對畫面與操作步驟、HTTP 狀態和業務結果、寫入與歷史、通知內容／次數／目的地、投遞狀態及其他副作用。只列明新增群鍵、scope 和通用路由解析等內部差異；不得藉正規化忽略資料、排序、金額、權限、設定、提示、通知文字或操作結果的偏差。舊網址仍須保留原目標與任務內容。
5. 原有效登入、找回授權與未完成操作的切換承接須另有隔離的受控證據。測試憑證只對本機副本有效；synthetic 狀態不冒稱正式擷取到的 pending 狀態。只比對資料表或只測切換後新建操作，不能證明原操作可延續。
6. 每項保存固定來源、前後狀態、輸入、對照結果與證據。結果只分為通過、偏差、未驗證；偏差須列出實際差異並修正，未驗證不算通過。所有原操作均通過後，再完成多群、實際版本組合及升級／回退驗收。

## 全部操作的覆蓋要求

以[既有功能清單](unified-rebuild/01-capability-inventory.md)為起點，再補上切換前正式版本新增的所有入口與行為；歷史清單的數量及 passed 狀態不能當作本次完整性證明。

| 範圍 | 必須與基準一致的操作與結果 |
| --- | --- |
| 入口與頁面 | 舊網址、分享／通知深連結、查詢參數與 hash、首頁與工作頁進入、按鈕／欄位／快捷鍵、單群自動進入及原操作步驟 |
| 帳號與資格 | 訪客、登入／註冊、QQ 綁定、裝置、登出、成分門檻、隱私同意、原活動資源授權及拒絕結果 |
| PIN／QQ 找回 | 開始、授權、完成、取消、衝突、原到期規則、有效裝置與 token 延續，以及遺失回應查回；不要求重做仍有效的授權 |
| 活動與報名 | 草稿、建立／發布／修改、生命週期、邀請／認領／協辦／交接、本人／同行／代報、候補順序、退出、出席及名冊 |
| 投票與分房 | 選項、填答、排序、管理／定案、既有安排、試算、採用、房間與付款人、容量、歷史與分享 |
| 款項與結算 | 金額／捨入／分攤、款項申報／核對／沖銷、版本、鎖定／重開、名冊快照、圖片、私人收款碼庫及完整結果查回 |
| 成分與音樂 | 選擇／程度／上限、欄位／聯絡／稱呼、詞條管理、排行／比較／匹配／圈子／趨勢、留言、分房來源、搜尋及分享 |
| 番劇與本人資料 | 條目、歌曲、觀看／熟悉／分享狀態、同好、個人歌曲與外觀偏好；資料順序、可見範圍及更新結果 |
| 管理與保全 | 原管理入口、註冊政策、成分關聯／移交／PIN、設定與模板、匯出／備份／恢復、帳號與成分刪除、原維運授權 |
| 草稿與 PWA | 已保存與未提交原稿、精確原 bytes、原 UUID／內容、未知結果與重試、多分頁、更新／重啟／離線恢復；不丟稿、不重播 |
| Bot B01–B15 | 全部既有指令／別名、選場／短碼、原回覆與按鈕回呼、通知觸發／內容／目的地／次數、模板、限流／勿擾、縮寫、連線恢復與去重 |
| 投遞交接 | 原 pending／retry／sending／uncertain／sent／simulated／history 與 pacing 的延續；不重送、不漏送、不模擬轉真送，只有一個實際投遞者 |
| 外部服務與共用操作 | 合作方 API、群名刷新／人工暫停、搜尋與解析、收件匣、語言、錯誤與恢復、備份排程及原服務授權 |
| 升級與回退 | 升級後原操作及未完成狀態可延續；回退保留後續業務寫入、刪除權威、通知終態及群隔離 |

## 目前尚未達標

2026-12-12 原群參與者恢復候選 `c770e89e39661473d0b714fc6f27fc6314028e32` 已接回 inspect／retry；首輪6檔299項通過，追加fixture的307項保留306通過／1個schema身份重用拒絕，修正為合法隔離案例後本檔 **137／137通過**，兩套型別與451 HTTP／227 browser綁定通過。乾淨固定來源2,744 blobs／17 runtime及2,761檔實際還原退役完成；空隔離DB的metadata預檢 **239／245、6缺失、0 option偏差**只證明註冊，不是最新線上副本功能驗收。此候選的新副本與固定正式版直接對照、personal／settlement／finance、完整browser／授權／bot交接／版本組合／checkpoint／切換回退／最新全套仍未完成，正式schema20 startup守衛保持，沒有推送或部署，`releaseEligible:false`。見[參與者恢復本階段與限制](multi-group-original-participants-progress-20261212.md)。

2026-12-12 邀請恢復候選 `32f93df1d053661acf5a2aff5e5c964032113f81` 已完成指定情境固定正式版對照：16:48:29 最新清理副本 81 帳號／39 活動／207 報名，**136,773 觀測／0 偏差**（850 完整 HTTP、135,923 原 109 表的欄位／明確 rowid／排序比較）。39 活動各六類、全部帳號、78 受控 membership／通知政策矩陣、4 optional bot 失敗及3組本機原版 frozen 回執；149 成功提交、248 原拒絕。副本實際 token／管理邀請／角色均0，不能稱為正式待辦驗收。23 檔／677 項、兩套型別及451 HTTP／227 browser契約通過，原失敗保持；2,741 blobs／17新runtime及完整觀測獨立核對，來源／runtime2,758檔與snapshot118檔實際還原後退役。metadata **237／245、8缺失、0 option偏差**仍只屬盤點；participants／personal／settlement／finance及完整browser／授權／bot交接／版本組合／checkpoint／切換回退／最新全套仍阻擋，正式schema20 startup守衛保持。沒有推送、合入main或部署，實作 `both`、文件 `none`、`releaseEligible:false`。詳見[邀請恢復固定對照與限制](multi-group-original-invitations-progress-20261212.md)。

目前完整單元回歸及局部瀏覽器／副本驗收已取得成功，詳見[實作紀錄](multi-group-isolation-progress.md#原稿恢復完整回歸與分群成分找回)。這些結果不代表上述全部操作已逐項對照。

2026-12-09 22:45:13（Asia/Taipei）重新擷取清理一致性副本，候選僅遷移原群、沒有建立新群，實際對照固定正式 `4563395` 與候選 `63f17ba`。已修正活動列表遺漏候補位置／待確認狀態，以及未填成分的會員草稿列表多加門檻；相關 74 項回歸、型別與 API／bot 建置通過。原欄位、四種測試登入身份及 bot 別名有一致證據，但原管理／API 入口、訪客權限與拒絕回應等仍有偏差，不能宣稱全部操作保全。完整結果見[本次單群對照](multi-group-single-group-parity-20261209.md)。

原找回缺口已擴展到五個受控切換階段：pending、已附／verified OAuth、authorized 及 completed 原結果都會因沒有承接授權而 unavailable；原 pending 重試另因簽章變更回傳 REQUEST_CONFLICT。原欄位、到期時間及 token 身份保存仍不足以延續原操作，必須修正。正式 scoped runtime、原業務／維運／服務授權、bot 投遞交接、完整 B01–B15 與最新副本升級／回退等項仍須完成證據。

2026-12-10 08:22:37（Asia/Taipei）最新清理副本與候選 `403eaff` 對照：公開詞條／建立者名稱及查詢拒絕順序已修正，門檻開／關 240 個原始觀測一致。補齊固定原版 worker 後，一般讀取 96／100 一致，活動原成功 728 個仍全部一致；活動拒絕偏差由 379 降至 99。相關 163 項及完整本機建置通過；後續獨立工作樹 `f568db6` 恢復出席／結算／包間拒絕語意，13 檔 133 項、TypeScript 與 API／bot 建置通過，原始活動讀取 **1,260／1,260 一致**、拒絕差異 **99 → 0**，門檻開／關 240 個原始觀測亦重驗一致。固定 `403eaff` 的完整 serial 回歸最終為 5,206 項通過、2 timeout，不是 `f568db6` 的完整回歸。該階段剩餘投票 token／參加紀錄差異已在下述 `0d567a6` 消除；原授權、管理／舊入口、bot 原文／URL 及交接仍阻擋上線。詳見[最新單群驗證](multi-group-single-group-parity-20261210.md)。

schema 20 startup guard 與 `releaseEligible:false` 保持。文件是人工驗收與發布規則，沒有自動證明全部操作一致的功能；本輪僅本機修改與驗證，尚未正式切換。

2026-12-10 後續原群對照：固定 `0d567a66608a3dd6d193417651279de2dbfe0ace`，一般讀取 100／100、活動 1,260／1,260、公開 query 240／240 及投票延續 HTTP／回執／72 張表投影 95／95 一致。相關回歸 19 檔／181 項、型別與 API／bot 建置通過。較早 `403eaff` 完整回歸為 5,206 通過／2 timeout；無重負載的原期限單檔重驗 35／35 通過，不改記整輪成功。原 session／管理與 API 入口、找回採用、bot 原文／投遞交接、瀏覽器及升級／回退仍阻擋發布，詳見[最新證據與限制](multi-group-single-group-parity-20261210.md)。

同日已整合至本機功能分支 `a758c3b77a478d37ec9bea08349ab2067b9c0181`，標準 Vitest 設定 21 檔／205 項、型別與 API／bot 建置通過；主樹直接原版對照仍為一般 100／100、活動 1,260／1,260、公開 240／240、投票 HTTP／回執／表投影 95／95 一致。最新版完整回歸另用 `full-regression-v5.log` 與固定來源紀錄，不冒用舊輪結果；尚未合入 main、推送或部署。

2026-12-10 Bot 階段固定 `980b8e726881fea632e350962423fd296b274a5a`：原群回覆 **1,030／1,030**、別名 **244／244**、活動通知 **1,120／1,120**、入列 **455／455**、投遞結果及完整本機 QQ POST **442／442**、投票 **1／1**、迎新 **4／4** 原始對照一致；原群網址／排行文案偏差已消除，新增群隔離回歸保持。相關 73 項、型別與 API／Bot 建置通過。修正前 `ac04245` 完整回歸 v5 **357 檔／5,232 項通過**，不含最新 Bot 修改。原 session／匿名入口、原 API／管理／找回、舊表單 token、目的頁與 pending 交接等仍阻擋上線，詳見[Bot 階段證據](multi-group-bot-parity-20261210.md)。

同日款項／結算固定 `0fcbff05a2b79efae193dc8721c2879211daedd3`：原群 token、簽章與回執偏差已修正，實際副本的原預覽、舊未提交表單、已完成結果切換後恢復及 72 張表投影 **514／514 一致**；相關 99 項、型別與建置通過，新群舊格式 token 拒絕保持。原 namespace／瀏覽器草稿、全部寫入及其餘授權／投遞／升級回退仍阻擋發布，詳見[本階段對照](multi-group-finance-parity-20261210.md)。

2026-12-10 原成分認領階段補驗完成：原 URL／headers、PIN／QQ 切換延續、取消／replacement／未知結果及不影響認領的設定狀態變更，固定來源三種身份共 5,709 個直接觀測一致；財務另 514 個一致，18 檔／232 項相關回歸與型別／契約／全新 API-Bot 建置通過。先前完整 v6 仍為 355／357 檔、5,235／5,237 項通過的失敗結果，不含本認領修正；隔離 bot restore 整檔 46 項通過不替代完整重驗。設定入口及其餘原操作仍待驗證，正式 startup guard 與發布阻擋保持。見[原認領延續證據](multi-group-claim-parity-20261210.md)。

2026-12-10 13:23:24（Asia/Taipei）完整 v7 結束，主樹 `72d08cf`／運行來源 `bcbba27`，原設定、timeout 與斷言下 **357 檔／5,247 項全部通過**。後續原入口候選 `4762fd0` 的 16 檔／197 項、型別／契約與全新 API-Bot 建置通過；最新副本原網址對照 2,662 個觀測中 **34 個偏差**，245 個原 V2 operation options 中 **67 個入口缺失**。原 session／管理／動漫／個人資料、設定與註冊、legacy 結果查回、瀏覽器／草稿、投遞及升級回退仍阻擋發布；新入口來源的完整回歸尚未執行。見[原入口驗證與失敗紀錄](multi-group-original-entry-20261210.md)。

同日原登入／session 候選固定 `dd3319670a750dfc20a5de8be272a97fefc7ba2f`：最新清理副本上 **117 個情境、9,927 個原回應／cookie／表投影全部一致**，包含本機產生的有效 pending／verified QQ 授權承接。原群完整 session 4／4 一致，原網址讀取 **2,632／2,662 一致、剩餘 30 偏差**；67 個入口缺失尚未解決。相關 71 項、HTTP host／回應 15 項、型別／契約與固定來源全新 API-Bot／前端建置通過。初次原回應多出 navigationMode 的 135 偏差保留並以新版本重驗，不正規化比對；正式 OAuth 交接、全部操作、瀏覽器及新候選完整回歸仍待驗證。尚未推送、合入 main 或部署，發布範圍 `both`，`releaseEligible:false`。詳見[登入階段與剩餘阻擋](multi-group-original-entry-20261210.md)。

同日原動漫讀取候選 `06e0d4392f2538b3dfdc9ddf98799efd92344097`：保全原四個 GET 的忽略 query、HEAD 與 cookie／scope 順序，明確群 query 及跨群隔離保持。清理副本全數 **110 作品、78 帳號**的 **2,746 個完整回應 bytes／所有 headers／資料投影觀測一致**。相關 **59 項**、型別／契約及固定 SHA archive 的 **2,658 blobs／17 個全新 API-Bot dist**通過；本階段未重建來源未變的前端。原網址讀取 **2,644／2,662 一致，剩餘 18 偏差**，入口 metadata **182／245 一致、63 缺失、選項偏差 0**；兩個盤點程序仍退出 1。第一輪 12 個登入邊界偏差及測試／建置工具失敗保留。動漫寫入、原簽章／回執、provider、管理／其他原入口、瀏覽器與投遞交接、候選完整回歸及升級／回退仍阻擋正式切換。發布範圍 `both`，`releaseEligible:false`；詳見[本階段範圍與失敗紀錄](multi-group-original-entry-20261210.md#原動漫讀取與查詢參數階段)。

同日動漫寫入固定候選 `281c5ffc40f56605bf5207857c3ea089bf603128`：原簽章／錯誤／receipt 格式與實際時間、有效舊回執重試及 provider 行為，在清理副本 **411 情境／33,497 個完整 bytes、全部 headers、provider 次數與資料觀測全部一致**；四個動漫 GET 另重驗 **2,746／2,746 一致**。相關 **78 項**、型別／契約與全新 archive **2,660 blobs／17 個 API-Bot dist**通過。保留首輪中止且 1 偏差原文未保存的限制；第三輪 3 個 native HTTP `Date` 偏差有完整原文，僅在私人程序控制標頭產生前的共同時鐘後第四輪通過，不正規化回應。原網址一般盤點先前只比較解析後 JSON，新增完整 bytes／headers 的 v5 為 **2,642／2,662 一致，剩餘 20 偏差**，新發現 `/me/music` 欄位順序 2 筆；管理 14、其他入口 4 與 **63 缺失入口**保持阻擋。正式 OAuth／待辦交接、全部原操作、瀏覽器、候選完整回歸及升級／回退仍未完成；未推送、合入 main 或部署，`both`／`releaseEligible:false`。見[寫入階段與證據限制](multi-group-original-entry-20261210.md#原動漫寫入有效回執與完整-http-對照階段)。

同日原成分讀取候選 `e039bab98f98d29a838b867bbf9cee2fdffb2eb5` 消除原 `/me/music` 的 JSON 欄位順序偏差，明確群格式與隔離保持。清理副本全數 **78 帳號、548 個完整 bytes／全部 headers／投影觀測一致**；原網址完整 HTTP v6 **2,644／2,662 一致，剩餘 18 偏差**，一般讀取 **100／100**。相關 **43 項**、型別／契約與全新固定 archive **2,660 blobs／17 個 API-Bot dist**通過；初次新群詞條 fixture 與 cleanup 型別失敗保留。動漫相關 10 個來源未變，前一階段動漫結果仍固定於 `281c5ff`；新候選完整回歸未執行，管理 14、其他入口 4及63缺失入口、其餘原寫入／瀏覽器／交接／升級回退仍阻擋正式切換。發布範圍 `both`，未推送、合入 main 或部署，`releaseEligible:false`。見[成分讀取階段](multi-group-original-entry-20261210.md#原成分讀取欄位順序階段)。

同日原管理登入／救援／設定候選 `0a8a513f2eca22ba1bc69d6a3b87be392eaa6c5c` 恢復七個原操作，以私有 binding 限定不可變原群，保留原 cookie、scope／CSRF、設定版本、備份與交易語意。清理副本全數 **78 帳號、123 情境、14,459 個完整 bytes／全部 headers／109 張原表與 policy 觀測一致**；16 個舊有效 cookie 由本機原版產生，不能冒稱正式憑證／待辦交接。相關 **94 項**、型別／契約與乾淨固定 archive **2,663 blobs／17 個 API-Bot dist**通過，未重建前端。第一轮 72 個限流計數偏差有完整原文，修正驗證器的單邊 fixture 請求地址後重驗通過，原限流與原失敗保留。原網址 v7 **2,652／2,662 一致、10 偏差**；options v8 **189／245 一致、56 缺失、選項偏差 0**，兩個盤點仍退出 1。原名冊／角色／metadata、bot／備份救援、其他原寫入／瀏覽器／交接及最新候選完整回歸／升級回退仍阻擋正式切換。發布範圍 `both`；尚未推送、合入 main 或部署，`releaseEligible:false`。見[本階段證據與限制](multi-group-original-entry-20261210.md#原管理登入救援-cookie-與設定階段)。


同日原管理名冊候選 `4e32745cc46c98237d4477c010daf8ff5adb2460` 恢復六個原名冊／角色／備註／操作查回入口，原群 membership 與管理版本同交易同步，其他群資料及權限保持隔離。清理副本 **78 帳號、276 情境、35,171 個完整 bytes／全部 headers／109 張原表與角色投影觀測全部一致**，成功備註與角色寫入有明確 status 斷言；本機原版產生 2 個舊 acknowledgement／6 個救援 cookie，不冒稱正式待辦交接。相同固定來源重驗原登入／設定 **123 情境／14,459 觀測一致**。相關 **132 項**、型別／契約、乾淨 archive **2,665 blobs／17 個 API-Bot dist**通過；原 v3 timeout、型別失敗及 raw v1 非法 QQ fixture 中止保留，v2 合法資料完整重驗，不放寬契約。原網址 v8 **2,656／2,662 一致、剩餘 6 偏差**（bot 3、backups 2、profile 1），options v9 **195／245 一致、50 缺失、選項偏差 0**。其餘原操作、完整瀏覽器／草稿、B01–B15／交接及最新完整回歸／升級回退仍未驗收，不能切換；發布範圍 `both`，未推送、合入 main 或部署，`releaseEligible:false`。見[本階段證據與失敗限制](multi-group-original-entry-20261210.md#原管理名冊角色備註與操作查回階段)。

2026-12-11 備份來源 `4b89f75da129f60e93b2ae8f2f9d762dfe18b7c5` 恢復原列表／目前與歷史下載，相關 **13 檔／190 項**、型別／契約及固定 **2,669 blobs／17 API-Bot dist**通過。其完整 serial 回歸最終 **355／366 檔、5,348／5,359 項通過，11 失敗、0 pending**。9個原 Python 對照因 archive cwd 的 Git prefix 找不到固定來源，獨立 Git context 下新 `8159c62` 的9檔244項通過，不改記舊全套成功；另2項是 Docker 漏帶工具與動態錯誤文字編譯的真來源缺口，待修復。沿用 2026-12-10 11:37:10.315049 清理副本，備份 **7 情境／86／87 一致**，新 metadata 真實 schema19／20 與大小10,804,304／12,860,496 bytes 仍偏差，不假報或正規化。一般 **2,661／2,662 一致**，profile200／404缺口保持；options **196／245、49 缺失**只是 metadata。

同日歷史修復 `5175236aecff53d5cd9f81ed630aafdd0a0b82f7` 消除較晚群 both-scope 刪除令原舊備份200變503的問題。只在完整驗證的 disposable archive replay，保留完整簽章／lineage、不造缺少群／authority／receipt，live verifier保持。實際副本重驗原與指定群舊下載200、刪除資料未恢復、冪等、live／archive／來源不變、外部呼叫0。相關 **72 項**、型別／契約及另核對 **2,669 blobs／17 dist**通過，此修復來源完整回歸尚未執行，不能冒用 `4b89` 全套。再次備份 **86／87**、一般 **2,661／2,662**、上述49缺失保持；管理登入／設定、名冊／角色、Bot管理 **67,276 觀測全一致**。首次 probe 漏設 HTTP 時鐘的失敗保留，新 v2 設置後重驗。其餘原操作／實際歷史／瀏覽器／交接／完整 Bot／運行組合／升級回退仍未驗收，禁止切換。實作 `both`、文件 `none`；未推送、合入 main 或部署，`releaseEligible:false`。見[本階段證據與限制](multi-group-original-entry-20261210.md#原備份匯出歷史承接與較晚群刪除驗證)。

2026-12-11 原profile讀取來源 `8159c62edb34f4fd24456f2a3321c2d518c60079` 使用原GET registrar與私有原群membership binding，保留nickname與原audit ID、ignored query、HEAD及拒絕語意。清理副本 **78帳號／783完整HTTP觀測全部一致**，一般原網址 **2,662／2,662一致**，options **197／245、48缺失**只是metadata。相關 **19項**、型別／契約及固定 **2,671 blobs／17 dist**通過，原5秒timeout失敗保留、獨立情境在原期限重驗；備份仍 **86／87**。原稱呼寫入／回執／未知結果／bot語意與此來源完整回歸尚未完成。私人v18有verifier版本路徑更正，已保留兩版本並恢復早期seal，不把v18當有效路徑不變索引；副本與測試原文不變，後續新索引另核對。仍未推送、合入main、部署，實作 `both`、文件 `none`、`releaseEligible:false`。見[原profile讀取證據與限制](multi-group-original-entry-20261210.md#原個人資料讀取階段)。

2026-12-11 建置修復來源 `f9949b49b38e766484aa8e832fcd5d7ba9c50c41` 補齊 Docker 的原 path injection 工具與固定 literal 備份錯誤 constructor，原錯誤／生成文案 bytes 保持。相关 **5檔／54項**、型別／錯誤編譯／451 HTTP／227瀏覽器契約、固定 **2,671 blobs／17 dist**通過；獨立 archive Git context 與兩個真 Python baseline 已核對，完整回歸準備重驗、尚無最終結果。沿用 2026-12-10 11:37:10.315049 副本，個人資料 **783／783**、一般原網址 **2,662／2,662**完整HTTP一致；備份 **86／87**與新metadata真schema／大小偏差、options **48缺失**保持，不能切換。發布範圍實作 `both`、文件 `none`；未推送、合入main或部署，`releaseEligible:false`。見[建置修復與重驗範圍](multi-group-original-entry-20261210.md#固定來源建置修復與完整回歸重驗)。

2026-12-11 原稱呼PUT缺口在固定 `f9949b4` 的實際清理副本確認：78帳號的保存與重試原版各78次200、候選全數404；**312完整HTTP觀測／156一致／156偏差**，來源與候選DB保持。73帳號有成分，21個成分名稱與帳號稱呼不同；保存原帳號稱呼仍新增21筆audit與21筆成分history，不能一概視為no-op。原稱呼UI未知結果使用相同PUT／保留UUID重試，來源核對不替代快取／草稿瀏覽器驗收。另一工作樹有未提交相容草稿，僅6檔語法解析及source pin檢視，型別／測試／固定建置／raw未完成、不算已修復；f994完整v3另行執行。仍有48入口與metadata／其餘驗收阻擋，未推送、合入main或部署，草稿 `both`、文件 `none`、`releaseEligible:false`。見[原稱呼缺口與證據限制](multi-group-original-entry-20261210.md#原稱呼寫入缺口與草稿準備)。

2026-12-11 原稱呼來源 `418c4757cc418756dcdb9b334e835f2ad36b3642` 在同一 12/10 11:37 清理副本 **78 帳號／47,388 觀測全一致**，含 78 個本機切換前原回執、原 2 次 `MUSIC_NAME_IN_USE` 409；5 檔／71 項、型別／契約及固定 archive 通過。完整 v3 **367 檔／5,373 項通過**僅屬建置修復來源 `f9949b49b38e766484aa8e832fcd5d7ba9c50c41`，不冒用為稱呼或後續候選全套結果。原失敗／中止保持，見[稱呼與完整回歸紀錄](multi-group-original-entry-20261210.md#原稱呼保存與舊回執完整對照)。

同日原外觀來源 `700cce8f0c8f12cc8c18369c7ee10e5ca4705098` 保全四個原 GET、原 POST、停用圖片公開連結與兩個 legacy file URL，以私有原群 binding 保留原 hash／權限／receipt／解碼後檢查／cache／audit 交易。固定正式 `4563395` 與同一 **2026-12-10 11:37:10.315049（Asia/Taipei）** 清理副本完整對照 **13,340／13,340 一致、0 偏差**（566 HTTP／12,644 原表投影／4 receipt 及完整性等），含 78 帳號／2 管理者、2 個本機原版切換前帳號／救援回執、6 次解碼中背景變更。真副本 0 桌布／0 asset，合法上傳使用副本內兩張已核對 PNG／JPEG；缺圖 reference 僅作本機邊界。相關 **5 檔／70 項**、兩套型別／451 HTTP／227 瀏覽器契約、乾淨 **2,675 blobs／17 dist**通過。原缺口 172 HTTP／169 偏差、raw v1／v2 不同背景輸入導致各 3,884 觀測／4 偏差的中止與初次測試／型別失敗均保留。

同一 `700cce8` 稱呼 **47,388／47,388**、一般讀取／bot 回覆／別名 **2,662／2,662**全一致，metadata options **202／245、43 缺失、選項偏差 0**仍退出 1。此新來源全套、原 checkpoint 真 schema／大小與保留規則、其餘原操作／真正瀏覽器草稿／OAuth／投遞交接／B01–B15／版本組合／升級回退與最終最新副本仍未驗收，不能切換。未推送、合入 main、部署、正式寫入或真 QQ 投遞；實作 `both`、文件 `none`、`releaseEligible:false`。見[本階段證據與中止限制](multi-group-original-entry-20261210.md#原外觀桌布與切換前回執對照)。


2026-12-11 原隱私讀取／審核與成分預覽最終來源 `ad5c247e8ce5a7cdb4214ba70097f8dd8198d9da`：沿用12/10 11:37清理副本，78帳號／2管理員／救援／97成分的 **3,212／3,212**完整HTTP／原表觀測一致。切換前已閉帳申請以不可變來源證明保留；新v5閉帳審核500缺口以獨立append-only review metadata修復，原tombstone／收據／ledger不改，原寫入保護保持。最小隔離案例驗證新審核、重送、required rollback、恢復共享歷史與完整ledger verifier，不冒稱實際checkpoint／回退驗收。最終 **7檔／106項**與 **6檔／82項**、型別／error／451HTTP／227瀏覽器契約及乾淨 **2,678 blobs／17dist**通過。

同一最終來源重驗外觀 **13,340**、稱呼 **47,388**及一般讀取／bot回覆／別名 **2,662**觀測全一致；options **207／245、38缺失、選項偏差0**仍退出1。原5個erase／delete／reset／receipt入口、活動與legacy缺口、真checkpoint metadata／保留規則、最新完整回歸、瀏覽器／草稿／OAuth／B01–B15交接／運行組合／升級回退與最終最新副本仍阻擋無感切換。初始556缺口、測試失敗與2,952觀測後限流預期錯誤中止，以及中間來源v5審核500的原文均保留。未推送、合入main、部署或真投遞；實作 `both`、文件 `none`、`releaseEligible:false`。見[範圍、修復與證據限制](multi-group-original-entry-20261210.md#原隱私讀取審核與成分清除預覽)。


2026-12-11 原刪除收據來源 `1eca41b96391f0308b49a3e3eb3b0b4f7bcf6f34` 保全切換前V1/V2個人與管理收據，保持原UUID／結果bytes、body-only個人proof與管理／救援CSRF及拒絕順序，以不可替換的離線來源證明防止採用他群收據。沿用12/10 11:37清理副本，本機原版成功建立5份收據後遷移，完整 **1750／1750一致、0偏差**（1205 HTTP／545原表投影）；原副本收據0，不冒稱正式待辦。**9檔／152項**、**6檔／88項**、型別／451 HTTP／227瀏覽器契約／error與乾淨 **2681 blobs／17dist**通過。同一來源隱私 **3212／3212**、一般讀取／bot回覆／別名 **2662／2662**一致，options **209／245、36缺失**僅metadata。原實際erase／delete／reset三入口、其餘原操作／真checkpoint metadata／最新全套／瀏覽器／投遞交接／升級回退仍未達標；原測試與ENOSPC失敗、中止保留，空間恢復後依序完整重跑。實作 `both`、文件 `none`，未推送、合入main或部署，`releaseEligible:false`。見[收據承接、證據與限制](multi-group-original-entry-20261210.md#原刪除收據的切換承接)。

2026-12-11 原管理刪除／RESET來源 `a627351657c65a6847cea846d7cba79ad58e7cf9` 以獨立簽署V6承接原V2 signature／UUID／結果、權限／限流／durable append／交易及恢復，保全原群來源與他群資料。沿用 **2026-12-10 11:37:10.315049（Asia/Taipei）** 的117檔副本，97份成分逐筆刪除及2管理員／救援共3次RESET、100次成功指令，**23,885／23,885觀測全部一致**（995完整HTTP／22,890原109表投影）；78帳號以合法confirm驗證權限。收據 **1,750**、隱私 **3,212**及一般讀取／bot回覆／別名 **2,662**同來源全一致；相關 **20檔／330項有通過結果**、型別／451 HTTP／227瀏覽器契約／error及乾淨 **2,684 blobs／17dist**通過。磁碟門檻失敗與驗證器中止保留，單檔重驗未調低原256 MiB門檻；最新全套尚未完成。metadata **211／245、34缺失**，個人music／account／both erase、活動與legacy缺口、真checkpoint／瀏覽器／OAuth／B01–B15投遞交接／版本組合／升級回退及最終最新副本仍阻擋。未推送、合入main或部署；實作 `both`、紀錄 `none`、`releaseEligible:false`。見[完整證據與限制](multi-group-original-entry-20261210.md#原管理成分刪除與全群重置)。

同日同一 `a627351`來源繼續驗證個人清除提交缺口：原版music／account／both各成功一次，78帳號／訪客三target以合法confirm驗證234次409與3次401；完整 **1,248觀測／371偏差**（261 HTTP／110原表投影偏差），候選入口仍缺，退出1、未實作或驗收成功。v1錯把scope變更預期403的中止保留，v2按原409完整完成。管理階段 **20,095證據／19 archives**獨立重核對通過；資源不足與透明壓縮／乾淨舊checkout退役保持完整Git來源、bytes與副本，不放寬門檻。運行程式未改，本階段 `none`、未推送或部署；全部發布阻擋保持。見[個人提交對照與限制](multi-group-original-entry-20261210.md#原個人清除提交缺口重驗)。


## 原個人清除階段：48ffe91 固定來源

2026-12-11 固定 `48ffe91f40b986274d9f01b1292cde72c3cec6b4` 完成原個人 music／account／both 提交的實作及本階段對照。使用原V1 UUID／簽章／結果與獨立signed V7原群來源／lineage；原權限、revision、receipt順序、6次限流、成分／帳號清理、durable rollback與恢復保持。全域帳號關閉的他群active work阻擋與他群已轉屬他人的QQ綁定保全另有隔離反例測試；原群單群語意不因這些跨群保護改變。

沿用 **2026-12-10 11:37:10.315049（Asia/Taipei）** 的117檔清理副本，對照正式 `4563395fff44e62e88a6292f73377dd904b68328`。78帳號三target逐一從同一初始副本執行，**53,489觀測全部一致／0偏差**，包含1,714完整HTTP與51,775次109張原表投影。主提交成功198次（music73／account65／both60），其餘與原版同樣拒絕；另有234次stale409／3次visitor401、receipt／secret／replay／limit／rollback／append failure／restart。全部headers與原bytes比較，在資料產生前控制相同token亂數，不正規化或排除hash欄位，外部呼叫0。

同一來源重驗管理刪除23,885、收據1,750、隱私3,212、一般讀取／bot回覆與別名2,662，全部一致。21檔／371項相關與遷移／備份測試、兩套型別、451 HTTP／227瀏覽器契約及error compiler通過；完整SHA乾淨archive核對2,687 blobs／17全新API-Bot dist，非正式包、前端未重建。獨立wire／hash／長度／帳號與table比較數／script與log摘要核對通過；失敗草稿、來源pin失敗、建置與驗證器中止、先前personal baseline均保留。詳見[原入口階段紀錄](multi-group-original-entry-20261210.md#原個人清除提交與固定來源完整對照)。

目前options為212／245、33缺失、0選項偏差，仍是退出1的metadata盤點。原個人提交已通過本階段副本對照；活動與legacy其餘入口、真checkpoint規則、快取前端／草稿／OAuth、完整B01–B15及投遞交接、最新完整回歸、實際版本組合、升級／切換／回退含後續寫入、最終刷新最新副本仍未完成。不得據此宣稱全部原群操作已一致或可正式切換。先前367檔／5,373項全套只屬f9949b49，不能冒用為48ffe91回歸。實作範圍 **both**、文件 **none**；未推送、合入main、部署或正式寫入，`releaseEligible:false`／`permissionBindingsComplete:false`與正式startup保護保持。

## 2026-12-11 本機資料退役核對

發布範圍 `none`。本輪核對本機歷史包用途，移除 29 份已退役 Qgroup Docker 映像與 3 份早期原生包；保留發布紀錄對應的目前／前一版原生組合與 parser 映像。另 27 份停用來源以完整摘要與壓縮包保留，54,067 檔／1,745 目錄完成實際還原核對後再次退役展開副本。原 v33 20,970 筆、117 檔清理副本、固定 oracle／Node、原失敗結果及未提交草稿保持，維護工具 22 項通過。所有工作樹總量約 5.02 GiB、artifacts 約 3.88 GiB；不能將剩餘歷史資料一律稱為必要，也不能將此清理當成新的功能／正式版本對照通過。逐項用途、還原限制與私人索引見[磁碟清理紀錄](project-disk-cleanup-20261211.md)。

## 2026-12-11 原報名與安排確認

固定 `14c5f552b2f89a93831ab9a875722088eaa7b1c7` 使用 12/11 18:28 最新117檔副本（81帳號／38活動／200報名），完成舊請求恢復、新版報名與資格變動後安排確認 **1,306,953／1,306,953 一致、0偏差**，含13,123次完整HTTP與1,293,830次109張原表比較。159位有效參加者的成功修改、退出、審核、確認及bot私訊／群通知保持；正常／暫停／離群會員不需重新加入，原回執與重試保留。原成分門檻順序的首輪7偏差保留，補回原preHandler後全部重驗。206項相關、兩套型別、HTTP／瀏覽器契約及固定2,718 blobs／17 dist通過；875,351個新觀測以原包及2,784-byte差異包完整重建，摘要核對，不略過實際重跑。

metadata仍為225／245、20缺失，其他領域、瀏覽器／草稿／OAuth、完整bot投遞交接、checkpoint／版本組合／切換回退及最新全套仍阻擋。未推送、合入main或部署；實作 `both`、紀錄 `none`，startup／release guard保持。詳見[本階段範圍與證據](multi-group-original-registration-20261211.md)。

## 2026-12-12 原活動建立恢復

固定 `57a9f53f07862ca97918c483137fc636942f9b14` 使用00:33:36最新118檔清理副本（81帳號／39活動／206報名），完成 **19,025觀測／0偏差**（1,149完整HTTP／17,876原109表比較），75次隔離副本建立成功。原稱呼、草稿／排程、自動報名、bot／提醒、opaque 201回執、membership暫停／離群、交錯／stale／重啟及本機frozen承接保持。11檔342項、兩套型別、451 HTTP／227瀏覽器綁定通過；worker clock參數未繼承的Date失敗及v1驗證器中止保留，v1的12,508筆0偏差不是完整通過。

metadata233／245、12缺失仍只屬盤點。其他legacy入口、完整活動發布與通知、瀏覽器／授權、bot交接、checkpoint／版本組合／切換回退及最新全套仍阻擋；未推送或部署，實作 `both`、文件 `none`、startup guard與 `releaseEligible:false`保持。來源／runtime2,747檔與副本118檔均實際還原核對後退役展開。詳見[完整階段證據與限制](multi-group-original-activity-create-20261212.md)。

2026-12-12 原活動inspect／retry候選 `3eb58d2a8f7a20049e1fc07db6c951f6bd36526f`：最新15:06:44清理副本81帳號／39活動／207報名，固定正式版完整直接對照 **236,867觀測／0偏差**（1,536完整HTTP、235,331原109表的原欄位／明確rowid／排序），指定情境完整。加強比較發現rowid0遷移重建變rowid1，已明確複製並另核對精確整數digest；前一30,302次表比較未選rowid值的證據範圍已更正，原結果保持。相關17檔／511項、451 HTTP／227 browser契約與兩套型別通過，歷史失敗／v1未完成保持。原入口metadata **235／245、10缺失、0 option偏差**只屬盤點；其餘恢復／browser／授權／完整bot交接／版本組合／切換回退及最新全套仍阻擋發布。來源／snapshot已實際還原核對後立即退役，實作 `both`、文件 `none`，沒有推送、合入main或部署，`releaseEligible:false`。見[活動恢復與rowid保全](multi-group-original-activity-patch-20261212.md)。


## 2026-12-12 原參與者恢復固定正式對照

候選 `c770e89e39661473d0b714fc6f27fc6314028e32`，最新18:16:26清理副本81帳號／39活動／208名冊，固定正式4563395。完整v2 **712,764觀測／0偏差**（4,782完整HTTP、707,955原109表的原欄位／明確rowid／排序／BigInt及27invariant），包含全部39活動、81帳號、208名冊五種出席、受控membership／投遞、frozen／失敗回退及跨群隔離。另6組失權精確回執／新的管理操作拒絕共3,960觀測通過。原完整v1有3項第二群fixture占用正rowid的差異，改用明確負rowid後完整重跑，原失敗保留；沒有改應用來源或正規化原群rowid。

全部新舊觀測獨立串流重計；2,761來源檔與118副本檔實際還原後退役。新版完整觀測逐byte實際重建原gzip後以原失敗基底＋5,835bytes／17行delta保存，不只重跑17行。原guard及失權fixture失敗、未開始案例的時鐘CLI失敗均保留。原認領／付款來源實際為0，受控成功不冒稱正式未完成請求。18:19:29正式web／bot各8,442native項目唯讀核對仍為4563395／schema19，未遍驗前端／外部服務。

最新副本metadata **239／245、6缺失、0 option差異**仍只屬盤點；personal、settlement、finance inspect／retry，完整browser／登入／PIN／QQ、B01–B15與投遞交接、checkpoint／正式startup、實際版本組合、切換／回退含新寫入及最新全套仍阻擋發布。實作候選 `both`，本輪維護／文件 `none`；沒有推送、合入main或部署，`fullOriginalAcceptanceComplete:false`／`releaseEligible:false`。詳見[本階段完整範圍與原失敗](multi-group-original-participants-progress-20261212.md)。

## 2026-12-13 財務恢復前置測試與磁碟引用複核

前置財務草稿 45 項與原失敗保持；後續已固定提交並完成上述最新副本／正式版的指定財務及 settlement 對照，沒有把前置單元 reference 改稱固定正式驗收。原群全部操作、瀏覽器／授權／草稿、bot 交接、schema 20 startup、版本組合與切換／回退仍阻擋發布，`releaseEligible:false` 保持。詳見[財務前置進度](multi-group-original-financial-progress-20261213.md)。另 8 棵測試副本／48 檔實際還原核對後退役，原成功／失敗和必要回退包保持；容量與未證明用途見[引用複核](project-disk-reference-audit-20261213.md)，不把清理當功能驗收。

## 2026-12-14目前正式658與固定995候選

目前正式基準為 `658f448db47a5e22fcca4b48e16dda5d754e37b2`／單群schema20；固定多群候選995使用schema21，沒有正式切換。14:10:29.533最新清理副本41活動／220報名／86帳號，同初始資料對照固定正式API／frontend。新995乾淨前端包、32原瀏覽器入口、時間投票草稿4檢查點、真實PWA更新／離線／同一Chrome profile重啟9檢查點及31完整API headers＋body對均通過獨立原內容重算。瀏覽器範圍仍是一個副本帳號與一種時間投票草稿，不宣稱全部帳號、其他草稿或正式在途授權通過。

16:03:15唯讀核對正式bot實際固定原生模組及exe／cwd／PID／manifest保持；目前658固定outbox／transport對照995的受控29情境／69步、7,659原表對與28,581 scalar無差異，完整69步／API calls及58個最終SQLite獨立核對通過。這不是最新實際副本、完整B01–B15、真QQ或正式Linux交接。全部原bytes、摘要／manifest、成功／失敗及資料還原引用保留，已結束展開副本退役。

995完整回歸於16:38:53結束：405檔／6,546項，6,543 PASS／3 FAIL／0 pending，全部2,806 Git blobs／mode及來源前後不變；原JSON SHA `7cdf4ffe2f39935a783c95588c9aab5918003d8d699ca10ff32d3f03bc13776c`。3項bot回退測試超过原5秒，原失敗保持。僅fixture時間戳建立改成一次Python批次，產品restore／fencing、原期限、全部案例與每個奈秒time斷言保持，整檔46項與兩套型別通過；新固定提交仍需完整回歸，專項不能替代。

全部最新副本原操作、全部帳號／其他草稿、正式在途授權與pending／retry／uncertain交接、完整B01–B15與實際版本組合、升級回退保全新寫入仍阻擋，`releaseEligible:false` 保持。沒有推送、合入main、部署、正式寫入或真QQ投遞。詳見[固定新前端／bot證據、完整回歸與限制](multi-group-original-candidate-progress-20261214.md)。
