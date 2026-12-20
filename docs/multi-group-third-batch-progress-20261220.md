# 第三批原群業務／Bot／瀏覽器進度（2026-12-20）

第三批持續收尾；第一、第二批本機範圍已結案。本輪使用 12 月 20 日最新清理一致性副本，重新核對正式 API／frontend `abf8daa84c54beb37512c681cca8336fa17b61c7` 與 bot `867e40008afbc4817bcfc62d06fa68cc080d096e`。多群產品範圍 `both`，私人驗證與文件 `none`。未推送、合入 main 或部署；P6 整體未結案，P7 未開始，`releaseEligible:false`。

## 最新同一副本已驗證

副本捕獲於 **2026-12-20 16:15:11.101754（Asia/Taipei）**，89 users／49 events／275 attendees，SQLite SHA `8892054f7fac4ca934bbc81286d1f061ab645344cbabbd405c76dde8869b84d2`。保留 typed rows／rowid／schema／sequences，清除正式憑證與待送工作，停用外部投遞；6 個檔案兩次獨立還原後退役展開副本，引用 `bounded-stage-h7yvhg9g`。這是本機驗證副本，不能代替正式切換前再次核對。

| 範圍 | 完成結果 | 固定候選與證據 |
| --- | --- | --- |
| 財務與結算 | 586 HTTP、65,744 原表比較、0 差異；36 財務及 10 結算成功寫入；獨立重算通過 | 產品 `8a71bc69d430fa056b4938a488cbed4c6551a451`，`bounded-stage-k02wiex_`／`r4z38cxd` |
| 原網址瀏覽器 | 66／66 入口，7,462 比較、7,392 完整原表比較、0 差異；真 IndexedDB 跨版本、恢復、關頁、另頁及多分頁草稿 4 檢查點；實際 Blob 下載 bytes／MIME／filename 保持 | API `56f941a505620faab234cb8dad40f6e3df72cb7c`，frontend `03b84161ff670c5c5686e5cb973a6ba30988ffbf`，`bounded-stage-34umn0tm`；結果 SHA `1928dcff2e1509d755404497af97461ee7197f31e6c9fd9d602d118c76018feb` |
| PWA | 2 條真 Chrome persistent profile，原 active worker、正常 UI 檢查／套用更新；完整草稿保持、offline reload 原 503 提示、回線與真關閉重開保持 cookie／draft／worker | API／frontend `03b84161ff670c5c5686e5cb973a6ba30988ffbf`，`bounded-stage-15zn390w`；結果 SHA `4a8f0be43384301a3c31963f2a7b227e39c88f7049974002bf75460fcf929a85` |
| 授權 | 128 受控本機情境，完整 112 原表逐情境及來源 pins 獨立核對；127 完成 prefix 與最後 switch 分開驗收，原 overall FAIL 保留 | 127 使用 `8a71bc69d430fa056b4938a488cbed4c6551a451`，switch 使用 `03b84161ff670c5c5686e5cb973a6ba30988ffbf`；`tvm2looa`／`ytdmjgep`，獨立 `qgo84_y8`，SHA `333bc7f17a9d18c948bcdb1338646d36ab68e847cc49f6edabd7c140ff5d7047` |
| PIN | 11 情境、7,334 比較、0 差異，actual enforce；pending／attached／verified／authorized／completed、到期、PIN／revision／設定變更、取消、replacement | `03b84161ff670c5c5686e5cb973a6ba30988ffbf`，`bounded-stage-_ushvmtd`；SHA `e6a33bca50f9af93d34c91000350ccf90e37077ae6a51fb2f58448a3eda8054f` |

瀏覽器、PWA 與 PIN 的 lossless 字典／原 stream 摘要、完整 typed 值、Git blobs 及提交 tree 均已獨立重算，`bounded-stage-l8jd30wp/independent-latest-ui-pin-v1.json`，SHA `30296891e1970fe0f6fa500020b37fccd1a05f4bb63407b4b09c43f4a4e33870`。PIN 使用實際 allowed 且無 profile 帳號；到期後 observer 同時 stale 時，保留原版 503，沒有刷新輸入取得假成功。全部授權是本機受控 OAuth／PIN，沒有冒稱捕獲正式真在途 token。

