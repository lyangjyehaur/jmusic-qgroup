# 本輪容量、用途與實際清理

發布範圍 `none`。5 GiB 是全部本機工作樹的合計上限，不是應用需要的容量。目前約 3.35 GiB、artifacts 約 2.49 GiB；整輪精確 bytes、實際淨差額、文件／Git 及新私人紀錄均計入私人 `artifacts/private/disk-object-purpose-20261213-v1/stage-final-index-v1.json`，不以展開副本刪除量冒稱整輪回收，也不宣稱 APFS 實體區塊的釋放量。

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
