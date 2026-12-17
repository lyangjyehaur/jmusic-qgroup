# 原群包間恢復及保存驗證：2026-12-12

實作發布範圍 `both`，本文件 `none`。候選固定為 `7ce5abf1f36b06b4cf10d47960ed8a37e6a9fe34`，正式對照固定為 `4563395fff44e62e88a6292f73377dd904b68328`。本階段完成包間對照，完整原群無感上線驗收仍未完成；沒有推送、合入 main、部署、正式業務寫入或 QQ 投遞。

## 固定來源及資料

2026-12-11 23:55:11.152910（Asia/Taipei）從正式環境唯讀擷取最新一致性副本：81 帳號、39 活動、206 筆報名、4 個投票、6 筆包間快照。比上一階段副本多了活動及報名，未沿用舊分布冒充最新資料。刪除權威與套用紀錄一致，原登入／授權憑證、全域操作回執及待送工作已清除，通知與外部投遞停用；副本只存於私人忽略目錄。

2026-12-12 00:01:29.399173 另唯讀核對正式 web／bot：兩邊實際 native manifest、release manifest、完整來源 SHA、current、程序 exe／cwd 及固定 Node 摘要相符，SQLite 仍為 schema 19，資料數量同上。此次沒有重新核對原生包全部檔案或前端／外部服務，不冒稱完整發布組合已重新驗收。

候選由完整 SHA 在乾淨目錄串流封存，逐項核對 **2,728 個 Git blobs**、mode 及 **17 個全新 API／bot runtime 檔案**，workspace 綁定限定自己的封存來源，其餘依賴沿用固定且未改動的共用 provider。沒有建置前端或新的正式發布包。

## 改動與結果

原舊包間 inspect／retry 及原生包間 GET／POST 使用不可變原群 binding；全部業務查詢、包間、款項及歷史限定原群。保留原帳號稱呼、付款人／報名排序、Unicode 正規化、原簽章、回執、revision、audit 與分房試算摘要。原發起者不因 membership 暫停／離群而被要求重新加入；公開 group header 不能重定向原網址。

原生回執在目前授權後驗證來源與 scoped／global bytes，原子承接。舊包間回執仍是 opaque marker：只在來源群、全域／群回執及 scope 一致且原 hash 簽章合法時不提供原生結果，不捏造 revision。原生有效試算摘要可繼續保存，過期摘要仍拒絕。舊包間恢復入口維持原先沒有成分門檻的行為；原生活動包間入口保留該門檻、30／分鐘與 10 MiB POST 限制。

固定正式版與候選版以相同初始副本、輸入與時間對照 **17,892 個觀測／0 偏差**：**3,286 次完整 HTTP**（原始 body bytes、全部 headers、status），以及 **14,606 次原 109 表的原欄位／rowid 比較**。涵蓋全部 81 帳號對 39 活動的原生包間讀取、各原發起者 inspect／保存、28 次實際資料原生保存成功，以及三組 active／suspended／left 的新舊交錯、stale review、no-op、重啟、blocked receipt；兩組本機正式版產生的 frozen native／legacy 回執承接及授權變更、錯誤輸入亦比較。受控輸入及 frozen 回執是隔離副本操作，不能當成真實正式待辦交接。

相關 **10 檔／140 項**在固定原生 HTTP 時鐘下通過，新增包間檔為 26 項，另涵蓋款項／結算、分房與群回執。兩套 TypeScript、**451 HTTP／227 browser**契約檢查通過。原入口 metadata **231／245、14 缺失、0 option 偏差**；metadata 不替代功能驗收或瀏覽器驗收。

## 失敗與保全

初次包間檔為 18／23：一項實作錯把成分門檻加到舊恢復入口，一項將合法 opaque marker 當原生結算結果解析；其餘是 fixture 欄位、門檻期待及受保護的跨群同 ID 插入。修正實作與 fixture 後 23 項通過，再補回執及錯誤案例。

相關回歸第一輪 138／140 是兩個新 fixture 的外鍵及缺少 confirm，第二輪 139／140 是既有 test 的 Date 標頭跨秒。加診斷後單檔 24／25 記錄了完整 Date 差異；只假造應用 Date 不能控制 Node 已捕捉的原生 HTTP 時鐘，第三輪仍 139／140。第四輪在 Node HTTP 載入前使用既有私人時鐘 seam，140 項通過；完整標頭斷言保留，沒有正規化回應或修改應用限流／逾時。第一次 TypeScript 的新 fixture 型別錯誤亦保留，修正後兩套通過。

私人主證據在 active checkout 的 `artifacts/private/original-legacy-rooms-20261211-v1/`；140 項成功的 JSON 與 runner 分別為 `original-rooms-related-v4.json`、`bounded-stage-f1q0zdmf/`，前三輪及診斷原文仍保留。固定來源比較與 metadata 的 runner 為 `bounded-stage-ytzpjwsg/`、`bounded-stage-ddg0tz3d/`。來源／runtime 共 **2,745 檔**、副本含 manifest 共 **118 檔**已實際還原核對內容、必要 metadata 及獨立 inode，再退役展開；原 tar/gzip 也實際重建原 bytes／SHA／mode 後去重。按相鄰 `.packed.json` 還原，原索引及 gzip 觀測摘要保持。

## 剩餘阻擋

14 個缺失是 activity-create、activity、invitations、participants、personal、settlement、finance 的 inspect／retry。其餘完整原操作、瀏覽器／草稿、登入／PIN／QQ 授權、B01–B15／待送交接、checkpoint、版本組合與切換回退，以及最新完整回歸仍待驗收。schema 20 正式啟動仍被保護條件阻擋；本機 rehearsal 不授予發布資格。
