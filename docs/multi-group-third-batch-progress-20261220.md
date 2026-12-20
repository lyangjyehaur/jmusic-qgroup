# 第三批原群業務／Bot／瀏覽器進度（2026-12-20）

第三批進行中；第二批本機範圍已結案。本輪修正原群結算版本 0 的通知去重鍵，固定候選為 `98e0f5bc14c0e90232d0a72a56239766c0480e1d`。API producer 與 bot outbox 的共同通知契約影響範圍 `both`；私人驗證與文件範圍 `none`，未推送、合入 main 或部署，`releaseEligible:false`。P6 整體未結案，P7 未開始。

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
