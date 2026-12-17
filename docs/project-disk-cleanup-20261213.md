# 本輪容量、用途與實際清理

發布範圍 `none`。5 GiB 是全部本機工作樹的合計上限，不是應用需要的容量。前階段約 3.35 GiB、artifacts 約 2.49 GiB；該輪精確 bytes、實際淨差額、文件／Git 及新私人紀錄均計入私人 `artifacts/private/disk-object-purpose-20261213-v1/stage-final-index-v1.json`。後續用途核對與清理另見下方及 `artifacts/private/disk-purpose-review-20261213-v2/stage-final-index-v1.json`，不以展開副本刪除量冒稱整輪回收，也不宣稱 APFS 實體區塊的釋放量。

## 大項用途

| 大項 | 已核對依據 | 保留／退役條件 |
| --- | --- | --- |
| 4 個原生 web／bot 包，約 391 MiB | 完整 archive SHA 不同，既存正式 `4563395fff44e62e88a6292f73377dd904b68328` 與必要前版 `c492f3a8958ac8c22317f1187637c6ef98feef5c` 的發布／回退紀錄 | 保留完整原生包，待新的相容回退組合取代才退役；本輪沒有重新連接正式主機 |
| Parser 映像物件，約 118 MiB | 沿用具體既存目前／前版發布與回退引用 | 本輪未重新核對線上 parser 或重播映像，不冒稱重新完成必要性驗收 |
| 共用內容庫，約 1.08 GiB | 混合原群對照、舊測試、來源、圖片及介面資料；已核對封存引用及 tar 成員 manifest | 有有效引用不等於長期必要；未驗證的唯一內容保留，按個別用途核對後退役 |
| 其他結果、來源、圖片與歷史資料 | 部分保留原失敗或仍供未完成對照使用，長期用途未全部證明 | 不因「驗收」「發布」「artifacts」名稱永久保留，也不因日期或目錄名稱整批刪除 |

只有約 509 MiB 有具體既存發布／回退依據。其餘混合歷史資料不能全稱必要，也不能全稱垃圾；本輪沒有把剩餘約 2 GiB 宣稱為程式需求。最新用途盤點、固定版本與來源引用均留在忽略版控的私人目錄。

## 已完成清理

兩個较早的獨立 Git 驗證 checkout 保留完整提交 `fe6d30aa9bc804c60a8bc32303c242a025021a70`、`25d17761735cf6907b2b77b7fca298b24e4732cd`，主 Git 庫以 `refs/qgroup/artifact-sources/<完整 SHA>` 保持可達。核對沒有未提交的程式修改後，使用 Git 實際重建 5,409 個 tracked blobs，另核對每檔 bytes、權限、owner、奈秒 mtime、xattrs、目錄及依賴連結，regular files 為獨立可寫 inode；再退役展開來源。沒有建立來源 tar、複製依賴或轉換正式原生包。

相鄰 `.packed.json` 保留原 metadata manifest、Git 及私人還原工具引用；原 `.rebuild-dist.packed.json` 另逐 byte 保留於私人盤點目錄，維持 runtime 物件的可見引用。舊驗證器讀取原來源路徑前，先依相鄰引用的 `restoreCommand` 還原 checkout，再按其中原 runtime 引用還原，結束立即再退役。兩次獨立還原的 open-file guard 拒絕原樣保留；後續重新核對所有 bytes／metadata、Git 狀態、runtime 物件及嚴格 idle guard 後才清除剩餘展開，不以 guard 失敗宣稱完成清理。

被新盤點取代的 3 份派生物件索引已退役，保留完整原摘要、aggregate 結果與生成腳本。這些是派生 lookup，沒有刪除原應用成功／失敗報告、來源或資料副本 manifest。原索引 payload 本機已不可逐 byte 還原，不冒稱壓縮保全；需要時可由保留的 generator 產生當時現況的新索引。

