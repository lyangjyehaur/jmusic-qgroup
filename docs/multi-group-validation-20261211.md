# 原群無感切換：2026-12-11 驗證進度

全部原群操作一致才可正式切換；任何偏差或未驗證項目仍阻擋發布。依[原群单群一致性驗收](multi-group-single-group-parity.md)執行，不能用單元測試或入口盤點取代逐項對照。

## 磁碟清理

發布範圍 `none`。嚴格空間規則與按需還原方式已寫入 [AGENTS.md](../AGENTS.md)，新增三個 maintenance 工具；Vitest 停用持久模組快取，不變更測試期限與斷言。

相同配置區塊盤點的專案與 Codex 工作樹為 **19.461 → 9.059 GiB**，減少 **10.403 GiB**。另有未變更的 WorkBuddy 工作樹 0.333 GiB；全部登記工作樹 9.383 GiB、artifacts 7.602 GiB、快取 0、磁碟可用 12.123 GiB，預算檢查通過。配置區塊差額不等於 APFS 實際釋放量。

移除可重建快取、未使用的重複依賴與下載種子；不可變產物逐檔去重／壓縮。29 份舊來源以完整 bytes／mode／links 封存；33 份歷史 Docker 包保留精確解壓 tar，原 gzip 外包裝只保留來源摘要。正式原生壓縮包與必要回退包保留。

獨立核對 v33 全部 **20,970** 筆證據、29 份來源封存、33 份 Docker tar 還原、最新 2,697 Git blobs／17 份原生產物及原 117 檔資料副本。私人清理紀錄位於 `artifacts/private/disk-cleanup-20261211-v1`，不提交資料或測試身份。

### 第二輪磁碟核對

發布範圍 `none`。全部登記工作樹再次盤點約 **9.51 → 8.84 GiB**，包含保留中的 WorkBuddy 工作樹。清理12份閒置、已忽略且無程序／連結引用的 `.rebuild-dist`，共386,850,816配置區塊bytes；移除只含 `_cacache` 的未完成npm下載包58,880,000bytes，原失敗紀錄保留。主目錄與固定提供目錄的144個外部依賴逐檔bytes／SHA／mode／links完全一致，改為逐項共用，減少297,558,016bytes；7個本機 `@qgroup` 綁定及提供目錄內容保持。移除範圍合計743,288,832配置區塊bytes，完整回歸同時產生暫存，因此與前後總量差額不同，也不冒稱等於APFS實際釋放量。

磁碟檢查補計工作樹建置、常見快取及已知封裝下載快取；共用inode按總量與各分類預算獨立去重，避免先掃描到其他目錄造成漏算。補計後清理前快取 **450,899,968bytes**，實際返回失敗；清理後約 **4.93 MiB**，全部預算檢查通過。規範保留12GiB／8GiB／256MiB上限及10GiB可用空間，不降低門檻。隔離fixture核對建置／快取／封裝包分類、不可變執行證據及跨目錄hard link計量；固定Node的記憶體SQLite、本機Fastify、sharp、Zod、TypeScript／tsx及7個workspace解析通過。

清理後獨立重新核對v33全部 **20,970** 筆歷史證據、最新候選 `ffec1718f73ef4b98aa37711f769273287b3a321` 的 **2,705 Git blobs／17原生產物**、原117檔清理資料副本、固定oracle及Node。較大的同尺寸terminal證據另經SHA核對，沒有可合併的完全相同檔案；保留內容有差異的成功與失敗結果。未刪除資料副本、原始碼、未提交修改、回退包或使用中的依賴；有修改的WorkBuddy工作樹保留。私人manifest、刪除／還原紀錄及核對結果位於 `artifacts/private/disk-cleanup-20261211-v2`。

本輪只修改規範及maintenance工具，沒有變更候選應用來源、推送或部署。固定ffec171的完整回歸仍在原程序執行，沒有完整結果時不記為通過；磁碟清理與歷史證據保全不能取代原群全部操作一致的發布驗收。

### 第三輪：已結束測試的來源與資料副本

發布範圍 `none`。固定 ffec171 的完整回歸已到達原 2,400 秒期限並退出 143，耗時 2,405.3 秒，沒有 Vitest JSON，`fullRegressionPassed:false`；來源與產物在結束後保持。其來源及失敗測試資料逐檔核對後封存，保留全部 bytes／mode／links、失敗資料庫與 log，移除展開副本，配置區塊盤點減少 **66,699,264 bytes**。fe6d30a 因時鐘 preload 引用而保留展開，最新 25d1776 也保留。

