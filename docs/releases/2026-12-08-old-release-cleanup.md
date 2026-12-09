# 舊版本清理紀錄

維護識別：`cleanup-20261208`。範圍：`none`，清理已退役的軟體版本與部署暫存，沒有建置、發布或重啟服務。依使用者「太早的版本都沒用，可以刪了」授權，於 2026-12-08 20:05:49 完成，20:06:11 核對公開 HTTPS，20:07:16 核對保留服務、備份與 timer（Asia/Taipei）。

## 清理結果

| 項目 | 數量 |
| --- | ---: |
| 已停止的舊網站／bot／成分容器 | 5 |
| 舊 qgroup Docker 映像 | 21 |
| 舊原生版本包 | 8 |
| 舊前端 release | 43 |
| 重複解包／前端暫存包 | 52 |
| 舊原始碼解包目錄 | 15 |
| 舊傳輸封存 | 122 |

以實際檔案系統核對：可用空間由 592,441,344 bytes（約 565 MiB）增加至 16,821,051,392 bytes（約 15.7 GiB），釋放 16,228,610,048 bytes（約 15.1 GiB），使用率由 99% 降至 58%。剩餘原生版本目錄約 614 MiB，前端 releases 約 13 MiB；歷史發布目錄約 1.4 GiB，主要保留維護證據、配置與歷史資料副本。

以 `/run/lock/qgroup-deploy.lock` 排除同時切版，依明確完整路徑與 image ID 執行；不使用全域 prune，不強制移除容器或映像。刪除前核對 current、實際程序、容器掛載、檔案 inode、版本 manifest 及回退引用，保留包在清理前後均通過完整逐檔摘要驗證。共用不可變檔案只移除舊路徑，不改內容或 mode。

## 保留的版本與回退

線上前端／API／官方 bot 的應用來源均維持 `c492f3a8958ac8c22317f1187637c6ef98feef5c`；部署工具來源維持 `b6e390e5838a7a843e34a0c63e19711cbfc3798f`。完整包與 manifest 見[活動管理權限發布](2026-12-08-activity-admin-permissions.md)。

上一套回退組合保留 API／前端 `d25b59afdb2939a6084349f01794e3a3f11d4286`、bot `057477b3a1281596654c150fd641a09870320c51`。目前原生包共四份、前端 release 共兩份；另保留上一版 API／bot 原始傳輸封存。前端共用的帶 hash 資源保留，舊分頁仍可載入原有 lazy chunk。

回退使用 `/opt/qgroup-releases/activity-admin-c492f3a/preservation-bot`，再使用 `preservation-web-retry`；完整固定版本包、私人環境、schema 19 相容性與保全紀錄均保留。不要使用已退役的早期 Docker 或原生版本回退；此前發布紀錄是當時的快照，不代表其產物仍在正式機。

## 服務與資料核對

web／bot 的 PID 維持 1829696／1830036，active／healthy，實際 exe／cwd、環境摘要及 release manifest 不變。公開健康、API／前端版本、首頁、活動列表與 Service Worker 均正常，schema 維持 19。保留的六個 Docker 容器及其映像均在運行，既有健康探測正常；imgproxy 與其他站點未切換。

正式 SQLite、outbox、圖片、刪除權威、checkpoint、成套備份、原站資料與歷史資料副本均排除於刪除清單。本輪發布的四份完整備份 marker 摘要仍相符，備份 timer 與兩個健康 timer active。未新增資料遷移、驗收寫入或外部消息。

私人逐項刪除清單、完整 image ID、進度、前後空間與核對證據保存在 server2 `/opt/qgroup-releases/cleanup-20261208/`，本機忽略版控目錄 `artifacts/private/activity-release-cleanup-20261208/` 保留副本。目錄 0700、檔案 0600，不公開配置、資料或憑證。

本次只整理軟體版本；日誌、APT／npm 快取和其他產品的升級包沿用原狀態。本次清理當時沒有新增自動排程；稍後建立的[本機排程](2026-12-08-release-cleanup-schedule.md)已停用，依使用者要求改為 [server2 crontab](2026-12-08-server-release-cleanup.md)，保留規則與核對見該紀錄。

後續更正（2026-12-09）：本次人工清理移除的 `unified-20261125-54107b8/source` 仍被備份服務 WorkingDirectory 及 Python import 使用，造成每日備份與下一輪發布備份失敗；已恢復 20 份固定來源 Python 工具並實際驗證成套備份成功，詳見[備份恢復與發布紀錄](2026-12-09-activity-authoring-signup.md)。資料、原有備份與備份主程式未刪除。後續人工 source 清理須另核對 oneshot 與 import 依賴。
