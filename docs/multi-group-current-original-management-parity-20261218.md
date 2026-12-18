# 原群管理操作逐項對照（2026-12-18）

備份後續：固定 ff82465 完成普通／pending／第二群候選落地還原33比較零偏差，新備份 schema21→22 仍有實跑偏差；6112948 修正備份序號，80項專項及兩套型別通過。原版 restore 完整對照及 DELETE／RESET 歷史仍待完成，見[備份逐項結果](multi-group-current-original-backup-parity-20261218.md)。以下原管理矩陣仍保持各自固定來源。

本輪修正並提交原管理入口的 PIN／成分關聯相容性缺口，產品來源為 `7ce137f3edfa13f4c2de27f67b47c77998e11919`，發布範圍 `both`。驗證與文件範圍 `none`；未推送、合入 main、部署、重啟正式服務或進行真實 QQ 投遞。P6 仍進行中，`fullOriginalAcceptanceComplete:false`、`releaseEligible:false`。

## 固定來源與副本

固定正式 API 為 `8931990f72714353c3c3a30d6a4fa91dc0f57db7`。本輪沿用 **2026-12-17 23:33:55–56（Asia/Taipei）** 唯讀擷取並清理的一致性副本：89 帳號、48 活動、254 報名、109 成分，資料庫 SHA `d6f5b953961410afa8be26807aafbf66c3dc269121f7b03e9af570a4f95f216b`。正式憑證與真實待送工作已清除，外部投遞停用，實際 enforce 准入與原觀測時鐘保留；副本兩次完整獨立還原通過。

兩版使用同一初始副本、輸入、時間與設定，完整矩陣只存在原群。測試身份與最小故障／操作輸入只對本機副本有效。固定 Git blob 編譯的候選 ESM／gzip只在記憶體傳輸，另外兩個獨立程序從同一完整 SHA 重建相同 bytes；保留來源 pin、摘要、重建命令與 `refs/qgroup/artifact-sources/7ce137f3edfa13f4c2de27f67b47c77998e11919`，沒有複製 checkout／依賴或新增發布包。

救援／設定及 bot 管理的完整矩陣固定於先前產品 `95a11624e2e014c18f44a1e9b580aa157222d73b`，不可冒稱在最新提交重跑。該提交另修正原 outbox 有工作而缺少 bot runtime 時的來源遷移 FK 缺口；新提交只新增原成分管理入口、註冊及回歸測試。先前[帳號管理](multi-group-current-original-admin-parity-20261218.md)及[財務](multi-group-current-original-parity-20261217.md)保持各自來源與副本，不合稱最終候選的全部驗收。

正式實際版本最後逐檔核對仍為12月17日19:44：API 8931990、bot 867e400、frontend b748704，完整 SHA 見前輪文件。本輪沒有重新核對線上版本，不把本機提交當成線上版本。

## 已關閉的具體操作

| 操作 | 完整對照結果 | 固定產品 |
| --- | --- | --- |
| 救援登入及設定 | 134 情境：有效原 cookie 接續、登入／登出、帳號優先、expiry／rotation、猜測限流；registration／music-access 保存、no-op、恢復、stale／CSRF；89 帳號與訪客讀取／拒絕。967 完整 HTTP、162 其他斷言、15,008 原表比較，獨立重算零偏差。 | 95a1162 |
| bot 管理 | 182 情境：20 設定 patches、17 preview kinds、8 個實際未來活動、64 queue policy writes、448 受控 outbox fixtures；來源／外部呼叫／FK及結尾完整核對。2,346 完整 HTTP、676 其他斷言、20,384 原表比較，獨立重算零偏差。缺少原 runtime 的 GET400 保持，不稱作成功讀取或實際 QQ 投遞。 | 95a1162 |
| 成分 PIN、關聯及壁紙 | 206 情境：51 PIN 重設及 result／history、109 解除／85 重新關聯、原 revision fingerprint、562 重播／成功回執、281 重啟重播；36 壁紙操作含6上傳、6刪除及3次素材去重、24圖片入口，90身份權限準備。3,290 完整 HTTP、23,072 原表比較，獨立重算零偏差。 | 7ce137f |
| 成分刪除／RESET | 109 份成分逐一刪除及3種管理身份的 RESET，共112成功命令；含重播／衝突、receipt／wrong secret、重啟、89帳號／訪客拒絕、validation、HEAD／OPTIONS、限流、SQLite rollback、journal append failure及restart recovery。1,327 完整 HTTP、26,208 原表比較，獨立重算零偏差。 | 7ce137f |
| 維運讀取 | 24個備份／匯出入口、query及拒絕對照，兩份DB bytes保持；包含空列表、格式／權限／儲存不可用結果。沒有完成持久配對備份、成功歷史下載與restore的最新副本對照。 | 7ce137f |
| 回歸及型別 | 19 項原管理入口回歸與 rebuild／runtime 型別通過；涵蓋原帳號／保留救援cookie、PIN回執／重試、關聯歷史、交易rollback及第二群相同legacy key不變。新提交的outbox／bot三檔41項通過（runner高峰1,662,976 bytes）。 | 7ce137f |

完整 HTTP 比較 status、全部 headers、raw payload bytes，不移除限流／Date headers或正規化 body。原表比較包含原112表的全部原欄位、rowid、精確 SQLite integer 與順序；群表明確投影原群，沒有將群識別混入原回應。每次重播核對兩份 SQLite bytes不變，來源／副本摘要、FK及外部呼叫均核對。