四批舊備份測試資料另使用 `compact_fixture_archives.py` 保存每個檔案／目錄的 bytes、權限、擁有者、奈秒修改時間與延伸屬性，內容依 SHA 去重。圖片相同但 metadata 不同，因此保留個別還原紀錄；所有資料庫在還原時有獨立 inode。初次檢查因透明壓縮的儲存旗標停止，尚未刪除資料，失敗紀錄保留；修正後保全可讀 bytes 及操作 metadata，還原不保證採用相同儲存壓縮形式。

工具最小隔離驗證涵蓋相同內容、不同 metadata、獨立資料庫 inode、完整還原、損壞物件與不安全路徑。另完整還原一批實際 **4,000 檔**，逐檔／逐目錄核對內容與 metadata，全部檔案 inode 各自獨立；每次只展開一批，完成後立即退役。歷史 v33 索引不改寫，舊驗證器需要展開路徑時先依 `.packed.json` 還原。

四批 **16,000檔**保留於 **243個內容物件**及各自的還原manifest；重新盤點約 **8.84 → 7.86 GiB**，減少 **1,046,982,656 bytes**。獨立逐項核對 v33 **20,970筆**的直接檔案、封存來源及封存fixture，原索引摘要不變；最新25d1776的2,706來源／17產物及原117檔副本再次通過。首輪索引核對因逐檔重複解析同一大型manifest而自行中止，退出143、未記通過；新版每份reference只解析一次，完整核對通過。全部來源、成功／失敗結果及還原紀錄保留於 `artifacts/private/disk-cleanup-20261211-v3`。

工具最新版本 **4項測試通過**，包含修改一個還原資料庫不影響另一個、不安全路徑／未知encoding／損壞物件拒絕，以及512MiB限制在建立輸出前生效。最後另清理3個未使用、未追蹤的建置／Vitest快取，減少 **5,169,152 bytes**；WorkBuddy原HEAD及全部既有來源修改保持。容量門檻維持12GiB／8GiB／256MiB／至少10GiB可用，沒有降低限制；配置區塊差額不當成APFS實際釋放量。本次維護不更新正式web／bot，不改變無感切換的驗收結論。

### 第四輪：瀏覽器與歷史演練資料去重

發布範圍 `none`。再處理267棵已結束測試／演練樹，保存31,482檔、8,887目錄的完整還原資訊；全部登記工作樹約7.89→6.87 GiB，配置區塊再減少1,097,416,704 bytes，artifacts約5.73 GiB，快取0。兩批新增產物均低於512 MiB。獨立串流核對全部新封存，原v33的20,970筆證據及seal、固定25d1776的2,706 blobs／17產物、原117檔副本與未提交報名草稿保持。容量回到門檻時實際還原253檔／192目錄，內容與metadata一致、各檔inode獨立，核對後立即退役；工具6項測試通過。詳見[磁碟清理紀錄](project-disk-cleanup-20261211.md)，私人計畫與保全紀錄在`artifacts/private/disk-cleanup-20261211-v4`。

容量檢查曾在可用10.28 GiB時通過；後續整機空間變動，最新9.69 GiB而失敗，專案三項佔用上限仍符合。規範補充其他命名的私人測試樹須明確選取，以及完整回歸另預留估計新增資料與至少1 GiB額外空間。沒有降低10 GiB門檻或清除必要證據、回退包與正式資料；暫不啟動大量建置／長時間回歸。

固定25d1776的完整回歸已在1,552.72秒因`disk-free-budget`停止，退出143、沒有完整Vitest JSON、`fullRegressionPassed:false`；來源保持，log／資源與失敗fixture完整保留。未提交報名恢復草稿的20項局部測試通過，尚未固定來源或完成實際副本逐項對照，不能記作全部驗收或可發布。無推送、合入main或部署，active goal及全部發布阻擋保持。

## 圈子 worker 來源審查

本階段發布範圍 `none`，只更新審查摘要。運行來源仍為 `fa18ded044396ce34ef0761ff0c92c7c678a9c47`；圈子實作變更的整體影響仍按 `both` 驗收。