自動清理現可處理已結束、只含已確認 tsx／Vitest transformed modules 及 stage owner marker 的封存暫存。清理前核對完整物件 bytes／SHA、Git 忽略、程序及 open files，以及全部有效封存／tar manifest 的共用引用；其他資料仍使用的物件保留。只含編譯快取的封存保留原失敗 result、command log、逐檔 manifest 及相鄰退役紀錄，明示原快取 payload 不再本機可還原。包含資料庫、未知檔案或應用輸出的失敗副本不適用，仍可完整還原。

Vitest 的隨機名稱 `*/ssr/<hash>` 與封存 tsx 編譯快取計入快取預算；已退役引用若仍有未移除或共用物件，也按剩餘配置區塊計量。維護測試涵蓋只退役 compiler payload、保留原失敗、保全唯一資料庫、共用 input 物件及還原拒絕的明確原因；全部維護測試結果與原失敗保留於私人 runner。

每階段及結束仍執行 `auto_cleanup.py clean` 與 `check_disk_usage.py --check`。本輪沒有推送、合入 main、部署、正式資料寫入或 QQ 投遞。原群整體一致性驗收仍未完成，`fullOriginalAcceptanceComplete:false`、`releaseEligible:false` 保持。

## 後續用途核對與退役

不能宣稱剩餘歷史產物全都有用，容量檢查通過也不能取代用途核對。4 個現行／必要前版原生包約 391 MiB 保持；其餘混合歷史資料只有部分完成必要性核對，剩餘約 2 GiB 不列為程式執行需求。未證明長期用途的唯一資料明確保留待核對，已證明退役的 payload 主動移除。

- 逐項串流讀取兩個較大的舊工作區封存，核對全部內容物件與完整 tar 摘要，留下 4,878 個成員的壓縮 manifest。內容包含原瀏覽器 trace、成功／失敗報告、不同狀態的資料庫及圖片；沒有因封存名稱或日期整包刪除，長期保留用途仍待逐項核對。
- 兩個較早匯入包合計約 49.7 MiB，雖與既存共用內容重疊，但 `compact_tar_archives.py` 無法重現第一包完整 gzip bytes／SHA。原包及失敗 runner result／log 保留，另一包未進入轉換；沒有把這次失敗算成回收或放寬摘要檢查。全工作樹內容引用檢查未發現新增無引用物件。
- parser `f3941b3ce2ae854129c699a3dd161155619c0f11`／原映像 `sha256:0eb91472b2ef3644b9cd7ea340393a2d31c7efeca93276cf573692cc453f5c82` 已由 12 月 2 日及 12 月 3 日發布紀錄證明超出目前／必要前版組合。逐 byte 重播原包及保留包、核對完整來源與 config 摘要、程序／open-file／Git 忽略及全部共用引用後，退役其 13 個獨有物件，配置區塊合計 26,210,304 bytes；16 個共用物件保持。刪除後再次重播目前 `49b17e49867409a09eac98793c846b69aef2873f` 與回退 `cc21877c2e26526221ad1d60ba9b619d0ebcc8a2` 的保留包，核對通過。沒有重新核對正式主機，也沒有重播實際 parser 業務功能。
- 原 parser 成功／失敗結果、完整來源／映像／tar／config 摘要、manifest 與相鄰退役紀錄保留。舊映像 payload 已無法在本機完整還原，工具明確拒絕還原；這是移除過期 payload，不是壓縮保全，也不宣稱重新建置可取得原映像 bytes。
- 獨立核對 860 個封存引用：708 個有效內容引用均有實體物件，34 個明確退役引用另計，118 個為其他來源／還原格式；沒有缺少有效內容物件。這只核對可見引用與本輪退役，不代表重新驗證全部歷史內容 SHA、必要性或原群功能。

私人 plan／result／獨立核對及整輪最終配置容量留在 `disk-purpose-review-20261213-v2/`，紀錄包含新增稽核資料與 Git 佔用；13 個物件的移除量不能代替整輪淨差額。應用來源沒有修改，無感上線目標仍 active、正式切換門檻仍未完成。