66 入口比較只依介面規則移除兩段裝飾署名，保留其他原文、links、controls、values。radio 名稱按實際成員索引比較，下載實際點擊核對完整內容；未忽略業務差異。媒體與完整舊素材池尚在補驗，不把頁面讀取當媒體完成。

## 已修正與本輪回歸

- `a46a769beb22b87806e8d7c1872a9d780efca47d`：管理准入已綁定原群 request 後，HTTP alias 重複 bind 造成 500；改為驗證同一 DB／原群既有私有綁定，其他目標仍拒絕。B 群 organizer fixture 使用獨立 event ID，沒有改 ownership trigger。
- `56f941a505620faab234cb8dad40f6e3df72cb7c`：原群通知列表錯用新群 binding policy，既有非 null policy groups 回 409；原網址讀保留的原 policy，explicit 群入口保持 fence。
- `90adb368d8328bd1aadf51acab1d53f06b1f9553`：重新生成 analytics manifest，補齊 7 個 scoped Beta 路由。
- 原通知人工核對、重送及結果查回另外補私有原群 registrar，保留原 review token、授權／錯誤順序、queue bytes、收據與原 terminal blockers；新群 handler 不變。相關 4 suites／45 tests 通過，`original-delivery-review-green-v4.json`；原 red 及中間 FAIL 全部保留。最新副本的完整 B06 操作比較仍須完成。原群人工 registrar 收斂後，8 檔／73 項專項全部通過，`third-batch-final-targeted-v3.json`；兩套 TypeScript 型別通過。中間重構缺漏函數的 3 項 FAIL 保留，未改測試期限或斷言。

原全套 `03b84161ff670c5c5686e5cb973a6ba30988ffbf` 為 **6,801／6,804 通過、3 FAIL、0 pending**，`bounded-stage-txpv49wh`；SHA `380e6c6a6e40861261e9382f0d6cec60d32a68a711b739d4493636e3175fa929`。analytics／organizer fixture 已修正，forward legacy reset 的 Python 原 30 秒 ETIMEDOUT 尚無已證明原因；保持原 cases／期限。`90adb368d8328bd1aadf51acab1d53f06b1f9553` 5 檔／42 項專項已通過，不能把它改記成一次全套成功；最新固定來源完整回歸正在收斂。提交 `2c03e8666457c8c64038d86384830f83fb7cb355` 的建置揭露原 alias conditional binding 及新增 delivery registrar 的契約稽核來源尚未接入；首輪完整回歸因此明確中止並保留，不算通過。稽核器僅接受同一 DB／request／immutable group 的精確條件、9 個原 wire contract 的兩個固定 registrar；其他重複、不同契約或 caller group 仍拒絕，4 個新 mutation 測試及來源 pin／權限邊界重新審查完成，3 檔／58 項通過。

## 第三批剩餘與正式門檻

1. 最新副本 B06 全操作、新固定 frontend build／browser／media 及完整舊素材池相容性；最新候選完整回歸。
2. B01–B15 尚未涵蓋的 runtime／gateway／縮寫／回呼與完整版本組合，以及最新副本 bot 公開／提醒／私人／政策全部對照；較早 PASS 保留其原日期與版本。
3. 正式 retained authority、在途憑證狀態與切換前版本／資料最終接受。第一、第二批本機 PASS 不冒稱正式授權或最終切換完成。

Beta 預覽及主目錄其他工作保持。容量完整計量並主動清理可重建及已核對的重複展開資料，依使用者澄清不以歷史累積硬性上限阻擋正常驗證；原 FAIL、來源／manifest、必要回退與唯一資料保持。

## 12 月 17 日副本的歷史證據

以下原結果保留其實際執行版本及時間，不套用成最新副本全部驗收。

