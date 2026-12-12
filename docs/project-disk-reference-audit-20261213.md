# 磁碟用途與還原引用複核：2026-12-13

發布範圍 `none`。5 GiB 是全專案及所有本機工作樹的上限，並非應用需求；「驗收／發布」名稱、完整摘要或還原引用，都不能單獨證明長期保留用途。本輪沒有推送、部署、正式資料寫入或 QQ 投遞。

## 實測與保留依據

開始實測全專案 3.44 GiB、artifacts 2.59 GiB、快取 0；清理與新增驗證記錄後約 3.40 GiB、2.55 GiB、0。按全部登記工作樹的配置檔案區塊計量，各預算分別對共用 inode 去重，不宣稱 APFS 實際物理回收量。最後 bytes、淨差額及文件／Git 新增量見主目錄私人 `artifacts/private/disk-reference-audit-20261213-v1/stage-final-index.json`。

| 保留大項 | 目前能支持的用途 | 還原／退役條件 |
| --- | --- | --- |
| 4 份原生 web／bot 包，390.80 MiB | 既存發布紀錄對應 `4563395fff44e62e88a6292f73377dd904b68328` 與前一版 `c492f3a8958ac8c22317f1187637c6ef98feef5c`；本輪全部原 archive SHA 與先前逐檔 manifest 驗證一致 | 保留原生完整包；有新的已驗證回退組合取代後才退役。本輪未重新查核線上 exe／cwd 或版本 |
| Parser 映像物件，約 118 MiB | 沿用既存目前／前一版發布和回退依據 | 保留 4 個引用與相鄰來源摘要；本輪沒有重新重播映像或核對線上版本 |
| 共用內容庫，約 1.08 GiB | 混合目前及歷史原群對照、副本、來源和介面資料；並非全部已證明長期必要 | 按相鄰 `.packed.json` 還原；核對所有有效引用後才可退役物件。不能把內容庫名稱當用途 |
| 其他歷史來源、結果／log、資料包、圖片與參考資料 | 部分仍支援未完成對照或保留原失敗，長期必要性未全部證明 | 保留唯一未驗證內容與原結果；已完成、重複或可重建的展開副本應立即退役 |

只有約 509 MiB 有具體既存發布／回退依據；其餘約 2.05 GiB 的 artifacts 不全是程式執行需求，亦未全部證明長期必要。這是用途核對的實際限制，不能以「資料都有 SHA」改稱全部有用。

## 還原引用盤點

首次掃描全部工作樹 45,591 個文字／壓縮記錄，28,237 個內容物件沒有孤立候選。另按真正的 `.packed.json` 和完整 SHA 固定的 tar manifest 建立圖；清理副本後再掃描 820 個引用、28,245 個物件，manifest 摘要與物件存在性均無缺失。這項核對不等於重新驗證所有內容物件 bytes，也不代表每個引用仍有長期用途。

第一份圖的 `packedReferences` 統計欄位因區域變數覆用而錯誤記為 0，物件邊與缺失判斷未受影響；保留原摘要結果，修正後另產生 v2，不改寫原 run。兩份派生中間索引完成用途核對後退役，保留完整摘要、aggregate 結果、生成方法和修正後的現況圖。原中間索引 payload 本機已不可逐 byte 還原；它們不是原應用測試結果或來源／資料副本 manifest。

最大的兩個舊封存包 `domain-familiarity-ignored.tar.gz`、`unified-rebuild-ignored.tar.gz` 以串流讀取，分別含 4,145／733 個成員、約 221／95 MiB 解壓內容，混有歷史 SQLite、瀏覽器 trace、前端來源及原成功／失敗記錄，不能整包當可再生快取刪除。仍按個別成員用途追溯，沒有因舊日期而移除唯一資料。

## 已完成清理與獨立核對

8 棵已結束的 participant 測試副本、共 48 個檔案，以既有 `compact_fixture_archives.py` 保留完整內容、mode、owner、奈秒 mtime、xattrs 和目錄 metadata。全部實際還原，核對每檔 bytes／metadata 及獨立可寫 inode，再退役展開副本；相鄰引用可按需還原。4 個 runner 的原成功／失敗結果及 command log SHA 不變，沒有把失敗改記通過。此子階段連新物件及記錄實測淨減 44,060,672 bytes，不能直接當成整輪淨回收。

獨立再次核對 8 個引用、48 檔相關物件、原結果／log 與 4 份必要原生 archive SHA。來源 checkout、固定依賴 provider、正式資料／憑證和原回退包未納入清理。完整計畫、原失敗、實際還原及必要退役記錄均留在私人目錄。

另有尚未提交的財務恢復實作：修正測試 fixture 後 45 項相關測試通過，原兩輪失敗保留；這不是固定正式版對照完成。詳見[財務恢復前置進度](multi-group-original-financial-progress-20261213.md)。原群完整驗收、固定版本組合、schema 20 startup、bot 投遞交接與切換／回退門檻仍未全部通過，`fullOriginalAcceptanceComplete:false`、`releaseEligible:false` 保持。

## 財務／結算階段追加複核

5 多 GiB 不是現在的容量，也不能把原 artifacts 全部稱為有用。4 份原生包沿用具體目前／前一版發布與回退依據；本階段 04:27:45 正式 web／bot 各 8,442 個 manifest 檔案、來源／固定 Node／current／程序 exe／cwd 再次唯讀核對，仍為固定 4563395／schema19。Parser 的約 118 MiB 仍沿用原保留依據，這次沒有重新查核；其他歷史來源、圖片、副本及成功／失敗記錄的長期用途未全部證明，不把約 2.05 GiB 混合歷史資料稱為程式需求。

沒有發現已有 `.packed.json` 但仍展開的目錄可直接退役。38 份舊文字記錄透明壓縮後，獨立再次核對原 bytes／SHA／mode／owner／奈秒 mtime／xattrs 全部保持；最初一次 metadata guard 失敗保留，未改寫原測試結果。另 3 份新財務來源／副本 manifest 以同樣方式壓縮。檔案配置減量不是整輪淨回收量，新增證據、內容物件、索引、文件和 Git 均須計入。

候選 `949943b24a2a30003db5b79e67ace8003d9a7420` 的最新副本指定對照完成 25,622／0 偏差，原失敗保持。來源／runtime 2,778 檔實際還原核對 bytes／SHA、檔案與目錄權限、links 及獨立可寫 inode；snapshot 118 檔另核對完整 owner／奈秒 mtime／xattrs 等 metadata，兩者完成後立即再退役；固定來源提交另以 `refs/qgroup/artifact-sources/<完整 SHA>` 保持可達。沒有留下整份來源、資料或依賴的新常駐展開。成功及失敗觀測、manifest、原包摘要與還原引用保留，見[本階段證據及限制](multi-group-original-financial-progress-20261213.md)。

再掃描 832 個固定引用、28,276 個內容物件，manifest pins／物件存在性無缺失，沒有孤立候選。這不代表重驗全部物件 bytes，也不代表全部引用仍有長期用途。最後全專案／全部工作樹實測、相對前階段的實際淨差額及新紀錄／Git 增量，記於主目錄私人 `artifacts/private/disk-usefulness-followup-20261213-v1/stage-final-index.json`；若整輪淨增必須明示，不以來源展開移除量冒稱回收。所有快取預算與 5／3 GiB 累積上限保持。