原 HTTP／browser 檢查失敗源於兩個過期摘要：`apps/api/src/music-circle-task.ts` 與 `packages/contracts/package.json`。實際修改只是匯入既有圈子 subpath、改為 type-only domain root import，以及在隔離 worker 中封裝相同 Zod；演算法、身份驗證、空環境、資源限制與原五秒期限不變。核對原／指定群兩條圈子路由及既有 contract／domain re-export 後更新兩筆摘要，沒有略過來源漂移檢查。

全部 **342** 個來源摘要相符，operation 描述與邊界綁定不變。重新生成後 **HTTP／browser 產物 bytes 不變**；**451 HTTP 契約／227 瀏覽器綁定**檢查通過。`permissionBindingsComplete:false`、`openapiComplete:false` 保持。原失敗 log 與新的來源審查／生成／檢查紀錄均保留於私人一致性目錄。

## 原報名預覽及提交修復

發布範圍 `both`。固定正式來源 `4563395fff44e62e88a6292f73377dd904b68328`、候選運行來源 `fa18ded044396ce34ef0761ff0c92c7c678a9c47`，使用同一 **2026-12-10 11:37:10.315049（Asia/Taipei）** 的117檔清理副本對照33個實際活動／78個帳號。baseline **883觀測／608一致／275偏差**：269個成功preview的token被groupId再雜湊，另6個auth／path拒絕被提前body解析改為400；545個原表投影一致。全部headers及原body bytes比較，未正規化，外部呼叫0，退出1保留。

原網址改用共用retained registrar與不可偽造原群binding；preview保留原token、memberWrite／activity access／body／revision順序。新helper重用原pure registration plans，SQL限定原群，保留原account名稱／排序、報名與退出、audit／通知／bot optional savepoints、原global receipt／signature／UUID與frozen重試承接。新群handler及namespaced token未改。

初步相關 **4檔／51項**全部通過，含切換前preview提交、原收據／重試／結果找回、退出通知、suspended membership不重新加入、global key衝突及required receipt ABORT／IGNORE回滾；原／新群報名回歸同輪執行。兩套型別、451 HTTP／227瀏覽器契約及error compiler通過；343個source pins全部核對，5個原報名邊界描述／依賴更新，完整permission驗收仍未完成。初次型別unused import失敗修正，不改測試期限或斷言。

乾淨候選 `fe6d30aa9bc804c60a8bc32303c242a025021a70` 已核對 **2,703 Git blobs／17 全新原生產物**及固定 Node v22.22.3；只有 API start 產物相較 fa18ded 改變，其餘16份相同。前端未重建，非正式發布包，schema 20 startup guard 保持。

同一副本完整 raw 重驗：preview **883／883**、報名整流程 **225,618／225,618**、合法編輯補驗 **33,477／33,477**，三批合計 **259,978** 觀測、0偏差。整流程含33個活動／78帳號、150人各6個action、報名／候補、同UUID重試、結果GET／重啟、原表與受控bot queue；其中edit輸入150次被原版與候選同樣以INVALID_PAYER拒絕，另外使用合法付款歸屬補驗150次成功編輯。5份frozen收據由本機原版建立後遷移，ended／suspended membership仍可重試，不重做加入；不是正式待辦交接驗收。

獨立串流核對全部comparison／wire、原始SHA／狀態／headers／bytes、source／產物／副本／Node及script／log／report摘要。整流程原report將5個membership isolation觀測算入httpComparisons；另保留獨立更正：**3,253 HTTP／222,360 原表／5 isolation**，總數與0偏差不變。初輪驗證器變數衝突在23,635項後中止、原baseline275偏差及independent首輪metrics標籤拒絕均保留；沒有覆寫為成功或調整產品契約。

完成核對後只透明壓縮16份comparison／wire證據，完整bytes／SHA／mode與路徑不變，配置佔用減少 **141,115,392 bytes**。上一個67007be展開來源已逐檔封存並按需還原；只保留fa18ded與fe6d30a兩份展開候選，共用依賴provider保持。最新預算檢查9.44 GiB／artifacts7.66 GiB／可用12.00 GiB通過。新版完整回歸正在固定fe6d30a archive上執行，不能冒用較早f9949b49的全套結果。

私人紀錄為 `original-activity-registration-preview-fixed-v3-report.json`、`original-activity-registration-flow-fixed-v2-report.json`、`original-activity-registration-edit-fixed-v1-report.json`、`original-activity-registration-independent-v2.json`與metrics correction；來源review及所有失敗log保留。原群本階段對照完成，不代表全部原群操作已驗收，`releaseEligible:false`。