## 再次核對：不能把上限或歷史資料冒稱必要佔用

發布範圍 `none`。5 GiB 是全部本機工作樹的上限，不是應用需要的容量。本階段開始實際配置 3,571,687,424 bytes（3.326 GiB），其中 artifacts 2,652,946,432 bytes（2.471 GiB）；這包含來源工作樹、共用依賴、Git、私人資料與歷史結果。現行／必要前版的 4 個原生包約 391 MiB 有固定版本與回退引用，其餘約 2 GiB 歷史資料的長期必要性仍未全部證明，不能宣稱全都有用。

對最大 1.08 GiB 共用內容庫，已解析 fixture 與 tar 成員 manifest，按實際配置區塊分類：舊 tar 包成員約 326.7 MiB、資料庫副本約 220.4 MiB、圖片／截圖約 202.6 MiB、原群逐項對照約 122.8 MiB、其他結果／manifest／壓縮紀錄約 80.0 MiB、來源／編譯程式／頁面素材約 73.2 MiB、瀏覽器 trace 約 33.6 MiB，其餘約 49.6 MiB。每個物件只分類一次；這是內容分類，不能當作長期保留理由。最初派生分類器漏解析 tar wrapper 的 store，初版及其限制保留，修正後未發現無引用物件；沒有依初版錯誤的無引用清單刪除 payload。

本階段已完成兩項保全清理：

- 3 組原始對照／完整回歸失敗紀錄改為透明壓縮，保留原路徑、所有 readable bytes／SHA、mode、owner、mtime 與 xattrs，保留每組共用 inode，減少配置 7,069,696 bytes。沒有刪除原失敗或把它改成通過。
- 10 組重複的不可變內容物件合併實體儲存，退役獨立 inode 配置 3,670,016 bytes。兩份 helper gzip 的檔頭原本不同，首次嚴格合併失敗，原件與失敗結果保留；後續逐 byte 核對相同 deflate body，另保存每份原 header／trailer／encoded SHA／metadata，實際還原每份完整原 helper gzip 並核對 SHA／mode 後才共用。原 fixture 與 tar 引用及其完整邏輯 bytes／SHA 不變，可寫資料庫及來源沒有以 hard link 共用；fixture restore 仍建立獨立可寫檔案。

額外獨立還原核對發現部分舊 fixture 使用 owner 0，目前帳號無法完成原 owner 還原；沒有正規化 owner 或更改成功條件。一次補充驗證漏估同內容多份備份的展開量，32 MiB runner 因新增超限中止，原失敗仍保留。196 份實際中間檔已按原 bytes 與 metadata 完整還原核對，再退役展開樹；保留完整失敗、原選取 manifest 與中間資料的相鄰 `.packed.json`。後續改為逐檔還原，原 ownership 限制與最終結果另列私人索引，不宣稱整體還原或功能驗收全通過。

私人證據位於 `artifacts/private/disk-purpose-review-20261213-v3/`，包含最初 baseline、逐項 plan、成功／失敗、原 helper encoding 保全、用途分類、實際中間副本保全及最終容量索引。上列兩項配置移除量不能冒稱整輪淨回收；最終差額另計入新增紀錄、manifest、測試產物及 Git。

容量檢查通過不等於清理已完成，也不能證明所有歷史資料必要。原群無感上線目標維持 active，沒有推送、合入 main、正式部署、正式寫入或 QQ 投遞。應用 outbox 交接的未提交改動另按 `both` 評估；同一次相關 5 檔 45 項重驗與 rebuild 型別檢查通過，先前失敗保持，但尚未使用完整固定正式執行版本完成全部原群對照，不能用這些結果取代發布門檻。

逐檔補充核對的最終結果：213 份原引用摘要保持不變，1,993 份邏輯檔案實際還原並核對原內容／metadata，6 份 exact tar 重播核對完整原 archive SHA／bytes；2 份引用各有 1 個 owner 0 成員無法在目前帳號還原。該輪 runner 保持失敗（非容量中止，實測高峰 3,891,200 bytes），不宣稱全 metadata 還原通過；所有展開成員已移除，原失敗與阻擋原因留在私人索引。

