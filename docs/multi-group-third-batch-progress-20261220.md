# 第三批原群業務／Bot／瀏覽器驗證結案（2026-12-21）

後續 2026-12-21 正式版本／資料已刷新，現行 authority／checkpoint 與來源 provenance 已核對，固定候選 P6 本機最終接受亦完成；本文件的第三批原結果與版本不改記為新一輪全部驗收。正式仍剩 quiescent 保全／交接與 P7 發布兩項，以[切換前最新進度](multi-group-cutover-progress-20261221.md)為準。

**第一、第二、第三批的本機範圍已完成。** 第三批的最新副本業務、B06 重送、Bot 組合、瀏覽器／PWA、媒體及回歸結果已獨立核對。多群產品範圍 `both`，本輪收款碼／結算媒體修正 `web`，文件與私人驗證 `none`。未推送、合入 main 或部署；P6 整體未結案，P7 未開始，`releaseEligible:false`。正式切換剩餘門檻見下文，不再把已完成的本機組列為待驗。

## 固定版本與同一副本

最後產品提交 `2e05cf47ec32e5e81a3195aabd2a88945b40399c`；frontend 固定 `2c650613dabc7fc208a3a2706e72283380ebd4be`。對照正式 API／frontend `abf8daa84c54beb37512c681cca8336fa17b61c7`、實際正式 native bot `867e40008afbc4817bcfc62d06fa68cc080d096e`，不是 Python bot 或移動中的 main。

保存的最新清理一致性副本捕獲於 **2026-12-20 16:15:11.101754（Asia/Taipei）**，89 users／49 events（48 未刪除）／275 attendees，SQLite SHA `8892054f7fac4ca934bbc81286d1f061ab645344cbabbd405c76dde8869b84d2`。6 個檔案兩次獨立還原後退役展開副本，引用 `bounded-stage-h7yvhg9g`；正式憑證與待送已清除，通知／外部投遞停用。本機 OAuth、PIN、policy、故障與交接輸入均明確受控，不能冒稱正式真在途工作；正式切換前仍須刷新並核對。

## 已完成的本機對照

