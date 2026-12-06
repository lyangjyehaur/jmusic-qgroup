# Bot 排行人數連結

發布識別：`20261207-bot-ranking-entry-links-ea5b228`。最後唯讀核對：2026-12-07 00:45:20（Asia/Taipei）。發布範圍：`bot`；後續文件同步為 `none`。

## 已發布行為

排行每個粗體人數都連結到對應 `/music/entries/:id?explorer=popular` 詞條詳情，可以查看網站的「誰選了」。保留領域／細分各自 1–10 的編號、完整排行入口及純文字退路。相同名稱按詞條 ID 分別連結，0 人也可開啟詳情；URL 編碼保護括號、斜線及查詢字元。

bot 仍只讀取詞條與計數，不載入或公開选择者身份。網站名單維持登入、當前帳號範圍及已保存成分要求；未登入及未保存成分顯示既有提示。沒有修改網站入口、API、資料契約、設定語意或 schema。

## 驗證

- 最新正式資料副本擷取於 2026-12-07 00:25:39：33 場活動、179 筆報名、74 位使用者、92 份有效成分、164 個詞條。清除憑證／待送並停用通知，保留刪除紀錄與摘要；測試操作只作用於另外的本機副本。
- 18 個 TypeScript 測試檔／179 項通過，包含詞條 ID 編碼、同名詞條、0 人、完整 ID 的消息長度、網站選擇者權限與既有 bot 功能；runtime 型別與建置、bot smoke 通過。29 組簡繁指令等價，排行符合網站統計，擷取副本摘要不變。
- Markdown 解析驗證全站 20 個、分類各 10 個粗體人數連結；兩組仍各自從 1 開始。比對線上前端 manifest，641 個本機資源摘要與正式資源一致；API／前端依賴源码與現行 c044 版本相同。
- 使用這些前端資源及最新資料副本完成 4 個瀏覽器情境：未登入、已登入但無成分、有效成分的領域及細分連結。確實由人數連結開啟正確詞條，前兩者不請求選擇者名單，後兩者的完整名單人數與排行一致；返回入口保留完整排行。
- Linux archive 限額建置及逐檔摘要、固定 Node／原生模組驗證通過。實際產物的 9 個 bot `.mjs` 摘要符合已測試建置，3 組副本查詢輸出相同。
- 上線後以正式帳號及已發布產物在私人 mount namespace 做唯讀查詢，確認 20 個詞條人數連結及兩組 1–10。程序 exe／cwd、健康、連線／poll／ACK、API／前端來源核對通過。沒有向 QQ 發送測試消息；QQ 客戶端點擊效果仍待正常使用確認。

## 實際版本與保全

應用完整 SHA `ea5b228a2521d70691d7886f24ec3de69188ffe0` 已合入並同步兩個遠端 main，來源檢查通過，只從此提交的乾淨 archive 建置。建置工具來源為此 SHA；正式部署工具仍為 `b6e390e5838a7a843e34a0c63e19711cbfc3798f`。

| 服務 | 來源／實際運行 | manifest SHA-256 |
| --- | --- | --- |
| 官方 bot | `267f4e7c3ba6b6e77e2982d28d87b72675e97bcd` → `ea5b228a2521d70691d7886f24ec3de69188ffe0`；PID 881886；active／healthy；restart 0 | `bb6edb083b508f3fda2b62697d5d7f015a81958a9b475ca788918446554dcb6c` |
| web API（未更新） | `c044f114e1331c0e155be48a784792cd8491f2ed`；PID 860516；active／healthy；restart 0 | `cec43efc1c15c1ec397681d9ec7a900722dc139ee304d0995ee10cbac3ec95f1` |
| 前端（未更新） | source／API pin `c044f114e1331c0e155be48a784792cd8491f2ed` | `dc079c3a3630d0b607195d49b7a9509ebc9421c9a8dcb95365b34acaa45658f5` |

bot 包：`/opt/qgroup-native/releases/bot-ea5b228a2521d70691d7886f24ec3de69188ffe0-bb6edb083b508f3f`。archive 摘要：`543214644a097af08918d5a09a49e85206c8f481add6113438a01da07f21b96c`。固定 Node 22.22.3／npm 10.9.8，Node 摘要 `e6ec2c188d83d813f81f2de8aea084d74dce603ac1abedd0a30ad941b10087b2`；前端 build ID `040ab0a1838d38ec4ce3508f6003e9b4cdd282f647389b23a74f53a052a36620` 保持不變。

schema 保持 19，沒有遷移。設定／歷史及私人環境非版本欄位不變；265 筆原有 outbox、256 筆終態／不確定投遞保全通過。最後 pending 9、sent 238、skipped 18。web PID、前端指標與 API pin 未變，先停止旧 bot 再啟動新版本，沒有並行投遞者。

前後成套備份：`/var/backups/qgroup-unified/kanban-20261206-164446-589239.complete.json`、`/var/backups/qgroup-unified/kanban-20261206-164515-587782.complete.json`；marker 摘要分別為 `a351fbf42fb42f90b718ea0a7abae2fbb67f3279cdb9ce2545170bc8708c9322`、`030ce492c349c6c8b411b4fa1ad06a572494d775fb9d304811fa6d30cf10270e`。完整 SQLite、圖片、刪除權威及檢查點摘要保存在 `/opt/qgroup-releases/bot-entry-links-ea5b228/release-manifest.final.json`。

回退保全：`/opt/qgroup-releases/bot-entry-links-ea5b228/preservation`，bot 目標 `267f4e7c3ba6b6e77e2982d28d87b72675e97bcd`、manifest `0679e5d8cd987209b22be105d31206c8d6a45379a1568af2fc4c8e053f1fc4c3`，配合未更新的 c044 web／frontend；兩版資料及設定契約相同，回退不覆蓋資料庫、歷史或刪除權威。私人副本與證據留在忽略版控目錄。