## 原邀請、認領及委託預覽

發布範圍 `both`。候選運行來源 `ffec1718f73ef4b98aa37711f769273287b3a321`；原三個入口 `GET /api/v2/activities/:id/invitations/:token`、`GET /api/v2/activities/:id/claims/preview/:token`、`GET /api/v2/activities/:id/delegation/preview/:token` 改由 retained registrar 明確註冊，使用私有原群 binding。保留原匿名／帳號 scope 投影、token／recipient／issuer 判斷、已完成認領分支、music gate 的先後順序、原帳號稱呼、計算及錯誤 bytes；查詢限定原群，不建立權限、消耗 token 或寫入收據。指定群入口維持自身協定與群 scope。

同一117檔副本、固定正式來源 `4563395fff44e62e88a6292f73377dd904b68328`、相同四份初始狀態，基準候選 fe6d30a 為 **4,920 觀測／3,609 偏差**；修復候選 ffec171 為 **4,920／4,920，0偏差**。其中 **3,612 HTTP／1,308 原表投影**，HTTP 包含3,606 GET、3 HEAD、3 OPTIONS，成功 GET 預覽 **2,480**。原report的successfulPreviews把3次成功HEAD也計入，保留report並另存metrics correction，總觀測與偏差不變。

使用36個實際活動、78個帳號及190筆報名。副本原狀沒有認領／管理交接紀錄，也沒有invited報名，先對照其原狀，再以實際活動／報名稱呼建立本機受控邀請、認領及交接狀態；四份初始DB摘要在基準／修復兩輪完全相同。成功預覽不代表正式授權或待辦交接已驗收。逐項核對全部headers及raw bytes，未正規化，外部呼叫0；每階段與重啟後核對109張原表。

獨立串流核對兩輪全部gzip觀測／raw wire、logical與compressed摘要、來源Git blobs／mode、17份原生產物、117檔副本、固定Node及script／log／report。來源共 **2,705 blobs**；新產物只有API start相較fe6d30a改變，其餘16份相同，前端未重建，非正式發布包。**7檔／86項**原版／多群／原群預覽回歸、兩套型別、**451 HTTP／227 browser**檢查通過，**344 source pins**核對；生成的HTTP／browser檔案bytes不變，permissionBindingsComplete／openapiComplete仍false。

最新候選的唯讀入口metadata為 **222／245**，已註冊入口的bodyLimit／rateLimit／HEAD設定0差異，剩下 **23個legacy check／inspect／retry**。這是入口與設定盤點，不取代功能對照；先前候選的其他階段結果也不能冒用成ffec171的結果。

fe6d30a的完整回歸在原2400秒期限中止，並遇到archive繼承父倉庫prefix而無法擷取固定Python來源；保留timeout與log，不記為完整通過。終止後建立獨立Git config／refs／index，唯讀共用保留objects，核對archive root、空prefix、乾淨來源及兩份固定Python tar摘要。原失敗的 **8檔／243項**在同一fe6d30a來源重新執行全部通過，仍不是最新候選完整回歸。

新一輪完整回歸將從ffec171乾淨archive及獨立Git context執行，保留原測試期限、單worker與停用fsModuleCache，結果未完成前不宣稱通過。私人證據為 `original-activity-token-preview-baseline-v3-report.json`、`original-activity-token-preview-fixed-v3-report.json`、`original-activity-token-preview-independent-v1.json`、metrics correction及options inventory；所有準備失敗與中止紀錄保留。觀測直接串流gzip；舊fa18ded來源逐檔核對2,714檔後封存，配置佔用減少34,242,560 bytes，只保留fe6d30a／ffec171两份展開候選，共用依賴provider保持。

## 原 legacy 請求結果唯讀查詢

發布範圍 `both`，固定候選 `25d17761735cf6907b2b77b7fca298b24e4732cd`。恢復 `POST /api/v2/me/legacy-requests/check`，retained registrar 使用私有原群 binding。保持原 memberWrite 先於 body 解析、原 global request key／signature／completion 投影、非 200 收據、錯誤先後、16 MiB 上限及每分鐘 30 次限制。活動使用原活動資源權限；投票查詢明確限定原群並保留 missing／deleted 錯誤。查詢不建立 membership、provenance、grant，不採用收據或產生投遞；header 不能指定他群。

