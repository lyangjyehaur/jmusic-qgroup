# Bot 排行列表獨立編號

發布識別：`20261207-bot-ranking-numbering-267f4e7`。bot 於 2026-12-07 00:15:51（Asia/Taipei）啟動，最後唯讀核對 00:17:30。發布範圍：`bot`；後續文件同步為 `none`。

## 修正與驗證

使用者回報 `/排行` 的細分從 11 開始。原始訊息雖各自寫入 1–10，分類間只有 `U+200B` 留白；Markdown 解析器將細分標題併進領域第 10 項，合成一個 20 項列表。現於分類段落前後及完整排行連結前加入真正空行，結束前一列表。保留有序列表、分類粗體、人數粗體及 QQ 可見留白。

- 正式副本擷取於 2026-12-07 00:08:09：33 場活動、179 筆報名、74 位使用者、92 份有效成分、164 個詞條。副本清除憑證／待送並停用通知，保留刪除紀錄與逐檔摘要。
- Markdown 解析器以舊正式 bot 產物及最新副本重現單一 20 項列表；修正後為兩個各從 1 開始的 10 項列表。單獨領域／細分也各從 1 開始；列表外保留分類標題與完整排行連結，排行內容、純文字及鍵盤不變。這項解析驗證不代表 QQ 實機驗收。
- 17 個 TypeScript 測試檔／172 項測試、runtime 型別檢查與建置通過；編譯 bot smoke 通過 ACK／Resume、owner、outbox、唯讀查詢、恢復阻擋與 SIGTERM，沒有正式投遞。
- 最新副本的排行符合網站計數，29 組簡繁指令等價，副本摘要不變。與現行 API 的資料、排序、設定、schema、outbox 及網頁入口契約沒有差異。
- server4 以固定 Node 22.22.3／npm 10.9.8、限額 Linux archive 建置；實際產物的 9 個 bot `.mjs` 檔摘要與已測試建置相同，3 組副本查詢結果相同。全部產物摘要、Node／原生模組及正式服務帳號執行檢查通過。
- 上線後在正式 bot mount namespace，以服務帳號和新產物執行唯讀查詢，確認兩個列表區塊各為 1–10；沒有產生 QQ 測試消息。QQ 客戶端是否各自從 1 顯示，仍待正常 `/排行` 使用確認。

## 實際版本

應用來源 `267f4e7c3ba6b6e77e2982d28d87b72675e97bcd` 已整合並同步兩個遠端 main，完整 SHA 來源檢查通過，只封存此提交建置。發布工具仍為 `b6e390e5838a7a843e34a0c63e19711cbfc3798f`；建置工具來源為本輪應用 SHA，兩者分別記錄。

| 服務 | 發布後來源與運行狀態 | manifest SHA-256 |
| --- | --- | --- |
| 官方 bot | `267f4e7c3ba6b6e77e2982d28d87b72675e97bcd`；PID 870926；active／healthy；restart 0 | `0679e5d8cd987209b22be105d31206c8d6a45379a1568af2fc4c8e053f1fc4c3` |
| web API（未更新） | `c044f114e1331c0e155be48a784792cd8491f2ed`；PID 860516；active／healthy；restart 0 | `cec43efc1c15c1ec397681d9ec7a900722dc139ee304d0995ee10cbac3ec95f1` |
| 前端（未更新） | source／API pin `c044f114e1331c0e155be48a784792cd8491f2ed` | `dc079c3a3630d0b607195d49b7a9509ebc9421c9a8dcb95365b34acaa45658f5` |

bot 原生包：`/opt/qgroup-native/releases/bot-267f4e7c3ba6b6e77e2982d28d87b72675e97bcd-0679e5d8cd987209`；archive SHA-256：`970d910376db40672503187ff476f96583d31b6713b77a8ac3696b78adfac897`。Node SHA-256：`e6ec2c188d83d813f81f2de8aea084d74dce603ac1abedd0a30ad941b10087b2`。前端 build ID 保持 `040ab0a1838d38ec4ce3508f6003e9b4cdd282f647389b23a74f53a052a36620`。

## 保全與回退

schema 保持 19，沒有遷移。設定與歷史摘要、私人環境的非版本定位欄位不變；265 筆原有 outbox、256 筆終態／不確定投遞保留。最後為 pending 9、sent 238、skipped 18。web PID、前端指標與 API pin 未變，bot 先停止原程序才啟動新程序，沒有並行投遞者。

前後成套備份：`kanban-20261206-161550-583216.complete.json`、`kanban-20261206-161618-982030.complete.json`，位於 `/var/backups/qgroup-unified/`；marker 摘要分別為 `ec84d0df3265cd0834cf2fa644824235174cf6309248d1687ba7ba0c97e43407`、`89cd6d20e7a562b7698c2744d288fc01003fb4d42caf9f644a3409ad6e5d4dd0`。完整資料、圖片、刪除權威及檢查點摘要保存在 `/opt/qgroup-releases/bot-numbering-267f4e7/release-manifest.final.json`。

bot 回退保全：`/opt/qgroup-releases/bot-numbering-267f4e7/preservation`，目標為前輪 bot `c044f114e1331c0e155be48a784792cd8491f2ed`、manifest `0db64becc0f4efc16f6500d4793a64377dcab8b0b93ccab5bb6bba3e213dfcef`，配合未更新的 c044 web／frontend。僅格式變更，兩組版本的資料與設定契約相同；回退仍須核對當時版本組合，不覆蓋資料庫、設定歷史或刪除權威。私人副本與證據留在忽略版控目錄。