## 大型結果再次縮小與必要性邊界

發布範圍 `none`。重新盤點全部 15 個本機工作樹後，開始約 3.32 GiB、artifacts 約 2.46 GiB；5 GiB 仍是合計上限，不能說應用需要 5 GiB，更不能說全部历史產物已證明必要。4 個固定現行／必要前版原生包約 391 MiB 有具體發布／回退引用，parser 另沿用既存保留組合。約 1.08 GiB 共用內容庫包含舊封存、資料庫、圖片、對照及原成功／失敗紀錄；存在封存引用只證明可追溯，不等於長期必要。

本階段逐項選取 12 份已完成、未使用且 Git 忽略的原群對照 `observations.jsonl.gz`。以 `compact_result_archives.py` 保留完整原 gzip bytes，而不是解壓後重新生成一份不同 gzip；另保留原 SHA、mode、owner、奈秒 mtime 與 xattrs。每份來源經程序、open-file 與 Git 核對，實際獨立還原及核對後才退役原檔。12 份原配置約 138.50 MiB，保留的 XZ payload 約 68.17 MiB；原 `.json` 結果／來源／資料索引逐份摘要保持，原失敗與差異沒有刪除或改記為通過。

相鄰 `.packed.json` 記錄具体用途、完整原檔 metadata、payload 摘要與 `restoreCommand`。舊驗證器讀取原 `observations.jsonl.gz` 前，先執行相鄰還原指令；驗證結束以同工具的 `retire --reference <相鄰引用>` 再退役。還原建立獨立可寫 inode，不共用可寫資料庫。工具拒絕來源、依賴、資料庫、原生／必要回退包、追蹤檔、連結、使用中的結果、變動後的結果及無收益轉換；已存在的檔案或共用物件不得覆寫。這項工具只按明確選取處理單檔，沒有宣稱任意應用或歷史驗證器已自動攔截還原。

首輪壓縮探查與原件核對通過；維護工具完整測試與新增工具檢查包含損壞、容量無收益、ownership 拒絕、使用中／追蹤／連結檔案、私人來源 checkout／依賴內的 JSON、原 gzip bytes／metadata、不同 metadata 的獨立還原及原結果變動保護。其後用最終工具來源再次獨立還原全部 12 份原檔，原結果索引均保持，展開副本立即退役；最終測試數量及結果記錄於私人索引。新格式物件、私人 plan／原成功與失敗／還原 manifest／runner log、文件及 Git 均納入本輪淨容量；不以約 70.33 MiB 的 payload 差額冒称整輪回收。

私人紀錄在 `artifacts/private/disk-necessity-review-20261213-v4/`，包含開始與最終配置容量、全部工作樹狀態、逐檔計畫、探查、實際壓縮與獨立還原結果，以及有界 runner 引用。另初步核對 70 份來源封存：13 份 manifest 的完整 tar 摘要與保留 Git 提交的 `git archive` 相同；其餘未證明相同，這次没有轉換或刪除來源物件，不把初步候選盤點當作來源退役驗收。較早失敗的封存／owner 還原與完整應用回歸結果仍保留。

本輪容量檢查通過不代表其餘約 2 GiB 歷史資料長期不可少，也不代表原群功能驗收完成。應用、正式資料、依賴提供目錄與必要原生版本包未修改；未推送、合入 main、部署或 QQ 投遞。原群無感上線目標保持 active，最新固定正式 bot 對照仍有未解決差異，發布門檻保持阻擋。

補充來源 checkout／依賴保護時，首輪測試發現私人目錄根路徑被錯判為上層 Git checkout；該失敗 runner 原樣保留。修正邊界後重驗，實際結果檔沒有受此錯誤影響；此失敗不改記成壓縮或原群功能失敗，也不藉刪除失敗紀錄取得通過。