## 本輪已完成

| 項目 | 結果與範圍 | 私人證據 |
| --- | --- | --- |
| 原 bot 公開回覆／dispatch | 7 情境、4,272 比較、0 差異；61 別名 × 4 輸入形式、26 指令與 unknown × 149 arguments；8 次實際 dispatch worker 啟動、864 reply tasks、872 次本機 reply calls；4 種 plain／Markdown／keyboard 組合、迎新及 wrong-group 拒絕 | `bounded-stage-fvupl6xg`；結果 SHA `2f882500e8e93684cdad754295486e0b24c47f9e9dbb3577bb077ae0163a2177`；507 來源 pins 與 worker logs 已獨立重算 |
| 原通知 producer／outbox worker | 47 個未刪除活動 × 14 種通知、658 次嘗試；644 入隊、644 本機投遞、644 sent。publication 附帶的 6 筆 deadline／8 筆 estimated-over 未到期提醒保持，最終 outbox 共 658 筆。3,967 比較、0 差異；完整原欄位及 rowid、claim、POST、投遞後狀態均比較 | `bounded-stage-7nyzz5f6`；結果 SHA `d7a471f52d67639d28c510ff7afe764d1801c5ac2fc9efddb7e64b4c1f72be55`；351 來源 pins、完整 durable stream、644 次 POST、兩份最終 SQLite integrity／FK 及 658 筆原 typed outbox 已獨立重算通過 |
| 原群版本 0 回歸 | 兩個新增測試先失敗、修正後通過；原群已入隊重播不新增，首次通知與原完整欄位一致。相關 7 檔／73 項全部通過，rebuild／runtime 兩套型別通過 | red `bounded-stage-whsqqdbt`，green `bounded-stage-kasodlxd`；型別 `bounded-stage-10vq3tyg`／`bounded-stage-4h7n1peu`；9 個來源 pins 與實際 assertion statuses 已獨立核對 |
| 候選全部 bot 單元回歸 | 29 檔／309 項全部通過，無 failed／skipped；原測試案例及期限保持 | `bounded-stage-w0tpacc8`；結果 SHA `319cf79f50ab34bff89e41ecba88174e04468982a9b6fab461a4a713c5af3a36`；報告狀態已獨立重算 |

公開回覆／dispatch 與 29 檔 bot 回歸執行於產品 `182119587daafec7dab85fd34498d62f0aa076be`、checkout `3967383199ab283e6a132ab7fbcf8788da3da641`，沒有重新執行已通過的功能組。新候選只改原群 API notification fact key 與新增測試；原通知矩陣及相關回歸使用新來源。8 個 Bot 執行模組（runtime／maintenance／start／dispatch／public／chunks）及 235 個來源／依賴輸入已核對；唯一改动的 producer 輸入被 tree-shaking 排除，8 個完整模組 bytes 與已通過版本相同，見 `bounded-stage-64qvi5hk`。較早結果的執行版本保持，不能改記成新候選完整回歸。

## 同一副本與固定對照

同一清理副本擷取於 **2026-12-17 23:33:55–56（Asia/Taipei）**，89 accounts／48 events／254 registrations，SQLite SHA `d6f5b953961410afa8be26807aafbf66c3dc269121f7b03e9af570a4f95f216b`。本輪未刷新，不冒稱正式切換時的最新副本。引用 `bounded-stage-jz3shjsz/batch-source-v1.json` 的 snapshot pin，未複製第二份常駐來源、依賴或副本。

固定正式 API `8931990f72714353c3c3a30d6a4fa91dc0f57db7`；固定正式 TypeScript native bot `867e40008afbc4817bcfc62d06fa68cc080d096e`，直接執行已核對的 compiled public／dispatch／outbox。不是 Python bot 的對照，也沒有重新核對現在正式運行版本。比較時間同為 `2026-12-17T15:33:56Z`。

