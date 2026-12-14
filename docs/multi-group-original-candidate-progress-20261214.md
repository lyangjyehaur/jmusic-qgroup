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

## 固定995新前端、PWA與目前原生bot對照

固定候選 `995a48e3a3d35bdbddf28da189ba0f21b7bc670c` 的乾淨Git archive新前端建置通過，產物SHA `f8060ddeb4e5531979c27d0707b31ad4cfe0463db0e3dbe059b912e4bf91f43e`，PWA build `4169df2af846a2264d7eb88fbeda6a74eddd5c793219dea8af2bae856aae57b7`。沿用同一14:10:29.533清理副本、固定正式658 API／frontend與原資料，32個瀏覽器入口及時間投票草稿4檢查點重驗無差異，全部原controls／labels／values／states／links、PNG bytes、完整IDB與local/sessionStorage保持；各自獨立重核對通過。私人主工作目錄 `bounded-stage-xp9_ng_o`、`bounded-stage-t2a68i50`、`bounded-stage-s1bxfphw`，獨立 `bounded-stage-ffh9ni88`／`bounded-stage-2_hvj0g6` 位於主工作目錄。來源、前端及資料展開副本已實際還原後退役，原658相關包不冒用為候選新包。

實際安裝正式原worker→等待候選worker→明確啟用、保留原編輯分頁與草稿、離線舊asset完整bytes、離線API、恢復online、全部分頁確認新build後才刪舊cache，以及真正關閉／重開同一Chrome profile，共9檢查點／31完整API headers＋body對無差異。原build `828453f6463f0939564283cb13fb033efcceb11d106ca9c8bc6136a65a5d2bc0` 與上述候選build均按原包核對；全部IDB／cookie／local/sessionStorage、API對及原assetbytes獨立重算通過。主工作目錄 `bounded-stage-71uwwxmn`，獨立 `bounded-stage-nf90t8k7`，獨立結果SHA `f614b5e48be5e8ae0fe717b4a44eb21000e060f49d7e6ed4c4322f44bb74147f`。第一輪比較器累積不同API流量導致限流header差，以及第二輪Playwright routing停用cache造成離線asset失敗，原失敗保持；後續使用相同隔離CSP及實際API鏡像逐次比較，不改產品worker或放寬原headers／storage斷言。Chrome profile已清除。**僅一個副本帳號、一種時間投票草稿；不是全部帳號／草稿或正式pending憑證驗收。**

2026-12-14 16:03:15正式唯讀擷取目前658原生bot的實際outbox／transport兩個模組，按完整manifest、固定Node、exe／cwd、PID與runtime manifest核對保持，只保留約434KiB所需模組，沒有再下載完整原生包。以其實際固定編譯模組對照995，在受控synthetic intents下29情境／69步、7,659組原111表、28,581 scalar及完整API calls無差異。原schema20與候選21另明確核對，原5秒期限保持。候選 `bounded-stage-t7ibpyum` 的完整原內容SHA `2d99f40a626769b040abafb3d15e77d20d1cf184ab0def4ac406ef063a748b09`；主工作目錄 `bounded-stage-x77dzo_1` 獨立重算全部69步及58個最終SQLite的完整性／schema／原欄位與rowid投影通過。60檔完整bytes及mode／owner／奈秒時間／xattrs實際獨立還原後退役，原結果與 `.packed.json` 保持。**不是最新實際副本、全部B01–B15、真QQ或Linux正式投遞交接。**

## 16:38完整回歸與回退fixture專項

995固定來源serial完整回歸於 **2026-12-14 16:38:53（Asia/Taipei）** 結束：**405檔／6,546項，6,543 PASS／3 FAIL／0 pending**。原timeout與全部斷言保持；開始／結束核對全部2,806 Git blobs、mode、HEAD及乾淨工作目錄，來源不變。原JSON SHA `7cdf4ffe2f39935a783c95588c9aab5918003d8d699ca10ff32d3f03bc13776c`，候選 `bounded-stage-xuhfbk3l` 保存原結果／log及569檔失敗暫存的還原引用。高峰新增198,488,064 bytes，低於320MiB階段預算，失敗沒有刪除或改記成功。

