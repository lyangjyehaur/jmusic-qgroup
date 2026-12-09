# 活動發起與報名流程簡化發布

發布識別：`20261209-activity-core-4563395`。發布範圍：`both`（web API／frontend／官方 TypeScript bot）；2026-12-09 13:17:10 核對實際程序、版本、健康、資料與成套備份，2026-12-09 13:21:22 核對公開 HTTPS（Asia/Taipei）。後續文件同步為 `none`。

## 已發布行為

活動狀態篩選直接顯示，時間投票發起按鈕與頁名左右對齊，活動總覽直接顯示完整報名名單。活動列表依本人狀態顯示已報名、候補順位或待確認安排，並用不同顏色區分。

發起活動的注意事項直接顯示，草稿入口放在標題右側；報名設定直接顯示人數上限與最低成團人數，0 分別表示不限人數與不設成團門檻。QQ 群同步放入進階設定，新活動預設開啟；恢復草稿和既有活動保留原設定。新活動及再辦一次以注意事項整合費用說明，超過 3000 字明確拒絕保存、不截斷；既有活動費用欄位、保存請求和使用者草稿保留。

bot `/规则` 的文字與 Markdown 回覆會顯示注意事項，並保留既有費用規則。只填注意事項時不再誤報費用未填；保留 Python 實作也同步驗證。安排待確認期間仍可連續改期，重要安排變更保留原因、本人同意與重新確認流程。

## 來源、產物與實際程序

應用完整來源 `4563395fff44e62e88a6292f73377dd904b68328` 已合入 main 並同步 git.dan.tw 與 GitHub，兩邊 SHA 核對一致。完整 SHA 來源檢查通過，只封存該提交並在乾淨暫存目錄建置。API／bot 在隔離 server4 使用固定 Node 22.22.3／npm 10.9.8、1.5 GiB／0 swap／1 CPU／128 tasks；前端由本機相同固定 runtime 建置。正式部署工具來源維持 `b6e390e5838a7a843e34a0c63e19711cbfc3798f`，私人串接與驗收腳本另行保存。

| 服務 | 發布前來源 | 發布後來源／PID | manifest SHA-256 |
| --- | --- | --- | --- |
| web API | `c492f3a8958ac8c22317f1187637c6ef98feef5c` | `4563395fff44e62e88a6292f73377dd904b68328`／2219738 | `9f5adf1857094ecf8a4199ff3b6edb5c5f83cb3bbc7e665c44ae54827a933e4c` |
| 官方 bot | `c492f3a8958ac8c22317f1187637c6ef98feef5c` | `4563395fff44e62e88a6292f73377dd904b68328`／2220110 | `66748ca39cd9eb15b49fdc1d1a9edc46058d7065a1c5bc5fba2b04ecf8fc8908` |
| 前端 | source／API pin `c492f3a8958ac8c22317f1187637c6ef98feef5c` | source／API pin `4563395fff44e62e88a6292f73377dd904b68328` | `b0af0e16ef6e04e245928382736639c7167d45589db035cdb67a569a4d2a2d2d` |

- API 包：`/opt/qgroup-native/releases/web-4563395fff44e62e88a6292f73377dd904b68328-9f5adf1857094ecf`；archive SHA-256 `32dbd655f7c47ed94a63ef77e9e30090aa593ad5fa71229d6282a2c461b5e154`。
- bot 包：`/opt/qgroup-native/releases/bot-4563395fff44e62e88a6292f73377dd904b68328-66748ca39cd9eb15`；archive SHA-256 `87185f239cb6e538fd4de6046cc18c4d7e7b38781847f72b6c345a2a4bf259a8`。
- 前端包：`/opt/qgroup-frontend/releases/4563395fff44e62e88a6292f73377dd904b68328-b0af0e16ef6e04e2`；archive SHA-256 `9345bfbff0f2fd180e1e8aa4117fa63a86ec2e9a3adab21025dff359a3bd2ebd`；PWA build ID `5e152014a6dd285d740e181a0f2bdb8e1b3b4cd9ae044bb21ad3c1643b3df6d8`。

## 驗證與資料保全

schema 維持 19，資料庫、outbox、安排與報名寫入來源未變。切換時「新 web＋原線上 bot」及新版成套查詢在隔離副本驗證；兩個版本各 26 項公開查詢及新版注意事項回覆共 53 項通過。正式資料副本擷取於 2026-12-09 12:52:46（Asia/Taipei），涵蓋 36 場活動、190 筆報名、77 位使用者；清除登入憑證及待送工作、停用外部投遞，117 份檔案摘要重驗通過。