沿用 **2026-12-10 11:37:10.315049（Asia/Taipei）** 的117檔清理副本與固定正式來源 `4563395fff44e62e88a6292f73377dd904b68328`，78帳號、36活動及4投票。五份相同初始狀態與輸入，baseline ffec171 **6,429觀測／4,685偏差**；修復候選 **6,429／6,429一致，0偏差**，其中4,685完整HTTP／1,744原109表投影。全部 headers／raw body bytes 比較，未正規化；五個階段兩邊DB保持不變，外部呼叫0，候選僅有原群。涵蓋16 MiB拒絕、授權順序、signature衝突、非resource結果、非200收據、suspended membership／成分政策、刪除及重啟。

副本實際 request receipts 為0，其他收據狀態由實際資源及帳號建立於本機，明確標為受控資料，不能當成正式待送／未知結果交接證明。獨立核對兩輪全部 gzip／logical wire、五份初始狀態及輸入、固定Git tree／blobs／mode、17原生產物、副本、Node與script／preload／log／report摘要。初次preload漏帶 `--expose-internals`、單元fixture缺少duration及型別錯誤均保留，修正後重驗。

**2檔／32項**、runtime／rebuild型別、**344 source pins**及**451 HTTP／227 browser**检查通過，生成HTTP／browser bytes不變；permissionBindingsComplete／openapiComplete仍false。乾淨archive **2,706 Git blobs／17新原生產物**核對，相較ffec171只有API start產物變更、其餘16份相同，前端未重建，非正式發布包。

最新 metadata 已實際盤點 **223／245入口，22缺失，已註冊選項0差異**；缺失為11個領域的 inspect／retry。這不是完整功能驗收，先前已驗批次仍須綁定／重驗最新候選。私人證據為 `original-legacy-local-*-v1-report.json`、`original-legacy-local-independent-v1.json`、`original-legacy-local-original-options-v1.json`及`original-legacy-local-native-comparison-v1.json`。

## 尚未完成

22 個 legacy inspect／retry、真實 checkpoint 規則、瀏覽器快取草稿／OAuth／PIN、完整 B01–B15 與投遞交接、最新完整回歸、先前全部已驗批次在最新候選的重新綁定／重驗、實際 web／bot 版本組合、migration／cutover／rollback 含後續寫入，以及最終最新清理副本均須完成。舊219／245、26缺失與222／245、23缺失屬先前候選；最新223／245、22缺失仍只是入口metadata，不是完整功能驗收結果。ffec171完整回歸已因期限中止，不能記為通過或冒用為25d1776結果；固定25d1776完整回歸因磁碟下限中止，尚無完整通過結果；失敗與fixture保持。

目前未推送、合入 main、部署、正式寫入或真 QQ 投遞。schema 20 startup guard、`releaseEligible:false` 與 active goal 保持；磁碟清理完成不代表無感切換已達標。


## 依實際增量恢復驗證

2026-12-11 移除先前自行加入、未依本輪需求訂定的固定 10 GiB 整機門檻與額外 1 GiB 完整回歸預留；累積專案／artifacts／快取上限及单階段 512 MiB 保持。新增維護工具在隔離階段開始／結束自動清除闲置可再生快取，成功即清除暫存、失敗完整保全。第五輪再退役13棵停用資料樹及兩份旧依賴環境，局部回歸後專案6.87→6.76 GiB，減少約111 MiB；16項維護測試及實際332檔還原通過。詳見[清理與預算更正](project-disk-cleanup-20261211.md)。

未提交報名恢復草稿透過新工具執行 `group-original-legacy-registration`、`legacy-registration`、`group-original-activity-registration` 三檔，**70／70項通過**，暫存與log高峰32,362,496 bytes，成功後暫存及快取自動清除。第一次因監測瞬間暫存rename而中止的log／191檔fixture已保留，工具修正後重新完整執行這三檔；不改記首次通過。兩次紀錄為 active checkout 的 `artifacts/private/bounded-stage-sp0etigo/`、`bounded-stage-h2e64lw5/`。

本階段維護及文件發布範圍 `none`，沒有修改或提交報名應用草稿、推送或部署；應用草稿沿用 `both` 評估。70項是局部回歸，不取代相同資料／輸入／時間下的固定正式來源對照；25d1776與更早完整回歸的中止結果保持，尚未取得最新候選完整回歸通過。其餘原群一致性發布阻擋均保持。
