# 原群活動建立恢復驗證：2026-12-12

實作發布範圍 `both`，本文件 `none`。候選固定為 `57a9f53f07862ca97918c483137fc636942f9b14`，正式對照固定為 `4563395fff44e62e88a6292f73377dd904b68328`。本階段完成舊活動建立 inspect／retry 的恢復與對照，完整原群無感上線仍未驗收完成；沒有推送、合入 main、部署、正式業務寫入或 QQ 投遞。

## 固定來源與最新資料

2026-12-12 00:33:36.800951（Asia/Taipei）從正式環境唯讀擷取一致性副本：81 帳號、39 活動、206 筆報名、4 個時間投票。刪除權威與套用紀錄一致；正式登入／授權憑證、全域操作回執及待送工作清除，通知與外部投遞停用。含 manifest 共118檔逐項核對，私人資料不提交或公開。

00:35:57.450442 另唯讀核對 web／bot：實際 native manifest、release manifest、固定來源、current、程序 exe／cwd 與固定 Node 摘要一致，SQLite仍為 schema19、數量同上。未重新核對原生包全部檔案、前端或外部依賴，不宣稱完整發布組合已重新驗收。

候選由乾淨完整 SHA 串流封存，核對 **2,730 個 Git blobs**／mode 與 **17 個全新 API／bot runtime檔案**；workspace綁定只指向自己的來源，外部依賴沿用未修改的固定 provider。沒有建置前端或新的正式發布包。

## 行為與對照

舊活動建立入口使用不可變原群 binding。保留原帳號稱呼、原始簽章與請求編號、建立識別的原始 coercion、草稿／排程預設及 Unicode／timezone 規則、回執／目的地／權限／錯誤順序、核對 token 與重試。原帳號不因 membership 暫停或離群被要求重新加入；公開群 header不能重定向原入口。成分門檻維持在解析 body前執行。

與原群草稿共用建立業務順序：活動、存取、安排、audit、可選自動報名／同意及發布 hook。全域與群回執、scope及create linkage在同一 IMMEDIATE transaction內完成，忽略任一必要回執／scope／link寫入也回滾；原 opaque 201回執不改寫成原生 revision結果。凍結的全域-only識別仍唯讀，原生／明確原群入口不能再建同一原稿。原 bot發布與提醒使用原帳號名冊稱呼、原排序及佇列bytes，查詢限定原群；他群不能借用原目的地。

以同一最新副本、輸入、時間、亂數及設定對照固定正式版：**19,025 個觀測／0 偏差**，其中 **1,149 次完整 HTTP**（status、全部headers、原始body bytes）、**17,876 次原109表的原欄位／rowid比較**。包含全部81帳號各8種草稿／排程、公開／邀請、auto-signup組合的inspect，以及 **75次實際資料隔離副本建立成功**、重試、原生防重與建立識別查看；三組active／suspended／left受控交錯、8種建立、native-first／changed alias、stale review、重啟、所有權轉移／刪除、兩組本機正式版產生的 frozen legacy／native回執、授權及錯誤輸入。

原生自動HTTP時鐘與未修改限流store的取時由私人preload控制，生成前驗證固定Node與來源；沒有正規化回應或排除欄位。受控輸入與凍結回執在隔離副本建立，**不代表真實正式未完成請求／登入／投遞交接已驗收**。外部呼叫0。

相關 **11檔／342項**通過，新增檔45項；涵蓋既有活動建立、草稿、建立識別、bot、生命周期、安排管理與報名。兩套TypeScript、**451 HTTP／227瀏覽器綁定**檢查通過。原入口metadata **233／245、12缺失、0 option差異**，metadata不代替功能或瀏覽器驗收。

## 失敗與資料退役

新增檔第一輪32／38：auto-signup後bot名冊使用了群內稱呼；改回原帳號稱呼並保留原群查詢。其餘是合併過多案例觸及原5秒test timeout、他群audit改變fixture自增ID，以及fixture試圖修改不可變link。分拆案例、建立相同初始ID與驗證不可變性後，45項通過，未放寬timeout或斷言。第一次TypeScript有新helper／fixture的兩個未使用項，修正後兩套與契約通過。

相關第一輪341／342：完整Date標頭跨秒。原先CLI只在主程序載入preload，Vitest worker未繼承；第二輪明確傳入worker的execArgv，342項通過。不能再將只在主程序preload稱為已控制worker時鐘，原失敗與完整標頭診斷保留。

固定對照第一輪 **12,508觀測／0版本偏差但未完成**：驗證器誤把retry專有欄位傳入嚴格inspect，於所有權轉移案例中止。v1結果保留為部分結果；修正驗證器及選取無原管理角色的受控帳號後，v2完整重跑19,025觀測通過。不得把v1的0偏差冒稱完整成功。

私人主證據在active checkout的 `artifacts/private/original-legacy-activity-create-20261212-v1/`：`activity-create-fixed-v2-report.json`、`related-v2.json`、固定來源checkpoint與independent seal；v1／unit／TypeScript失敗及runner原文保持。342項成功runner為 `bounded-stage-l1fdjc9t`，固定正式對照為 `bounded-stage-4d4kw9x1`，退役為 `bounded-stage-w8orba5g`。

來源／runtime共 **2,747檔**與副本 **118檔**實際還原，核對bytes／SHA、必要metadata及獨立inode；原tar/gzip也實際重建完整SHA與mode，再共用內容儲存並退役展開。按相鄰 `.packed.json` 還原後才能使用原路徑的驗證器，結束立即再退役。兩批觀測獨立串流重計原摘要，v1仍保留未完成標記。

## 尚未達成的發布條件

尚缺activity、invitations、participants、personal、settlement、finance的inspect／retry共12入口。完整原生／瀏覽器／草稿、登入／PIN／QQ授權、B01–B15與待送交接、checkpoint、版本組合、遷移／切換／回退及最新完整回歸仍待驗收，包括活動發布與通知的完整逐項對照。schema20正式啟動守衛仍保持，rehearsal不是發布模式。