既有相關瀏覽器套件 50 項、最終報名設定調整 6 項、TS bot／渲染 42 項及 Python 相容性 79 項通過；標題排版涵蓋 320／390／582／1440px。實際原生包驗證 35 場活動的管理權限、原發起者與同意保全、連續改期、撤銷權限、922 次靜態 HTTP 與完整 PWA precache 清單。bot 原生包另驗證 ACK、Resume、縮寫與續頁、模擬／不確定投遞、恢復阻擋及 SIGTERM；測試使用私人網路 namespace，沒有向真實 QQ 投遞測試消息。

發布前後 285 筆原始 outbox 的固定內容摘要保留，已送與跳過終態不回放；bot／網站設定與私人環境摘要保持。兩服務依序停止、確認舊 PID 退出後啟動，沒有第二個投遞者。實際 exe／cwd、固定 Node、manifest、schema、兩服務健康與公開版本 API 均符合候選來源。公開首頁、活動列表、發起頁、活動詳情與 bot 深連結，以及 worker／入口資源摘要核對通過。

| 成套備份 | 成功 marker | marker SHA-256 |
| --- | --- | --- |
| web／after | `/var/backups/qgroup-unified/kanban-20261209-051458-913504.complete.json` | `34d7a96b095650a3aebbd4a28b92fccc1c7693a69f3886b09e066ca1588afc21` |
| web／before | `/var/backups/qgroup-unified/kanban-20261209-051430-965084.complete.json` | `dc347cb2aae351571ffaa728417997a7cf5fd6512fb19d2bd0a69658521c192a` |
| bot／after | `/var/backups/qgroup-unified/kanban-20261209-051548-096089.complete.json` | `090b99af210ffa8c6f9d6e3d87f0995b445ddd4714600b6b328371fcc908917b` |
| bot／before | `/var/backups/qgroup-unified/kanban-20261209-051519-874691.complete.json` | `3aa69ed17aeb2b736439a44d27a0da0c21254cd0640162e4403967505694c46d` |

每份 marker 配對 SQLite、圖片、經驗證的刪除權威與固定 checkpoint。正式與本機私人證據分別在 `/opt/qgroup-releases/activity-core-4563395/`、忽略版控的 `artifacts/private/activity-core-release-20261209/`。

## 備份工具恢復與首次阻擋

首次發布在備份步驟被阻擋，web／bot 尚未停止或切換。原因是 2026-12-08 人工清理移除了仍被備份服務 WorkingDirectory 及 Python import 引用的 `unified-20261125-54107b8/source`；備份主程式、資料及原有成功備份保留，12-09 03:20 的每日備份也因此未執行。

從核准的完整來源 `54107b8a3c07444b1a3bd31188824bcfadaad4a8` archive 恢復該路徑下 20 份 Python 工具，逐檔摘要與 import 檢查通過。恢復 Python 工具子集；沒有啟動舊網站／bot、回退資料或更改備份 unit。原備份適配器與圖片備份工具來源維持 `790bca235a1fe05b6e5431f47ae677814855a45b`，主程式及來源分別記錄。實際成套備份成功後再發布；每日 timer active，失敗輪證據保留於 `preservation-web-backup-blocked`。人工版本清理須核對非運行中的備份工作與 Python import 依賴，不能只按 current／PID 判斷。

發布後以 server2 固定 cron 工具 dry-run 核對，9 份保留包完整驗證通過，候選 0 份、零刪除；本輪新版、c492 前版及政策中的核准回退組合均保留。audit `/var/lib/qgroup-release-cleanup/20261209T052113Z-55153035`。建置機的臨時驗收資料副本已移除，正式包及本機原始隔離副本保留。

## 回退

上一版 API、bot、前端的完整 manifest、逐檔摘要與固定 runtime 執行能力已驗證。先使用 `preservation-bot` 回退 bot，再使用 `preservation-web` 回退 API／前端，恢復至 c492 成套版本；每一步核對來源、健康與 schema。不得回退發布後資料庫、待送工作或最新刪除權威。

```sh
python3 /opt/qgroup-native/tools/deploy/native_deploy.py rollback \
  --preservation-directory /opt/qgroup-releases/activity-core-4563395/preservation-bot
python3 /opt/qgroup-native/tools/deploy/native_deploy.py rollback \
  --preservation-directory /opt/qgroup-releases/activity-core-4563395/preservation-web
```