| 範圍 | 實際完成結果 | 私人證據（均為 `bounded-stage-*`） |
| --- | --- | --- |
| 財務與結算 | 586 HTTP／65,744 完整原表比較，36 財務＋10 結算成功寫入，重播／衝突／重啟保持，0 差異 | `26bytrc6`，獨立 `dnsps89o`；API `2c03e8666457c8c64038d86384830f83fb7cb355`，runtime 與完整回歸基線相同 |
| B06 手動重送／查回 | 11 情境、61 完整 HTTP（status／headers／raw bytes）＋6,832 原表＝6,893 比較，0 差異；包含 failed／dry-run／sent／sending／pending／skipped／uncertain、invalid payload／wrong target／archived／disabled policy | `8cd0s5zx`，獨立 `ga3pn8cf`；同上 API runtime |
| B01–B03、B11 公開指令／dispatch | 4,353 比較、0 差異；61 aliases ×4 形式、26 commands＋unknown ×152 arguments、8 actual worker starts、864 tasks／872 local replies、4 plain／Markdown／keyboard modes、callbacks／dedupe／welcome／wrong group | `ay4lx269`，獨立 `kxnvtpdq`；候選 `2c650613dabc7fc208a3a2706e72283380ebd4be` |
| B04–B05、B10 通知 producer／實際正式 outbox | 最新 48 未刪除活動的 14 種通知，658 queued／attempts／sent，4,052 比較、0 差異；完整 durable stream、POST、最終 typed outbox／integrity／FK 獨立核對 | `pyj34vbw`，獨立 `elzsq7ws`；API `2c03e866…` runtime 與基線相同 |
| B07–B09、B13、B15 私人／政策／模板 | 132 完整本機情境獨立接受；原 130 completed prefix 和最後 2 valid／invalid 模板情境分別保留，不把原 overall FAIL 改成 PASS；settings、private restrictions、policy、delivery state 與完整原表比較保持 | 原 `0s8_ul9t`、補驗 `nyuya1jv`，獨立 `04wfqoum` |
| B09 真實活動提醒 | 48 actual event scenarios、60,992 比較、0 差異；64 eligible reminders、54 due deliveries、256 actual worker polls；before due／actual due／repeat／同時重啟／after restart | `okbsxy1l`，獨立 `29zj_ioy`；候選 `2c650613…` |
| B12 縮寫、B14 gateway／token | 57 個完成 prefix＋6 個補驗觀測獨立接受；完整縮寫交付 bytes／cursor／MIME、Resume、原 120 秒 ACK timeout、fatal 4004、token refresh／fallback／401 retry；外部 0 | 原 `ix2sw7ol`、補驗 `8tqz4l4w`，獨立 `nhfnd59h`；原整輪 FAIL 保持 |
| 原網址／草稿 | 66／66 routes＋4 carried draft checkpoints，7,462 比較／7,392 完整原表、0 差異；IndexedDB 恢復、關頁／另頁／多分頁、實際 Blob 下載 bytes／MIME／filename | `lrjhyax9`，獨立 `fberves0`；API `2c03e866…`／frontend `2c650613…` |
| PWA | 2 actual Chrome persistent profiles，正常 UI 更新、offline 503 原提示、回線、真正關閉重開；cookie／完整 draft／active worker 保持 | `kiqx1gsc`，獨立 `fberves0`；同上版本組合 |
| 授權與 PIN | 128 controlled authorization／OAuth 情境及 11 PIN 情境（7,334 比較）完成；完整原表與 stream／來源獨立核對，原 overall FAIL 保持 | 授權 `tvm2looa`／`ytdmjgep`，獨立 `qgo84_y8`；PIN `_ushvmtd`，獨立 `l8jd30wp`；保留各自 `8a71bc69…`／`03b84161…` 執行來源 |
| 舊素材池 | 7,547 logical assets，37,735 完整 HTTP 比較；identity／br／gzip、HEAD／304、MIME／完整 headers／raw bytes 保持，0 差異 | `yexhtgco` completed asset prefix；最後匿名 poster 的 403 另記，原 overall FAIL 保持 |
| 海報／個人收款碼 | 116 posters GET＋304＝232 HTTP，兩個版本 Chrome 各 116 張成功 decode；全部 5 library images（2 成功、3 保持原拒絕），完整 bytes／headers 一致 | poster prefix `o0ztu2bj`、library／Chrome `hfps2lzi`；原 poster 整輪 SQL fixture FAIL 保持 |
| 結算媒體／舊圖片網址 | 最終來源完整 970 比較、736 successful image responses、0 差異；3 原結算版本、4 frozen codes，全部目前 admitted accounts＋owner／anonymous，原 `/api/events/` 及 native URLs、缺圖 404、直接 storage 拒絕 | `bshh6g96`；最終 API `2e05cf47…` |

媒體全部 completed prefixes／後續完整結果及 1,642 Git pins 獨立核對：`14p0h6k1/independent-latest-media-v4.json`，SHA `7f7999587b358b88d6e398dbe1e6885952eb1c050b89e8fce2721a62aad03c5d`。捕獲的 18,041 媒體檔案／archive 是資料保全，不冒稱 HTTP 驗收；此副本原 receipts／walls 為 0，BLOB／receipt 與跨群邊界另外由回歸核對，不臆造為真實副本內容。

Browser 只依介面規則去掉兩段裝飾署名；radio 名稱按實際成員索引比較，下載實際點擊，沒有忽略業務差異。Bot business 原 summary 的 254 registrations 是沿用顯示常數；獨立更正為 actual 275／49 events／48 active，原 result bytes 不改。提醒／私人情境核對完整 typed stream 與 state hashes，沒有宣稱每份 scenario DB 都另行實際還原。

## 修正與回歸

- 保留既有原 alias 重綁 500、通知列表 policy 409、原群版本 0 通知去重鍵與人工 delivery registrar 修正；9 個固定 wire registrar variants／conditional private binding 的稽核及 mutation tests 保持。
- `924b322504fbde4a111119660dec16d0ff5462cb`：個人收款碼圖片恢復原 `no-store`，保留授權、Vary、MIME 與 bytes。
- `a6a946c85eb589776a0aec13e855fc70112b46e3`：同步交易只讀取 PNG，交易外送出 Fastify reply，修復 500；恢復原群 MIME／cache／Vary，explicit group headers 與隔離保持；只補回原有 4 個 `/api/events/` media aliases，保留 legacy cookie／native scope 順序。
- `2e05cf47ec32e5e81a3195aabd2a88945b40399c`：原網址的 missing-image `PAYMENT_CODE` 錯誤恢復原 bytes，explicit 群錯誤仍保留顯示 metadata；新增 frozen／BLOB／receipt、GET／HEAD／scope、missing-image／跨群拒絕回歸。

