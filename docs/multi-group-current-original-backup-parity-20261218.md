# 原群備份與還原續驗（2026-12-18）

本輪修正混合備份目錄的序號重置，產品來源 `6112948779716cf3863c19acb706efe445bcb35f`，發布範圍 `both`：備份與離線還原的共同順序會影響 checkpoint 選擇，未縮小為單邊發布。驗證與文件範圍 `none`。未推送、合入 main、部署、重啟正式服務或真實 QQ 投遞。P6 仍進行中，P7 尚未開始，`releaseEligible:false`。

## 固定資料與來源

正式 API 固定為 `8931990f72714353c3c3a30d6a4fa91dc0f57db7`；沿用 2026-12-17 23:33:55–56（Asia/Taipei）唯讀擷取並清理的同一副本，89 帳號、48 活動、254 報名、109 成分，DB SHA `d6f5b953961410afa8be26807aafbf66c3dc269121f7b03e9af570a4f95f216b`。本輪沒有重新擷取或核對正式實際版本，不把本機版本當成線上版本。

資料副本原先不含實體圖片；按 DB 引用從既有保全物件取回 5 張支付圖片及 116 張海報，逐項核對原 size／SHA，以完全相同 bytes 落地，沒有替換假圖。正式憑證及待送工作保持清除、外部投遞停用。

真實副本矩陣固定於修正前 `ff824654de98cea9d3e9bf3c898733ecc6129808`，不能合稱 `6112948` 已完成最新副本全驗收。兩邊應用及補充工具從固定 Git blobs 編譯，來源及 Node 摘要、既有副本引用和原失敗保持。正式來源的 `REBUILD_SCHEMA_VERSION` 是 **21**；原實跑新增備份回應也為 21，不沿用較早 schema 20 的推測。

## 本輪具體結果

| 操作 | 結果與限制 | 固定來源 |
| --- | --- | --- |
| 持久 native 歷史讀取 | 9 比較、0 偏差：管理 session、成功列表／歷史下載／live 匯出、missing、HEAD、拒絕、原表及 archive bytes／mode。整批隨後中止，不改記整批通過。 | ff82465 |
| 普通離線還原 | 11 版本讀取／原表比較零偏差；候選實際產生持久檔案並重新開啟 DB，完整性／FK、manifest 每檔摘要、撤銷授權、recovery-required 阻擋狀態及來源 archive 不變均核對。 | ff82465 |
| 較新刪除紀錄重播 | 11 比較零偏差及同樣落地檢查；已簽署、尚未套用的群刪除意圖在候選 restore 中實際重播，指定成分已刪除。 | ff82465 |
| 第二群還原保全 | 11 比較零偏差及同樣落地檢查；第二群 membership 與原 checkpoint 保持。這是指定保全範圍，不代表全部跨群業務完成。 | ff82465 |
| 新增備份 | 11 比較中 1 偏差：成功下載、原表及舊 archive 保持，但列表把新備份 schema 從原 21 改為候選 22；本輪 raw HTTP 的 size 相同，不能把早前 size 推測寫成實跑偏差。仍阻擋切換。 | ff82465 |
| 序號延續 | 原程式排除 native records 分配 sequence，實際 1／2、1／3 的兩個新回歸失敗已保留。修正使用共同目錄全部合法 manifest 的最大 sequence，原列表／reader 的群範圍保持，兩個新案例及三檔完整 **80／80**、rebuild／runtime 型別通過。 | 6112948 |

普通、pending、第二群三項共有 **33 比較、0 偏差**；完整四情境 **44 比較、1 偏差**，0 外部呼叫，gzip 與 decoded SHA 及比較數已獨立重算。這三項是候選落地還原及相關版本讀取的指定範圍；**切換前原版 restore 的完整逐項對照仍未完成**。整批結果仍失敗，不因三個子矩陣通過而重寫原結果。

## 原失敗與證據保全

私人入口 `artifacts/private/current-original-backup-parity-20261218-v1/`；原四情境結果在 `bounded-stage-4mw4_78a`，獨立重算 `backup-submatrix-recompute-v1.json`。原 78 項回歸在 `bounded-stage-314h92_a`；修正前兩個新案例 red 在 `bounded-stage-b4iuqqn4`，固定 6112948 的完整 80 項在 `bounded-stage-_0pxlqqy`。所有原結果、manifest、完整 SHA 與必要還原引用留在忽略版控目錄，不提交私人資料。

較早失敗包含固定工具 manifest 路徑錯誤、缺圖片，以及移走 live 圖片後原版刪除前自動備份失敗。補回原圖片後 `bounded-stage-uet2qrn2` 在 DELETE 被 runner 以 `stage-growth-budget` 中止：高峰 46,940,160 bytes，原 44 MiB 預算保持。沒有把這些中止算成產品差異或通過。

後續依前綴分批實際還原圖片，Python 直接讀 metadata 引用，保留奈秒整數，避免 JavaScript Number／Date 損失精度。四情境高峰 35,631,104 bytes，`terminationReason:null`。新備份資料封存最初因原暫存 gid 0 與 sibling replay 的 staff group 不同而失敗；原資料保留，改在原 gid 0 父目錄實際兩次還原全部 member／directory 後才退役。保留完整原 manifest／失敗 bytes、逐項修正紀錄與私人空 gid 0 還原父目錄；另以此父目錄實際兩次還原完整原失敗資料樹，全部 bytes／metadata／獨立 inode 通過，結束立即退役展開副本。不可將該空父目錄當成可刪快取。舊 reader 先依相鄰引用還原，再使用原路徑，結束再退役。

## 仍待完成的具體操作

- DELETE／RESET 自動備份後的完整歷史讀取與刪除權威對照；本輪 DELETE 中止後沒有完成這兩項。
- 原版與候選 restore 的完整逐項對照，以及原運維入口、來源／manifest／權限、啟用和 checkpoint 語意。
- 新備份 schema 21→22 的原入口相容方案；不能僅改回應 schema、size 或排序值偽造一致。序號修正仍須補最新真實副本對照。
- 最終同一候選／副本的全部活動、報名、名冊、投票、財務；全部瀏覽器／多分頁／草稿／未知結果，真在途 PIN／QQ／OAuth／PWA。
- 實際 API／frontend／retained Python bot 組合的 B01–B15、回呼／深連結及投遞，Linux 唯一 sender 交接，A／B／C 成套與負載，升級中止／保留新寫入的 rollback。
- 最終完整回歸及原群門檻全部解除後，才進行 main 雙邊同步與正式發布；本輪 80 個專項不代表整個專案完整回歸。

容量只以結束 clean／check 的最新全專案取樣為準，私人索引記錄具體清理範圍、來源與還原命令及實際前後差額；不把各項候選量或不含稽核檔的數字相加冒稱全專案淨回收。
