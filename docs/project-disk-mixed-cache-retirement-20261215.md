# 已結束混合暫存的編譯快取退役

發布範圍 `none`。這是本機磁碟維護，不部署 web／bot。

先前失敗暫存同時含 Vitest／tsx 編譯內容與 SQLite、WAL／SHM、未知檔案時，整包保留。現在只選擇已結束且不再被程序引用的 bounded stage，核對實際編譯內容、全部 bytes／SHA、Git 忽略狀態及所有內容物件的引用。編譯物件仍被資料庫、其他非快取 member、未知擁有者或活動來源引用時保留；檢查不完整、身份或 manifest 不一致時停止刪除。

`auto_cleanup.py clean` 自動執行這項逐 member 清理。資料庫與其他非編譯內容、原完整 manifest、原成功／失敗與 log 保持；相鄰 `.compile-retired.json` 記錄所退役 member、來源及結果摘要。退役編譯 bytes 不再本機可還原，重跑固定來源只能重建編譯快取，不能宣稱重現原 bytes 或把原失敗改成成功。

原完整暫存的默认還原會明確拒絕。只讀保留證據時，使用 `python3 -B tools/maintenance/compact_fixture_archives.py restore --reference <相鄰引用> --without-retired-caches`。工具驗證全部保留內容及 metadata、建立獨立可寫檔案，並回傳 `originalCompleteTemporaryRestored:false`。不把省略快取的還原當作原完整暫存；讀取结束即移除本輪展開副本。原驗證器如需要原編譯 bytes，須使用原固定來源重新建置，保留原失敗結果。

執行中的原群報名對照仍使用原固定來源及 helpers，本輪不覆寫它們。只有程序結束及修正檢查通過後，才同步主工作樹的維護工具並清理實際歷史資料。實際回收另以私人閉合索引計入新增 marker、工具與稽核紀錄後核對，不能把候選物件容量當作淨回收。