固定基線 `2c650613dabc7fc208a3a2706e72283380ebd4be` 的 **423 files／6,814 tests 全 PASS，0 FAIL／pending**，包含 bot 29 files／309 tests；`gdl_k03c`、獨立 `y02yothc`，原 result SHA `383687684ece33c15e05bc63f13c6fe8ea62747ef150237967981ea6d67b6c41`。632 是 describe suites 數，不是 files。

最終 `2e05cf47…` 的 **7 files／95 tests 全 PASS**，rebuild／runtime 兩套型別、HTTP（454 operations）／browser 契約檢查通過，`uxn1cbl8`；7 個變更檔／3 個 runtime files 的固定來源與基線差異已獨立核對，`ikkufbxb/independent-final-product-v2.json`。這是完整固定基線＋最新受影響回歸／媒體对照，**不是最終 SHA 又跑一次全套**。permissionBindingsComplete／openapiComplete 的既有 false 不改稱完成。

原 full v2 的 3 FAIL、v3 中止／source guard FAIL，及媒體 v1–v4／v6–v7 的原失敗全部保持。媒體 v6 真實 500／headers 偏差及 v7 真實 404 bytes 偏差已修正後完整重跑；私人驗證器的路徑、初始化、poster 摘要用途及 macOS metadata 問題保留原紀錄，沒有以修改原斷言／期限取得產品通過。

## 第三批結案時的正式門檻（後續已更新）

1. 當時待擷取的正式 retained authority／checkpoint 與現行來源 provenance，已於 2026-12-21 後續唯讀核對通過，詳見[最新進度](multi-group-cutover-progress-20261221.md)；本機 fixture 與歷史保全缺口仍不能冒稱正式權威。
2. 真在途登入／PIN／QQ 授權、pending／retry／uncertain 工作及 sole sender 的切換交接；保持有效授權，不重播已送、不讓兩個投遞者同時工作。
3. 切換前再次核對實際運行版本與最新一致性副本，在核准固定候選完成全原群最終接受、P6／P7、版本組合與回退；完成來源整合及雙遠端 main 後才安排發布。

以上是發布門檻，不是第三批本機缺組。Beta 預覽、其程序與依賴保持；完成的私人 runtime／frontend／profile／media 展開資料按原 bytes／SHA／mode／metadata 實際還原後退役，原成功／失敗及來源／manifest 保持。容量按使用者澄清完整觀測、持續清理，不以歷史累積數字阻擋正常驗證；最新實際淨差額及用途待查項目記於私人第三批 closure。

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

## 12 月 17 日當時尚未完成（歷史）

- 其餘原群業務與管理操作在最終候選的完整對照，包含成功寫入、重試／未知結果、原排序與權限；相關 73 項回歸不能代替真實副本逐項對照。
- 完整 browser／media／原網址與頁面步驟、未提交草稿、多分頁、PWA 更新／離線／重啟，以及在途登入／PIN／QQ／OAuth。
- B01–B15 中其餘既有線上能力與完整服務組合；提醒完整重排／到期投遞（本組已有 publication 附帶 14 筆 pending 提醒原欄位對照）、私人／媒體通知、模板／政策／縮寫及 runtime 等剩餘範圍。公開回覆與 14 種即時通知的 PASS 不能當全部 Bot 驗收。
- 正式 retained authority、現在實際運行版本及最新一致性副本的最終接受，較早 protected provenance 更正與 tmpfs 保全缺口，最新完整回歸／來源收斂及正式切換門檻。

沒有新增、移動或停用服務，Beta 預覽與其程序保持。成功暫存／容器按原 owner 身分清除，失敗證據保留；容量按使用者澄清完整觀測並持續清理，不以歷史累積數字阻擋正常驗證。本輪容量與清理增量記於私人 `third-batch-progress-closure-20261220-v1.json`。
