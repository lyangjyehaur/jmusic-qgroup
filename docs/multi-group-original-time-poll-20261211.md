# 原時間投票恢復：2026-12-11

功能範圍 `both`，文件範圍 `none`。固定候選 `248ba4864cba370c95ff0ced73175f618dd04dcf`，固定正式對照 `4563395fff44e62e88a6292f73377dd904b68328`。本階段通過不代表完整原群或正式發布驗收；`releaseEligible:false`。

原 `/api/v2/me/legacy-requests/time-poll/inspect` 與 `/retry` 已使用私人不可變原群 binding。保留原帳號驗證、音樂門檻先於 body 解析、目前 owner 檢查、簽章／回執解析順序、完整核對資料及找回 token；不要求原使用者重選群、加入群或提供群 scope。投票、選項、選票、歷史、活動、通知及 outbox 都限定原群。使用原帳號稱呼、時間戳、網址、模板、dedupe、optional savepoint 與 pending／sending 語意；定案仍通知暫停／離群的原投票人。業務、global／group 回執、scope 及 poll link 同交易提交，已完成的 frozen 回執只讀。

交互測試首次 **26項／2失敗**，發現舊回執缺少新版 revision snapshot 卻被新版結果查詢直接解析，以及新版群投票的回執未計入舊恢復 ballot fence。修正後 **26項全通過**：原 legacy hash 回執仍由原恢復協議解讀，不捏造新版結果；scoped canonical 回執與已驗證 global／frozen 回執依原排序合併，去除重複鍵及建立識別別名。新版原生結果查詢仍可讀取正常新版回執。首輪失敗和重驗各自保留。

相關 **10檔／238項測試通過**，涵蓋原／新時間投票、bot、ballot concurrency、草稿、報名及原管理註冊。runtime 型別通過；第一輪 rebuild 型別發現測試輔助函式的額外 header 型別過窄，修正後兩套型別及 **451 HTTP／227 browser binding** 檢查通過。該最後修正只涉及測試參數型別，不改動執行行為。乾淨固定完整 SHA 建置核對 **2,721 Git blobs／17份新 API-bot 產物**；來源與 runtime 共49,466,897 bytes，共用既有依賴，沒有重建前端或正式版本包。

使用 **2026-12-11 18:28:54.644425 Asia/Taipei** 擷取的同一117檔清理副本，SQLite SHA `0ed81481ba0651fefd681eb7e97e01bf31bf3edf681fad908eeedcdd3a7b6f6b`。本階段沒有另擷取正式資料；副本透過既有路徑引用，不再複製圖片或依賴。81帳號、4投票、24選項、40選票、5份ballot、8筆history；3投票已刪除，1個date投票仍open。正式登入憑證及 outbox 已清除，外部投遞停用。

| 對照 | 結果與範圍 |
| --- | --- |
| 固定正式版與候選 | **73,541直接觀測／0偏差**，非單元測試累加數。 |
| 完整 HTTP | **620次**，逐 byte 比較 body 及全部 headers；200／403／404分別370／28／222次。只控制 Node 自動 HTTP 時鐘及未改動 rate-limit store 的時間輸入，不正規化回應。 |
| 原資料 | **72,921次**，109張原表逐欄位及 rowid 排序比較，含原global回執、通知與完整 bot_outbox。 |
| 實際副本狀態 | 4投票逐一經81帳號核對，保留刪除、拒絕及成功狀態；實際原分布有74次成功投票恢復。 |
| 明確受控狀態 | 每個真實投票按相同輸入調整至未來有效日期，再逐一核對 vote、close、extend、cancel、remove、bot_sync、bot_retry、finalize；vote／finalize另核對 active、suspended、left。48份受控初始狀態記錄摘要，成功斷言、回執重跑及4次程序重建通過，會員資格不變。 |
| 原入口 metadata | **227／245**，18個缺失、0 option偏差。只證明註冊與原限流／body limit／HEAD選項，不取代功能驗收。 |

原始觀測24,206,318 bytes，以 **3,487,552 bytes** 的gzip保留，完整 logical／compressed摘要分別 `17e49c68b10c2a6c441b3240b689167d0b316f5e1cdb4d70cb4ebd1c1c709822`／`b2cd9c816d0b5a501d692105afcd65becf75e71335608f889834ee0e8935a1f1`。私人來源、觀測、受控狀態、原失敗與索引在 active checkout 的 `artifacts/private/original-legacy-time-poll-20261211-v1/`；已完成來源展開在實際還原核對後退役，按相鄰 `.packed.json` 按需恢復。階段結束主動清快取及檢查所有工作樹容量。

18個缺失是 rooms、time-poll-create、activity-create、activity、invitations、participants、personal、settlement、finance 的 inspect／retry。其餘原群逐項操作、原生時間投票／瀏覽器交互、登入／PIN／QQ授權延續、完整B01–B15／待送交接、實際版本組合、schema切換與回退以及最新完整回歸仍未完成。本副本沒有真實待送或仍有效的正式憑證，受控通知不能冒稱正式交接；schema20只在隔離 rehearsal bootstrap 啟動，正式啟動仍受阻擋。

本輪沒有推送、合入main、正式部署、正式寫入或QQ投遞。下一階段續補原時間投票建立恢復，並驗證舊草稿／建立識別及原生操作的配合；任何未驗證或偏差都繼續阻擋正式切換。