3失敗均為 `rollback-bot-restore.test.ts` 的symlink／replaced file／manifest pin案例超過原5秒。來源凍結結束後，fixture原16次Python逐檔設定時間改為一次批次，全部原檔bytes／600權限與每個奈秒mtime明確核對；實際產品restore時間helper／fencing與全部原案例斷言保持。修正整檔 **46／46通過**，rebuild及runtime兩套型別與diff核對通過，候選 `bounded-stage-vtwd07xy/validation-result.json`。本次僅測試／文件改動，發布範圍 `none`；995的API／frontend／bot產品來源與原證據不變，995產物仍按995標識，不冒用為後續提交產物。後續完整回歸仍須在新乾淨固定提交重新執行，不能用46項專項把995全套改記成功。

尚未完成的全部帳號瀏覽器／其他草稿、全部最新副本原操作、完整B01–B15及實際版本組合、正式在途授權與待送／重試／不確定投遞交接、後續寫入回退仍阻擋切換，`releaseEligible:false` 保持。容量控制與功能證據分開：退役舊456兩份完整原生payload，保留原manifest／成功／失敗及所需固定模組；重複不可變物件逐byte／SHA／mode及引用核對後去重。歷史內容全部長期必要性仍未證明，不以低於5GiB上限為保留理由。

## 新固定來源的盤點中止與專屬空目錄計量

本機測試／文件提交 `ae69889e271b8e51f7836db7f45cf22304a11497` 的兩次完整回歸，分別於16:47及17:05在 `import-snapshot.test.ts` 刻意000的空目錄中止。原根stage／temporary的nonce及inode身份保持；当時不能讀取該目錄，nested盤點不完整，原結果均為中止，沒有完整JSON或全套成功。原結果／log及全部展開資料17,113,088／19,464,192 bytes保留在原inode，程序停止後只按原test finally恢復该空目錄0700，再原子搬回原stage。因原000下xattrs未能讀取，不冒稱全部原metadata已獨立壓縮保全，原展開現場保持。候選 `bounded-stage-vxw7o61m`／`bounded-stage-vkgvfds5` 的相鄰relocation紀錄保存原mode／mtime、用途及退役條件。

修正僅測試／容量維護，發布範圍 `none`，產品import/API/frontend/bot來源保持995。runner預先建立專屬空目錄、保留自己的唯讀directory descriptor；原匯入测试仍在原source／destination同一父目錄下將該目錄設為000，保留四種UTF-8拒絕與原成功assert、全部原5秒期限及finally。nested盤點、實際配置區塊計量與預算檢查僅在原device／inode／uid、mode及descriptor即時列出的空內容完全符合時完成。未知、替換、symlink、非空、其他權限仍拒絕，沒有一律忽略EACCES；程序結束後才恢復该原inode0700以保全／清理。APFS已刪除但仍開啟的directory可能有正link count，因此以實際F_GETPATH與空內容辨別删除／移動，兩者分別測試，不假報刪除。

第一輪75項維護測試及原匯入整檔99項、兩套型別與diff全通過，私人 `bounded-stage-etotpi4n/validation-result.json`。原74項前置結果包含1項APFS link-count假設失敗，`bounded-stage-xzikwld8` 保持，後續依實際kernel path修正並重驗。另補一項真000目錄下的全專案／artifacts實際區塊整合檢查，來源固定後再完整回歸，不能用專項把較早中止或995三失敗改記成功。[容量規則](../AGENTS.md)同步明示此descriptor限定與未知目錄拒絕，沒有放寬5GiB／3GiB／128MiB或階段512MiB上限。
