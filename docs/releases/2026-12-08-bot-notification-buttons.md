# Bot 通知按鈕與回呼核查發布

發布識別：`20261208-bot-notification-buttons-057477b`。範圍：`bot`，後續文件同步為 `none`。2026-12-08 10:58:47（Asia/Taipei）啟動新版，10:59:17 完成發布；11:01:14 核對消息保全、備份及舊程序退出，11:02:28 核對實際程序、健康與唯讀卡片，11:02:59 核對公開 HTTPS。

## 已發布變更

- 網站產生端未附 keyboard 的 16 種活動通知，在 bot 發送時以保存的 frozen URL 補上入口按鈕。發起、報名增減、暫停／恢復、成團、安排變更、開始／結束／取消、交接、結算與帳務均涵蓋。
- maintenance worker 接收按鈕開關，定時提醒與選時投票重新組合時沿用 bot 設定。已存在的按鈕保留 ID、順序與操作；缺少入口時補充，滿額或不適合補充時保留正文連結。
- 預設 Markdown 卡片移除與 URL 按鈕重複的獨立入口行。後台自訂模板、內文、活動名稱與排行人數連結保留。關閉開關、純文字及圖片消息保留既有流程。
- 缺少或只有空白的按鈕指令仍先 ACK，但不再額外回覆活動卡。普通只 @ 機器人的消息仍開啟活動清單；正常指令與簡繁別名不變。

完整消息映射、凍結意圖與鍵盤限制見[核查紀錄](../bot-notification-buttons.md)。此次核查未發現其他阻擋本輪發布的問題；不把健康檢查或離線卡片核對當成 QQ 手機顯示驗收。未發人工 QQ 測試消息，Android／iOS 按鈕顯示與點擊仍待自然通知核對；已發送的舊卡片不更新或重播。

## 來源與實際版本

應用及建置工具來源 `057477b3a1281596654c150fd641a09870320c51`，包含先前已整合的通知按鈕修正 `97fc52a51a2ab90e3caae222277d39c78e444eac`。兩邊 main SHA 核對一致，完整 SHA 的 `deploy/check_release_source.py` 通過；server4 只從該提交的乾淨 archive 建置，使用固定 Node 22.22.3／npm 10.9.8，1.5 GiB／0 swap／1 CPU／128 tasks／600 秒上限。正式部署工具維持 `b6e390e5838a7a843e34a0c63e19711cbfc3798f`。

| 服務 | 發布後來源與程序 | manifest SHA-256 |
| --- | --- | --- |
| 官方 bot | `057477b3a1281596654c150fd641a09870320c51`；PID 1626695 | `2282b5b268a104135cf673ba784050847539f847d1d5a2e7f6450d3160f2a1be` |
| web API（未更新） | `d25b59afdb2939a6084349f01794e3a3f11d4286`；PID 1362561，未重啟 | `c5253c507f92ba73bf546900cc33a2070a898e90e39b8d87d69679136da79557` |
| 前端（未更新） | source／API pin `d25b59afdb2939a6084349f01794e3a3f11d4286` | `dcaa786310c8108f580b59ab2b1c397bb066bae634fedd48fa38253007615222` |

bot 包：`/opt/qgroup-native/releases/bot-057477b3a1281596654c150fd641a09870320c51-2282b5b268a10413`。archive SHA-256 `632da1cad3866b49ea938251da14441918942c4a67234e6585ffbb019bb5b14e`；Node SHA-256 `e6ec2c188d83d813f81f2de8aea084d74dce603ac1abedd0a30ad941b10087b2`。程序 exe／cwd、完整 manifest、逐檔摘要、原生模組與服務帳號執行檢查通過。兩服務 active／healthy、restart 0，保持各 512 MiB／0 swap／1 CPU／128 tasks。

API／前端、資料庫、共用來源及網址契約沒有程式變更。17 個 Linux runtime bundle 與本機已測試產物摘要一致；相比上一輪只有 bot 的 dispatch、maintenance、outbox、runtime、start 五個 bundle 改變，API、公開指令／排行／歡迎與傳輸 bundle 摘要不變，支持與現行 d25 API／前端混用。本輪沒有部署保留 Python。

## 驗證

- bot 與活動通知 17 檔／188 項，投票與共用日期／排版 4 檔／22 項，合計 21 檔／210 項通過；runtime 型別、建置及編譯後隔離 smoke 通過。
- smoke 涵蓋 HTTP／WebSocket、ACK／Resume、唯讀查詢、投遞／不確定與模擬狀態、CLI ownership／SIGTERM、身份與恢復限制，沒有正式 worker 或外部 QQ 測試投遞。
- 最新一致副本於 2026-12-08 10:45:16（Asia/Taipei）擷取，36 場活動、190 筆報名、77 位使用者；清除憑證與待送、停用投遞，保留刪除紀錄。47 張卡片涵蓋 26 個指令與 17 種通知，核對副本逐檔摘要未變。
- 正式 bot 的實際 mount namespace／服務帳號，以唯讀方式核對最近 8 筆已發通知的保存意圖：新版可補上正確 URL 按鈕並移除預設重複入口，未重新投遞。另核對 20 個普通排行人數連結、兩組各自 1–10 及 8 個星期日期。
- API／frontend-version、健康、程序及公開 HTTPS 核對通過；前端 build ID `65ab86483a84b3917e267298b2cad2bd48cc364aaa8e512cfe37fd957320ae50` 不變。

## 保全與回退

schema 保持 19，無遷移。285 筆原有 outbox 的 ID、payload、去重鍵、收件資訊與時間保留，276 筆 sent／skipped 終態未變；核對時 pending 9、sent 257、skipped 19，沒有 sending 或 failed。設定／歷史及私人環境非版本欄位摘要不變，web 程序、前端指標與 API pin 未變。

舊 bot PID 1601859 已退出，保留 Docker／Python worker 維持停用，只有新版 bot 投遞。切換前後成套備份包含 SQLite、圖片、刪除權威與檢查點，成功 marker 摘要已核對：

| 階段 | 備份 marker | marker SHA-256 |
| --- | --- | --- |
| 前 | `/var/backups/qgroup-unified/kanban-20261208-025845-240775.complete.json` | `d23193eb9462ed3e7c3acf568887ffcb2bca1d9e22163688eee563ed3c2e9218` |
| 後 | `/var/backups/qgroup-unified/kanban-20261208-025916-730021.complete.json` | `be779d3947c5471e8ccd785ea03e8c458325bab0f95cac1d4a148dff869edfb8` |

正式 manifest：`/opt/qgroup/release-manifest.json`，原生識別 `native-bot-057477b3a128-1796698757`。保全及驗證文件位於 `/opt/qgroup-releases/bot-notification-057477b/`；11:03:55 已清理暫存解包目錄，保留 archive、已安裝包與回退資料。私人本機證據位於忽略版控的 `artifacts/private/bot-audit-release-20261208/`，權限 0700／0600。

單邊回退目標為 bot `726b939703ab0947b9a0e170860d9300fad66b52`，manifest `dcfdc40f0e6e4348189212cb21bc8182ebf829bc7b804efdfe7d1841818bd5f0`，配合未更新 d25 API／前端。回退前重新核對固定版本及資料相容性；不得覆蓋發布後資料庫、待送工作或最新刪除權威。

```sh
python3 /opt/qgroup-native/tools/deploy/native_deploy.py rollback \
  --preservation-directory /opt/qgroup-releases/bot-notification-057477b/preservation
```
