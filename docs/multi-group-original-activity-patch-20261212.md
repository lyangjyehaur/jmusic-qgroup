# 原群活動操作恢復與 rowid 保全：2026-12-12

實作發布範圍 `both`，本文件及本機清理 `none`。候選固定為 `3eb58d2a8f7a20049e1fc07db6c951f6bd36526f`，正式對照固定為 `4563395fff44e62e88a6292f73377dd904b68328`。本階段完成指定活動 inspect／retry 對照，完整原群無感上線仍未驗收完成，沒有推送、合入 main 或部署。

## 修復與保全範圍

原活動恢復接入 original registrar，所有業務查詢與寫入明確限定 immutable original group。保留原解析、授權、signature、receipt、revision、review token、業務與 bot 執行順序，以及原帳號稱呼、名冊排序與原 global administrator registry；不要求原帳號重新加入或選群。新群 provisioning 不設定原管理者 registry。

保留原 opaque `{id, starts_at}`／deleted 回執。新 scoped receipt／scope 與必要業務同交易，frozen 回執完全唯讀、不採用、不重播；可選 bot 寫入使用 savepoint，明確 retry insertion 為必要寫入。prepare 與 insert 兩處檢查不能送往另一群已綁定的目的地。原 event 回讀只移除內部 `group_id`，其餘內容保持。

加強明確 rowid 比較後，發現 `bot_settings_history` revision0／rowid0 在遷移重建 composite key 表時變成 rowid1。重建表現明確複製 rowid，遷移前後另核對全部原 owned tables 的 rowid digest。查詢使用固定別名，SQLite 精確整數以 BigInt 編碼，覆蓋 rowid0、19／37間隔及 `9223372036854775806`。原一般 projection report 格式保持。

前一[原生發布階段](multi-group-original-native-publication-20261212.md)的30,302次表比較只核對原欄位與按rowid排序的列，當時未選出rowid值，不能當作rowid值已驗證。已更正證據範圍，原觀測與成功／失敗結果未改寫。

## 固定來源與最新一致性副本

2026-12-12 **15:06:44.015928（Asia/Taipei）** 從正式環境唯讀擷取清理一致性副本：81帳號、39活動、207報名、4時間投票。正式憑證替換、外部投遞停用，含 manifest 共118檔。DB SHA256 為 `8d46ddf871ec84035b3727e7975b16b889c8ef9177f0ddb46061a6db34b84adf`；不能引用前一206報名副本的摘要。私人資料不提交或公开。

**15:09:42.603505** 另完整唯讀核對正式 web／bot 各8,442檔 native manifest、bytes／摘要、mode、links、Node v22.22.3、實際程序exe／cwd、current與MainPID，仍為固定正式來源及schema19。未完整核對前端或外部服務，不當作全部版本組合驗收。

候選在乾淨隔離目錄從完整SHA建立，核對 **2,738 Git blobs／mode、17個全新API／bot runtime檔**，來源與runtime合計49,851,048bytes。provider workspace綁定指向自身來源，沒有建置前端或正式發布包。

## 固定正式版直接對照

相同副本、初始狀態、輸入、時間、設定與亂數，完整v2共 **236,867觀測／0偏差**：**1,536次完整HTTP**（status、全部headers、raw body bytes），**235,331次原109表比較**（原欄位、明確rowid與排序）。另獨立串流解壓、重計分類與logical bytes／digest，來源與snapshot保持。

- 全部39個實際活動各12種操作、全部81帳號，以及active／suspended／left × null／explicit destination的受控矩陣。
- 成功提交303次、原拒絕320次、frozen唯讀2次；4組可選bot失敗、4組raw retry包含兩種有效提醒。
- 受控成功矩陣使用獨立活動，不修改實際既有活動／歷史。frozen start／publish回執由本機固定正式版生成，不代表真實正式未完成請求已驗收。

HTTP自動Date與未修改原限流store的取時在生成前由私人preload控制，未正規化回應。外部呼叫0、正式業務寫入0、QQ訊息0。`scenarioSuiteFinished:true`，但 `fullOriginalAcceptanceComplete:false`、`releaseEligible:false`。

相關 **17檔／511項全部通過**，0失敗、0pending；451 HTTP／227 browser契約及兩套TypeScript通過。這些不取代最新候選完整回歸或全部bot功能驗收。

## 歷史失敗与立即清理

直接比較v1已完成196,130觀測／0偏差，但受控fixture修改實際活動既有revision／audit鍵，原與候選同為500，沒有完成預期成功矩陣；原未完成標記、結果與gzip觀測保持。v2改用獨立受控活動後完整重驗，不把v1改記通過。

單元歷史保留reader自我遮蔽、fixture不合法、rowid真偏差及digest列名誤判的各輪失敗，最終511項另行重驗通過。來源生成初稿工具不再重跑覆寫手工修復。

來源／runtime **2,755檔**、snapshot **118檔**全部實際還原，核對內容、必要metadata及獨立inode；原tar/gzip亦重建完整bytes／SHA／mode，才退役展開與重複實體包。固定依賴provider、所有工作樹來源與原修改保持。舊驗證器須先依來源／snapshot相鄰 `.packed.json`還原，用完立即退役。

退役子階段實測全專案配置區塊淨減 **64,335,872bytes（約61.4MiB）**，10份終止報告透明壓縮另淨減 **2,023,424bytes（約1.9MiB）**，完整內容／SHA與metadata保持。上述為各清理子階段讀數，整輪最後文件、Git及私人索引另外計入，不直接相加冒稱整輪淨減。

共用內容庫約1.06GiB，完整核對705份相鄰引用及壓縮tar manifest後，27,647物件都有現存還原引用；前兩份初步盤點不足以判斷無引用，未據此刪除。**引用存在不證明長期必要**。已查明大項含原HTTP對照紀錄、壓縮觀測与舊UI截圖，不能全稱為服務運行需求。用途尚未證明的唯一歷史資料保持待審標記，沒有冒稱全部必要。

私人證據在active checkout的 `artifacts/private/original-legacy-activity-patch-20261212-v1/`：最終相關結果、v1／v2 report與觀測、independent seal、固定來源checkpoint、正式完整核對、實際退役、透明壓縮及共用庫引用盤點。比較成功runner `bounded-stage-59qq26y4`，退役 `bounded-stage-i7pe6w2i`，透明壓縮 `bounded-stage-q6xj2rzp`，完整引用核對 `bounded-stage-jzmu8twi`。

## 尚未完成的發布條件

原入口metadata現為 **235／245、10缺失、0 option偏差**，只表示註冊盤點。invitations、participants、personal、settlement、finance各inspect／retry仍缺。完整browser／auth／PIN／QQ、真未完成請求、B01–B15及待送交接、checkpoint、版本組合、遷移／切換／回退與最新全套仍須完成。schema20正式startup守衛及 `releaseEligible:false`保持。
