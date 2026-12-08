# Bot 排行人數 iOS 相容性修正

發布識別：`20261208-bot-ranking-ios-counts-726b939`。範圍：`bot`，後續文件同步為 `none`。2026-12-08 09:51:55（Asia/Taipei）啟動新版 bot，09:52:23 完成發布；09:53:32 完成程序、健康與唯讀指令核對，09:53:33 核對保留服務及備份，09:54:36 核對公開 HTTPS。

## 已發布變更與驗收限制

使用者回報 Android 人數正常、iOS 詞條名稱正常但人數空白。原本人數為 `[**24 人**](網址)`，現在使用 `[24 人](網址)`，移除連結標籤內的粗體。人數仍可開啟對應詞條詳情，統計、0 人、同名詞條／ID 編碼、兩組各自 1–10、簡繁指令、完整排行鍵盤與純文字退路均保留。其他卡片的粗體、安排變更刪除線、日期星期及活動名稱按鈕不變。

2026-12-08 10:20（Asia/Taipei）記錄使用者回報「現在對了」，確認 iOS 人數顯示恢復正常。維護端沒有自行在 iOS／Android 客戶端實測，也沒有發 QQ 測試消息；點擊及新版 Android 效果未另行回報。沒有 iOS 客戶端內部日誌，此結果不代表已確認解析器內部根因。需重新發送 `/排行` 查看新版回覆，舊卡片保留原內容。診斷及隔離驗證見[相容性紀錄](../bot-ranking-ios-counts.md)。本次只同步驗收紀錄，範圍為 `none`，沒有重新部署。

## 來源與實際版本

應用及建置工具來源 `726b939703ab0947b9a0e170860d9300fad66b52` 已整合並推送 git.dan.tw／GitHub main，核對兩邊 SHA 一致。`python3 deploy/check_release_source.py --commit 726b939703ab0947b9a0e170860d9300fad66b52` 通過，只從指定提交的乾淨 archive 建置。server4 以固定 Node 22.22.3／npm 10.9.8，1.5 GiB／0 swap／1 CPU／128 tasks／600 秒上限建置；正式部署工具維持 `b6e390e5838a7a843e34a0c63e19711cbfc3798f`。

| 服務 | 發布前／後來源與實際程序 | manifest SHA-256 |
| --- | --- | --- |
| 官方 bot | `d25b59afdb2939a6084349f01794e3a3f11d4286` → `726b939703ab0947b9a0e170860d9300fad66b52`；PID 1601859 | `dcfdc40f0e6e4348189212cb21bc8182ebf829bc7b804efdfe7d1841818bd5f0` |
| web API（未更新） | `d25b59afdb2939a6084349f01794e3a3f11d4286`；PID 1362561，程序未重啟 | `c5253c507f92ba73bf546900cc33a2070a898e90e39b8d87d69679136da79557` |
| 前端（未更新） | source／API pin `d25b59afdb2939a6084349f01794e3a3f11d4286` | `dcaa786310c8108f580b59ab2b1c397bb066bae634fedd48fa38253007615222` |

bot 包：`/opt/qgroup-native/releases/bot-726b939703ab0947b9a0e170860d9300fad66b52-dcfdc40f0e6e4348`；archive SHA-256 `1dff3f562145987b16576669e79a8070ec2aa07a69166bd0cdeb1e4e45b2f5aa`。固定 Node SHA-256 `e6ec2c188d83d813f81f2de8aea084d74dce603ac1abedd0a30ad941b10087b2`，actual exe／cwd 與版本包吻合。兩個服務 active／healthy、restart 0，保持各 512 MiB／0 swap／1 CPU／128 tasks，健康 timer 啟用。前端 build ID `65ab86483a84b3917e267298b2cad2bd48cc364aaa8e512cfe37fd957320ae50` 不變。

版本包、逐檔摘要、Node／原生模組與服務帳號可進入性核對通過；包根目錄 0755，私人 staging 父目錄 0700。17 個 Linux `.mjs` 摘要完全符合已測試本機產物。API／前端／共用核心、schema、outbox、設定與網址來源沒有程式差異，因此只發布 bot；新版與線上 d25 API／前端契約相容。

## 驗證

- 全部 bot 16 檔／170 項通過；排行、投遞與共用排行／排版 4 檔／54 項通過，包含 0 人、特殊 ID、同名詞條、長度、安全過濾、鍵盤開關及傳送到 reply API 的單純人數連結。
- runtime 型別／建置與編譯後隔離 smoke 通過，涵蓋公開查詢、HTTP／WebSocket、ACK／Resume、停止交接、未確認／模擬投遞與恢復阻擋，沒有正式 worker 或 QQ 投遞。
- 最新一致副本於 2026-12-08 09:38:59（Asia/Taipei）擷取，36 場活動、190 筆報名、77 位使用者。清除授權／登入憑證及待送，停用通知與外部投遞，保留刪除紀錄。核對 9 次排行、120 個人數連結、910 次公開指令，只有移除人數連結粗體的預期差異，副本逐檔摘要未變。
- 正式包在 bot 的實際 mount namespace，以 `qgroupsvc` 唯讀查詢，確認 20 個普通人數連結、兩組各自 1–10 及 8 個帶星期日期。API／frontend-version、健康、程序 exe／cwd 與公開 HTTPS 核對通過。使用者另已確認 iOS 人數顯示恢復正常。

## 保全與回退

schema 保持 19，無遷移。285 筆原有 outbox 的 ID、payload、去重鍵、收件資訊與時間保留，276 筆終態／不確定狀態未變；核對時 pending 9、sent 257、skipped 19，沒有 sending。設定／歷史及私人環境非版本欄位摘要不變，web 程序／前端指標與 API pin 未變。先停止舊 bot 並確認 PID 1363078 退出，再啟動新版；保留 Docker／Python worker 維持停用，沒有兩個實際投遞者。

前後成套備份包含 SQLite、圖片、刪除權威與檢查點，完整摘要由 preservation manifest 保存，成功 marker 已核對：

| 階段 | 備份 marker | marker SHA-256 |
| --- | --- | --- |
| 前 | `/var/backups/qgroup-unified/kanban-20261208-015153-762378.complete.json` | `3c4b0937f6f76bc0e93893f589376fd60692c4f66de8cb9d61c5eb7d1f2b70bd` |
| 後 | `/var/backups/qgroup-unified/kanban-20261208-015222-590138.complete.json` | `47919c4f00488e0afc98b88d8aec3839b4db2d669aa2a553b86a2e7e5ad6d11f` |

正式 manifest：`/opt/qgroup/release-manifest.json`；本次證據：`/opt/qgroup-releases/bot-ranking-ios-726b939/release-manifest.final.json`，原生識別 `native-bot-726b939703ab-1796694743`。同目錄保存保全、唯讀查詢與服務核對報告。09:56:04 已移除驗證完成的暫存解包目錄，保留 archive、已安裝固定版本包與回退資料。私人本機副本位於忽略版控的 `artifacts/private/bot-ranking-ios-20261208/`，權限 0700／0600。

單邊回退目標為 d25 bot，manifest `ad6c473cc8424bf5a50d91f4af4e897fd86959c7a5348b713c68ab5b31533020`，配合未更新 d25 API／前端。兩版 schema、設定、outbox 與網址契約相容；回退前重新核對實際組合，不覆蓋發布後資料庫、待送工作或最新刪除權威。

```sh
python3 /opt/qgroup-native/tools/deploy/native_deploy.py rollback \
  --preservation-directory /opt/qgroup-releases/bot-ranking-ios-726b939/preservation
```