副本原壁紙為零筆；最小PNG是新的操作請求輸入，沒有偽造初始持久資料。訪客 canonical `/api/v2` 圖片入口保持403，既有 `/walls`／`/music/walls` 入口保持原200與PNG bytes；不藉多群改動收斂原入口權限。第二群隔離另使用最小單元資料，與只含原群的最新副本矩陣分別記錄。

## 產品修正及原失敗

原 `/admin/music` 的 search、link-preview／link、history、pin／pin-result／pin-history落入一般群 alias，出現500、fingerprint及auth_requests回執／原表效果差異。新入口沿用原管理憑證、CSRF／receiptScope、actor、簽章、排序與資料格式；以私有原群 binding 限定所有成分及相關來源，PIN／ownership proof retirement只作用原群，不授權其他群管理者或覆蓋其他群成分。

原 outbox 缺 runtime 的 FK 回歸失敗及修正後41項結果、管理矩陣的全部中止／失敗均保留。v5的bot案例跑完但結尾索引路徑錯誤，v6補正；跨輪候選DB的完整bytes輔助assert因fresh migration lineage不同而失敗，各輪自己的expected／actual保持完整核對，不要求兩輪隨機來源相同。

Extra原失敗包含真實PIN／link缺口，也包含工具誤判：遷移後單邊authority讀取；兩版cookie準備導致runtime limiter初始狀態不同；訪客圖片把canonical及舊入口都要求403；firstDifferences含BigInt而無法輸出。更正後在同一cookie／DB準備完成後建立兩個相同冷啟動程序，所有準備讀取也雙邊比較；依固定正式版實測逐入口核對，BigInt以lossless型別序列化。原案例、請求、權限、限流、期限及全部header／bytes要求保持，v8完整重跑通過。

Erase早期單邊fixture讀取消耗原127.0.0.1 limiter／blocked audit，v6仍有87差異；v7及v8保留相同原請求並配對全部準備讀取，兩輪各112命令完整零偏差。v7整批仍失敗，只有其已完成erasure子矩陣經原觀測字典獨立重算接受；v8整批與獨立重算均通過，不修改原失敗紀錄。

本輪新回歸最初使用系統禁止的跨群重複資源ID、非法membership狀態及遺漏admin scope，原失敗保留；修正為現行資料契約後19項完整通過。原完整回歸沒有因專項通過而改記成功。

## 尚未完成的操作與發布條件

| 尚未完成 | 下一項可接受的結果 |
| --- | --- |
| 原活動、報名、邀請、名冊、時間投票、財務等業務在最終候選的同一最新副本對照 | 每個原入口的成功／拒絕、排序、計算、通知、重播及失敗恢復完整零偏差；不合併不同歷史來源的通過數。 |
| 持久配對備份、歷史下載、還原及刪除ledger | 實際可持久保存與還原、來源／manifest／權限核對，還原後刪除權威及原操作保持。 |
| 全部原瀏覽器入口、多分頁、草稿及未知結果 | 原步驟／網址、資料與恢復對照；不要求重新選群或重做有效操作。 |
| PIN／QQ／OAuth真在途及PWA | 授權未完成、離線／更新／重啟及切換中的原狀態接續；目前51次管理PIN重設不等於此項完成。 |
| 最終API／frontend／retained Python bot／群名服務組合 | B01–B15、深連結／回呼、待送／重試／不確定投遞全功能；182個bot管理情境不等於全部bot功能驗收。 |
| Linux唯一投遞者及切換 | 固定實際exe／cwd、受控sender交接、無兩個投遞者／無已送重播；不對真實群發送驗收資料。 |
| A／B／C成套及負載 | 跨群讀寫／設定／通知／權限、公平排程與負載驗證；第二群單元測試不代替此項。 |
| checkpoint、升級中止及保留新寫入的rollback | 每個中止點可恢復，journal／outbox／新寫入不丟失，固定歷史版本組合相容。 |
| 最終完整回歸、main雙邊同步與正式發布 | 完整固定來源回歸及全部原操作門檻解除後再整合／推送；發布另走核准完整SHA與乾淨建置流程。 |

以前用「仍有五組」作總結，不能表示哪項完成。以上按具體操作列狀態；不能用提交或測試數換算整個多群完成百分比。

## 私人證據及容量

增量索引為 `artifacts/private/current-original-management-batch-20261218-v1/current-management-accepted-index-v2.json`。v8完整結果在 `bounded-stage-76w6tt7b`，v7 erasure獨立子矩陣在 `bounded-stage-5f1simq8`；原成功／失敗、固定來源pin與完整原觀測保留，索引只引用SHA及既有證據，不嵌入previousEvidence或重複來源。

原admin gzip以精確重播保全；v5失敗bot以v6原完整觀測及120 bytes binary patches精確保全，v6原XZ以較大字典的raw XZ保全並重播完整原XZ bytes，均實際兩次獨立filesystem還原／metadata核對。舊直接reader先按相鄰wrapper restore、結束retire，包含全部間接依賴；不將退役路徑視為證據遺失。

退役的22 MB重複draft經兩次RAM精確衍生核對；保留小型逐項紀錄與原失敗來源。成功階段清除暫存與observer展開副本。4 MiB v8 runner實測高峰2,949,120 bytes，正常成功，沒有容量中止；較早12 MiB預檢拒絕保持。結束clean／check的最新容量與實際差額另保留於該私人入口的 final-capacity-v1.json 及 final-capacity-change-v1.json，不將候選刪除量冒稱全專案淨回收。
