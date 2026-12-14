# 原群無感候選：2026-12-14 進度

發布範圍 `both`（web API／frontend、bot 共用資料與公開排行）。本文件記錄本機候選工作，沒有推送、合入 main、部署、正式資料寫入或真實 QQ 投遞。正式切換仍受[原群一致性驗收](multi-group-single-group-parity.md)阻擋。

已把最新 main 的面板拉黑及公開可見性行為整合至多群候選。2026-12-14 13:26:09 唯讀核對的正式基準為 `658f448db47a5e22fcca4b48e16dda5d754e37b2`，使用單群 schema20。舊多群草稿也使用20，會發生版本碰撞；候選改用 schema21，單群19／20可經已審核的離線遷移進入21。拉黑／歷史表保持全域，原表內容、rowid、登入狀態、不確定投遞及 SQLite INTEGER 序號須精確保全，不啟動群 runtime。

本輪逐項對照找到並修正原入口偏差：原分房摘要加入 group ID 會令舊試算失效；原 `/api/v2/music/rooms/source` 與 calculate 現在透過私有原群請求／來源綁定使用完整原摘要及原姓名投影，計算前後使用相同算法。明確群入口仍使用含群 ID 的摘要及自己的資料。公開搜尋與成分／同好／趨勢／找搭子／bot 排行套用正式拉黑可見性；資料、擁有者及管理核對保留。

原找搭子管理摘要也曾因加入 group_id 改變。共用原管理 registrar 現在由私有原群資料 adapter 提供原完整 row／摘要，保留原管理員及仍有效的救援憑證、驗證顺序、預寫備份、auth 回執與重試；群資料查詢、刪除及紀錄均限定不可變原群。明確群管理入口繼續使用群權限及群摘要。

另修正 SQLite 序號遷移：sqlite_sequence 沒有 INTEGER affinity，JavaScript number 綁定會把原 INTEGER 改為 REAL，並可能捨入大序號。遷移以 safeIntegers 精確保全原 storage type 與值，新增超過 2^53 的案例，不正規化或略過序號／rowid 斷言。

已完成一組六檔36案例隔離單元對照，涵蓋單群20→群21、拉黑／解除、原分房完整摘要與工作結果、明確群隔離及原找搭子管理讀取。rebuild／runtime 型別、452 個 HTTP 契約與227組瀏覽器綁定核對通過；HTTP 邊界逐檔審核保留完整來源 pins，`permissionBindingsComplete:false`。這些不是最新正式資料副本與固定正式產物的全部操作驗收。後續25檔303案例專項回歸也通過，包含實際遷移CLI、備份／恢復、bot outbox、原分房與管理員／救援刪除回執及重試；驗證高峰新增134,008,832 bytes，成功暫存已自動清除。完整回歸的來源與最終結果見下方本日補充；各歷史來源結果不冒用。私人結果為 artifacts/private/bounded-stage-dd27wgn9/result.json，原log保持。

原失敗均保留：本輪的原分房摘要、搜尋可見性、序號 storage type、管理摘要及新增測試的查詢回顯斷言／組合案例逾時沒有改寫成通過。組合房間案例拆為每個情境獨立測試，保留原5秒 timeout、全部情境與完整 body 比對。原歷史400檔／6511案例回歸仍為6509 PASS／2 FAIL，舊 PASS不能冒用為本輪候選。

尚未完成：同一最新副本與固定658正式 API／frontend／bot的全部原操作對照、帳號瀏覽器操作與其他草稿、新PWA更新／離線／profile restart、正式在途授權及投遞交接、完整B01–B15／通知／回呼、正式版本組合與新寫入回退。任一未知或偏差都阻擋正式切換，`releaseEligible:false` 保持。

容量保留必要性見[容量複核](project-disk-necessity-20261213-current.md)。5 GiB是上限，歷史產物全部必要性未證明；失敗及唯一未完成對照證據需保全，可重建／重複／已退役 payload須主動清理，不永久保留展開副本。


## 14:10 最新副本與固定 c7 對照

固定候選 `c7ffffd4b7be910f2ce104ac0f590ecffd3a5cf9` 對照正式 `658f448db47a5e22fcca4b48e16dda5d754e37b2`。同一最新清理副本擷取於 **2026-12-14 14:10:29.533（Asia/Taipei）**，41活動／220報名／86帳號；124檔全部bytes、metadata與獨立inode實際還原核對後退役。正式憑證清除、通知及外部投遞停用，未連接正式寫入端。

