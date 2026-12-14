# 原群無感候選：2026-12-14 進度

發布範圍 `both`（web API／frontend、bot 共用資料與公開排行）。本文件記錄本機候選工作，沒有推送、合入 main、部署、正式資料寫入或真實 QQ 投遞。正式切換仍受[原群一致性驗收](multi-group-single-group-parity.md)阻擋。

已把最新 main 的面板拉黑及公開可見性行為整合至多群候選。2026-12-14 13:26:09 唯讀核對的正式基準為 `658f448db47a5e22fcca4b48e16dda5d754e37b2`，使用單群 schema20。舊多群草稿也使用20，會發生版本碰撞；候選改用 schema21，單群19／20可經已審核的離線遷移進入21。拉黑／歷史表保持全域，原表內容、rowid、登入狀態、不確定投遞及 SQLite INTEGER 序號須精確保全，不啟動群 runtime。

本輪逐項對照找到並修正原入口偏差：原分房摘要加入 group ID 會令舊試算失效；原 `/api/v2/music/rooms/source` 與 calculate 現在透過私有原群請求／來源綁定使用完整原摘要及原姓名投影，計算前後使用相同算法。明確群入口仍使用含群 ID 的摘要及自己的資料。公開搜尋與成分／同好／趨勢／找搭子／bot 排行套用正式拉黑可見性；資料、擁有者及管理核對保留。

原找搭子管理摘要也曾因加入 group_id 改變。共用原管理 registrar 現在由私有原群資料 adapter 提供原完整 row／摘要，保留原管理員及仍有效的救援憑證、驗證顺序、預寫備份、auth 回執與重試；群資料查詢、刪除及紀錄均限定不可變原群。明確群管理入口繼續使用群權限及群摘要。

另修正 SQLite 序號遷移：sqlite_sequence 沒有 INTEGER affinity，JavaScript number 綁定會把原 INTEGER 改為 REAL，並可能捨入大序號。遷移以 safeIntegers 精確保全原 storage type 與值，新增超過 2^53 的案例，不正規化或略過序號／rowid 斷言。

已完成一組六檔36案例隔離單元對照，涵蓋單群20→群21、拉黑／解除、原分房完整摘要與工作結果、明確群隔離及原找搭子管理讀取。rebuild／runtime 型別、452 個 HTTP 契約與227組瀏覽器綁定核對通過；HTTP 邊界逐檔審核保留完整來源 pins，`permissionBindingsComplete:false`。這些不是最新正式資料副本與固定正式產物的全部操作驗收。後續25檔303案例專項回歸也通過，包含實際遷移CLI、備份／恢復、bot outbox、原分房與管理員／救援刪除回執及重試；驗證高峰新增134,008,832 bytes，成功暫存已自動清除。完整回歸仍須以新固定提交執行。私人結果為 artifacts/private/bounded-stage-dd27wgn9/result.json，原log保持。

原失敗均保留：本輪的原分房摘要、搜尋可見性、序號 storage type、管理摘要及新增測試的查詢回顯斷言／組合案例逾時沒有改寫成通過。組合房間案例拆為每個情境獨立測試，保留原5秒 timeout、全部情境與完整 body 比對。原歷史400檔／6511案例回歸仍為6509 PASS／2 FAIL，舊 PASS不能冒用為本輪候選。

尚未完成：最新一致性清理資料副本→21、固定658正式 API／frontend／bot逐項對照、browser／PWA／草稿與既有登入／PIN／QQ授權、B01–B15／通知／回呼及待送／重試／不確定投遞、正式版本組合與新寫入回退。任一未知或偏差都阻擋正式切換，`releaseEligible:false` 保持。

容量保留必要性見[容量複核](project-disk-necessity-20261213-current.md)。5 GiB是上限，歷史產物全部必要性未證明；失敗及唯一未完成對照證據需保全，可重建／重複／已退役 payload須主動清理，不永久保留展開副本。