通知 enabled／local target／quiet／min interval、迎新及 deterministic lease entropy 是明確隔離輸入；真實 activity 日期、lifecycle、內容及資料分布保持。候選執行真正 handover confirmation 與原來源追蹤；不拿 fixture 當正式 retained authority 或平台批准。全部外部請求為 0，沒有真 QQ 投遞、正式憑證或真待送操作。

## 修正與原失敗保留

`bounded-stage-fujy4wdf` 完整 FAIL：3,967 比較中 1,380 次存在差異，已獨立逐欄核對，唯一不同欄位是 `dedupe_key`。43 個沒有結算歷史的活動，原版 fact key 為字串 `0`，候選錯用 `revision:<event.revision>`；後續完整隊列比較重複包含同一批列，不是 1,380 個獨立缺陷。入隊 boolean、payload、POST 與投遞結果均一致；去重鍵偏差仍須修正。

修正僅讓 `createGroupActivityBot` 的 original protocol 保留版本 0 的原去重鍵；新群原有通知語意保持。沒有忽略差異、正規化原欄位、放寬斷言或改動原操作。原 FAIL、完整 observations dictionary／durable stream、兩份最終 SQLite 與 source pins 全部保留。

公開回覆 v1 因驗證器加入不存在的 `welcome_enabled` 被 strict Zod 拒絕；只移除該無效欄位後 v2 通過，原失敗 `bounded-stage-nek0conx` 保留。通知 v1 未確認 handover、v2 在記憶體重複保存 growing queue、v3 真實去重鍵偏差，分別保留於 `bounded-stage-5tk1vxbr`／`bounded-stage-t9xk1oy_`／`bounded-stage-fujy4wdf`。v2 沒有完整功能結果、最終 DB 或完整 in-memory prefix，已明記保全缺口，不改記 PASS；v3 改用 lossless 字典與逐步 gzip stream，沒有調高 heap 或改產品。

通知 v4 的最後快照引用了後來被清空的 calls 陣列，獨立逐行重算找出 644 筆 POST 快照與完整 durable stream 不一致；其餘紀錄一致，原成功與獨立失敗保持。v5 在 record 時獨立複製輸入後重跑；全部 cases／時間／entropy／斷言保持，v4／v5 的完整 durable stream 與原版最終 SQLite gzip bytes 逐 byte 相同。候選 DB 每次遷移建立本機 operation secret，整包 bytes 不同，typed 差異僅 `group_operation_security.secret`；沒有冒稱兩次候選整庫同 SHA，也沒有在原通知比較中忽略原欄位。較早獨立重算 v2 終止碼 137、無最終獨立結果，原因未確立；v3 的實際 assertion FAIL 原樣保留。v5 獨立重算於 `bounded-stage-9y53oyp0` 通過，完整 POST 與最後快照互相一致。

## 第三批尚未完成

- 其餘原群業務與管理操作在最終候選的完整對照，包含成功寫入、重試／未知結果、原排序與權限；相關 73 項回歸不能代替真實副本逐項對照。
- 完整 browser／media／原網址與頁面步驟、未提交草稿、多分頁、PWA 更新／離線／重啟，以及在途登入／PIN／QQ／OAuth。
- B01–B15 中其餘既有線上能力與完整服務組合；提醒完整重排／到期投遞（本組已有 publication 附帶 14 筆 pending 提醒原欄位對照）、私人／媒體通知、模板／政策／縮寫及 runtime 等剩餘範圍。公開回覆與 14 種即時通知的 PASS 不能當全部 Bot 驗收。
- 正式 retained authority、現在實際運行版本及最新一致性副本的最終接受，較早 protected provenance 更正與 tmpfs 保全缺口，最新完整回歸／來源收斂及正式切換門檻。

沒有新增、移動或停用服務，Beta 預覽與其程序保持。成功暫存／容器按原 owner 身分清除，失敗證據保留；容量按使用者澄清完整觀測並持續清理，不以歷史累積數字阻擋正常驗證。本輪容量與清理增量記於私人 `third-batch-progress-closure-20261220-v1.json`。