- 原32個瀏覽器入口完整可見controls／labels／values／states／links及實際下載PNG bytes一致，獨立重核對通過。只允許兩段精確固定裝飾footer文案移除；React自產radio name以完整群成員核對、blob handle以實際下載bytes核對，raw全部保留。私人主工作目錄 `bounded-stage-s99jvly_`，獨立 `bounded-stage-d5zwicfa`。
- 原瀏覽器時間投票草稿四檢查點：關閉／重開、review、edit／save及第二分頁。完整IDB drafts／versions／epochs、keys／raw／UUID／revision／scope及local／sessionStorage一致，獨立重核對通過。使用同一原browser storage與受控同一時間／UUID entropy；SW停用。主工作目錄 `bounded-stage-lpu6826j`、獨立 `bounded-stage-vyg2yvb9`。
- 實際舊PWA frontend＋原root SW，分別連原API與候選API，四檢查點一致；確認兩個context確由原worker控制、原cache build與storage保持。主工作目錄 `bounded-stage-i_fw7sup`、獨立 `bounded-stage-lzyvgnby`。**沒有使用候選frontend，不能算新版PWA更新或離線验收。**
- PIN／QQ在途21情境、帳號QQ15情境合計36情境／44,092完整HTTP及111原表比較無差異。是本機受控授權，不是正式pending憑證交接；成功結果僅存摘要，runtime確有完整比較，不能宣稱可獨立重算全部payload。候選工作樹 `bounded-stage-z3olvmfk`／`bounded-stage-59dscv0i`，逐行digest與scenario binding核對 `bounded-stage-0lqskm50`。
- server草稿／未知結果6情境、4,138比較無差異；完整成功內容保全，獨立全部內容與SHA重算通過。候選工作樹 `bounded-stage-3g19gsdd`／`bounded-stage-db4rxxjz`。原gzip包括外包裝與metadata已精確XZ保全及實際還原，讀取前依相鄰 `.packed.json` 還原，结束再次退役。

2026-12-14 **15:13:51（Asia/Taipei）** 正式唯讀核對web／bot均仍為658；实际exe／cwd、current symlink、PID與manifest、HTTP frontend及原PWA build保持。初版核對器誤加release目錄布局假設的失敗保留，按此前已核對的實際布局重驗通過，沒有正式服務異常或正式寫入。

## 完整回歸失敗與修正專項

c7完整serial回歸於15:15結束：**405檔／6,541案例；6,531 PASS／10 FAIL／0 pending**，不是完整通過。原完整JSON、log與失敗暫存保持；全部2,806 Git blobs／mode、HEAD與乾淨來源在結束後核對。私人候選 `bounded-stage-wgy0gp1z`，原JSON SHA `6116f0b42ebf44ab8ebda5fbc2c9c275da0004249973f0c08b29f488badc4f2b`，高峰新增205,443,072 bytes，未超320MiB預算。

10失敗包含Node原生HTTP Date差1秒、原單群schema19／群20的過時預期、最新PanelAccessBoundary要求的page-session／React Query mock exports、480px直寫斷點，以及原Python閉帳與完整rebase組合流程超過原5秒。沒有刪除原比較欄位或提高timeout。初始／restart两邊於header產生時使用同一固定Date，保持完整headers；schema明確驗20／21並新增「有群表卻宣稱單群20」拒絕；補實際Boundary所需mock，不mock掉Boundary；480px移入共同命名map，保留精確480px效果。

閉帳每個actor的原完整protocol與全部斷言保留，分三個順序階段：原Python closure／第一投影、混合還原修復、重複投影／獨立Python逐行及storage type oracle。原5秒期限保持；前階段未通過会阻擋全部後續階段，fixture保留到該檔結束後清除，不讓失敗的generator提前結束冒稱後續通過。

修正後原7個失敗檔合計 **77項全部通過**，私人 `bounded-stage-4mjk3khv`及 `original-regression-fixes-20261214-v1/tracked-targeted-v1.json`；修正草稿專項68項另保留，不與這77項相加當全套。第一輪runner的PATH漏帶/usr/sbin，cleanup明確記錄找不到lsof；測試本身通過，後續用完整PATH補做清理與型別／契約核對。新來源完整回歸仍須重跑，舊c7結果不改記成功。此次執行來源變更僅frontend命名斷點，範圍 `web`（frontend）；測試／文件範圍 `none`，整體多群候選仍按 `both`。

兩套型別、452 HTTP契約、227瀏覽器綁定與diff核對全部通過，私人 `bounded-stage-rlh_74l2/validation-result.json`。HTTP來源保護仍明確 `permissionBindingsComplete:false`，不能將契約通過當成所有權限／業務完成。後續固定提交後，以該完整SHA乾淨archive建置新前端及重新執行完整serial回歸；c7前端包不冒用為新版本。
