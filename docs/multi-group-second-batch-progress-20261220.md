# 第二批 checkpoint／切換中止／回退進度（2026-12-20）

2026-12-20 最新收尾：**第二批本機驗證已結案**。最後的 retained authority／checkpoint 實際服務套件 **16 項 PASS**：15 次 API 啟動（含 3 次競爭寫入者拒絕）、4 次實際 bot runtime 啟動、3 次真 SIGKILL。原版／候選 native、最新完整多群 checkpoint、既有 activation 接回，都完成簽署刪除、未發布 head／缺少 ledger suffix 恢復及冪等重啟；三組六筆 typed delivery rows 保持，平台請求、OOM／OOM kill 均為 0。證據 `bounded-stage-5vrqsub2`。

獨立重算通過 505 個來源 pins、三份最終資料庫的 114／177／177 張完整表（含 storage class／rowid）、integrity／FK、authority baseline／兩筆 record chain／head／service ledger；完整多群與 activation 的 3／2 筆 v4 簽章逐項核對。成功暫存與容器已移除。Linux 配置高峰 65,949,696 bytes，host bounded runner 增量高峰 4,001,792 bytes。新恢復證據只保存本輪最終資料與 authority，來源／checkpoint 引用既有 pins。

本組 authority 是明確的隔離 fixture，沒有擷取正式 retained authority；原版 native 只接相容 native intents，不偽造 scoped-only native 簽章。P6 整體未結案、P7 未開始；全部原群操作、media／browser／在途授權、B01–B15、正式 authority 與最新一致性副本最終切換驗收仍待完成。較早 protected provenance 更正，以及 `bounded-stage-8s5n4vv9` 封存缺失 gzip 所致 tmpfs 不可還原的保全缺口都保持，不能因新 PASS 改寫。

原失敗 `bounded-stage-8s5n4vv9`／`bounded-stage-hrv_229n` 保持；後者完整失敗包已保全。成功版本修正私人故障暫停條件：只在第 2 筆 record 存在且原 fsync 完成時停住，再由父程序真 SIGKILL。沒有替換 journal／Linux lock、修改產品來源、放寬功能斷言或原期限。Linux API overlay 重用既有 Node／SQLite，唯讀取自固定原生版必要依賴，Fastify／Sharp／SQLite／真正 flock smoke 通過。發布範圍 `none`，產品影響 `both`，未推送、合入 main 或部署，`releaseEligible:false`。

以下保留較早輪次的結果；第二批最新狀態以上述收尾為準。

依使用者澄清，累積容量只作觀測與持續清理，不因歷史 5／3 GiB 或少量差額阻擋正常驗證。已同步 AGENTS.md 與共用檢查器，實際空間不足、盤點不完整及程序超出本輪合理新增量仍阻擋相應操作；相關 7 項測試通過。Beta 預覽保持，B 群 bot 恢復已完成 **3 項 PASS**；該輪尚餘的完整 authority／checkpoint 已在上述本機收尾完成。

`bounded-stage-tjl_hfv2` 執行固定候選、真 maintenance／dispatch 子程序與 Linux ownership locks：pending／retry 只送到 B；冪等重播與真重啟不重送 terminal 工作；投遞途中真 SIGKILL 保留 sending，重啟在平台存取前拒絕。130 張表內全部原群 typed rows、4 筆原群投遞與 2 筆 B terminal 列保持，B 4 次 loopback POST、3 sent／1 uncertain，原群／fallback POST 0，integrity／FK 通過，OOM／OOM kill 0。Linux 配置高峰 9,039,872 bytes，host bounded runner 高峰 131,072 bytes，exit 0／無中止原因。原 15 秒等待、12 秒停止期限與案例保持；本輪新增量聲明 40 MiB，成功暫存及容器已移除。

`bounded-stage-g8ncleyg` 的 policy 缺少預設欄位、`bounded-stage-vm8j6dsz` 的 terminal failed 誤作 retry fixture 均保留原失敗與完整 scratch archive。續驗以產品 `defaultBotPolicy` 補齊 synthetic 政策，按真實 outbox 語意以 `pending`＋`retry_at` 建立 synthetic retry，明確建立期望投遞文字；沒有改動產品、正式群政策或原六狀態 checkpoint。這不是真 QQ、全部原群業務或完整 retained authority 成套恢復。私人 closure 為 `B-bot-recovery-completion-20261220-v1.json`；維護／驗證／文件發布範圍 `none`、`releaseEligible:false`。

歷史前一輪（已由使用者澄清取代累積硬性 gate）：當時依使用者決定保留 Beta 預覽，只做準備與清理。B 群 bot 的完整容量 gate 已實際執行：同時計入全部工作樹、Linux engine 與 9 MiB 最壞新增量，總量及 artifacts 均阻擋，`functionalRunStarted:false`；未進入 compiler、bounded runner 或功能容器。私人證據為 `B-bot-gated-preflight-20261220T020016552736Z.json`。共用 checker 的 PASS 不代表本任務 3 GiB artifacts 門檻通過。

完整權威恢復新增六個實際 API／bot 服務模組的記憶體編譯與 503 個來源檔核對；產品 Git blobs 與固定 `182119587daafec7dab85fd34498d62f0aa076be` 一致，未展開第二份來源或執行應用。現有 bot-only Linux provider 缺 `@fastify/cookie`、`@fastify/helmet`、`@fastify/rate-limit`、`@fastify/static`、`fastify`、`sharp` 及真正的 `/usr/bin/flock`，不能拿它執行成套 API／authority 驗收。`authority-service-closure-readiness-v1.json` 記錄模組與來源 pins、缺少依賴及完整服務恢復的下一步；`servicesStarted:0`、`newFunctionalPass:false`。

五份已結束 FAIL 的 trace ZIP 逐項核對；三份有淨節省，原 ZIP bytes／SHA／metadata 各實際獨立還原兩次後封存，兩份轉換收益不足而保留原件。原失敗及既有驗收結果保持。私人紀錄 `capacity-failed-browser-trace-retirement-v2.json.gz` 的清理前後端點減少 446,464 bytes；並行 Beta 的容量變動不全部歸因本輪清理。完整最新容量與本輪全部增量見 `second-batch-preparation-closure-20261220-v1.json`。該歷史輪次沒有新增功能 PASS、當時第二批剩兩項；原私人結果保持，不能當作現在的剩餘狀態。

第二批已完成資料層對照、Linux activation 全部 12 項、固定原版 API 讀取最新寫入的回退、實際 bot sender 停止／接手／中斷的 4 項，以及 B 群 API forward recovery 與 B 群 bot 恢復 3 項。第二批剩下保留權威與原服務的完整成套恢復一項，尚未結案。P6 未結案、P7 未開始，`releaseEligible:false`。產品影響按 `both` 評估；本輪私人驗證與文件的發布範圍為 `none`，沒有推送、合入 main 或部署。

本輪產品固定為 `182119587daafec7dab85fd34498d62f0aa076be`。正式對照服務為 API `8931990f72714353c3c3a30d6a4fa91dc0f57db7`、**TypeScript native bot** `867e40008afbc4817bcfc62d06fa68cc080d096e`；目前原版 bot 不是 Python bot。歷史 Python 消費者／鎖相容性結果保留各自範圍，不冒用為目前正式服務的實際交接。

| 驗證 | 完成結果 | 私人證據 |
| --- | --- | --- |
| checkpoint | 10 項 PASS，未重跑 | `bounded-stage-j86f0oiy` |
| 同一清理副本的最新寫入、凍結、signed erasure 對照 | 3 情境／471 比較／0 偏差，177 張多群＋114 張 native 表獨立核對；未重跑 | `bounded-stage-1x1qjaa6` |
| activation 本機整檔 | 12 項 PASS | `bounded-stage-1vwec_kq` |
| activation Linux 整檔 | 12 項 PASS：4 次真 SIGKILL、4 種不安全暫存保留、3 次同步中斷／重試、1 次 async guard 拒絕 | `bounded-stage-z5cnzv38` |
| 固定原版 native API 回退 | 真 Linux 子程序、3 次 HTTP 讀取、最新原群寫入及新詞條保持、B 群資料不進入 native 投影；全部投遞列及 integrity／FK 保持、SIGTERM 正常退出 | `bounded-stage-as_p8460` |
| 實際 sender 交接 | 4 項 PASS：原版持鎖時候選拒絕、原版正常停止、候選接手且不重播、投遞途中 SIGKILL 後兩版均保留 sending 並拒絕重啟 | `bounded-stage-f7qspxeu` |
| B 群 API forward recovery | PASS：2 次實際服務啟動、12 次 HTTP 讀取、2 次寫入（含冪等重播）；同時間無 B 寫入對照的 130 張表內全部原群 typed rows 一致；6 筆投遞列、integrity／FK 保持，正常停止 | `bounded-stage-ftigm6xm` |
| B 群 bot forward recovery | 3 項 PASS：B pending／retry 投遞、冪等／重啟不重播、真 SIGKILL 後保留不確定狀態並在平台存取前拒絕重啟；130 張表內原群 typed rows 保持、原群／fallback POST 0、OOM 0 | `bounded-stage-tjl_hfv2` |
| retained authority／checkpoint 實際服務恢復 | 16 項 PASS：15 API／4 bot 啟動、3 真 SIGKILL；三份完整資料庫／authority 及 505 來源 pins 獨立核對，平台請求／OOM 0 | `bounded-stage-5vrqsub2` |

checkpoint 實作固定於 `1f1ca209ea2e85f47267d443b41fc78413f62816`。`captureGroupRollbackCheckpoint` 在獨立 IMMEDIATE transaction 讀取最新完整資料與已套用的簽署 ledger，保留完整多群 image，從同一狀態產生原群 native schema 21 image。它不以切換前備份覆蓋現有資料、不啟動服務、不投遞。native image 僅投影原群業務；其他群留在完整 image，不能只憑保留 image 宣稱已完成 forward recovery。

資料對照沿用 **2026-12-17 23:33:55–56 Asia/Taipei** 擷取的清理副本，SHA `d6f5b953961410afa8be26807aafbf66c3dc269121f7b03e9af570a4f95f216b`，89 帳號、48 活動、254 報名；本輪沒有刷新。較早 471 比較的來源是 `522df3d8f7be28c9d56b370810af85b994b1ae4d`，不能改記為在目前提交重跑。原群 profile tombstone、scoped-only signed intent 與六種投遞狀態保持；native 投影不偽造舊 native 簽章。

Linux activation 使用原測試案例、斷言與期限；私人 shim 修正後以 2 CPU 執行全部 12 項。產品模組 SHA 為 `283c3866e0c0196dc44d4e5fb59361f09283f1b219bf0b8041e47d202f06000d`，Linux x64／Node 22.22.3，真 POSIX locks／tmpfs，OOM 及 OOM kill 均為 0，tmpfs 高峰 9,797,632 bytes。1 CPU 逾時、先前 shim 及其他診斷失敗均保留；沒有將它們改寫為通過，也未完全證明 1 CPU 逾時的底層原因。

原版 API 回退執行與已核對正式 native API 相同的 module bytes，不是重新打包的近似 oracle。使用 native checkpoint SHA `3a142972ce0c1b28c4a549d9ddb782d8f79abd988bea36ee0615180fc8a06d9f`，讀到 checkpoint 後的更新與新詞條；只注入隔離測試 session，不擷取正式登入授權。

原版 bot 的 13 個 native 模組及完整原 manifest 已唯讀擷取，逐檔 SHA 核對通過，正式程序／current 在擷取前後不變。實際 sender 驗證使用原版 runtime bytes、候選 runtime 及真正 maintenance／dispatch workers；只連到容器 loopback 的模擬平台，沒有 QQ 投遞。live fixture 由同一清理副本建立，明確使用測試政策並補回清理時移除的測試 runtime 列；這不是原群全部業務對照。成功 run 的 Linux 配置高峰為 6,893,568 bytes，OOM 及 OOM kill 均為 0。

原版 native、候選 native、候選 group 三種啟動入口的六狀態 checkpoint 拒絕案例逐項完成：既有 `sending` 導致啟動拒絕，6 筆 typed delivery rows 不變，平台請求為 0。這些子項分別記在 `bounded-stage-piutrv2t`、`bounded-stage-fddrqzh8` 的已完成前綴；原整輪結果仍為 FAIL，不冒稱整輪 PASS。`bounded-stage-nm8ze8aw` 保留原版缺少已清理 runtime 列的 TypeError／重試與完整 scratch；相鄰更正紀錄明示更早一次 live 逾時的 scratch 已被私人 finally 清除、不可冒稱完整保全。完整 checkpoint 的 sending／重試／模擬狀態沒有為啟動而刪除或改寫。

B 群 API 使用完整 checkpoint SHA `549e3e3f7c45606f0751f73abe400f0d3864e5f7df1d169ff9037fbd4cc89630`，執行固定候選的 API 與真正 music workers。B／原群 catalog 互不包含對方新增詞條，B profile 寫入、同 key 重播與再次讀取通過。兩次啟動使用同一 checkpoint、相同測試 session 與固定時間 `2026-12-20T00:00:00Z`；一次執行 B 寫入，一次不寫入。兩者 130 張帶有 `group_id` 的表內全部原群 typed rows 相同，正常啟動的成團／趨勢排程也納入對照。原結果欄位 `originalGroupRowsCompared:130` 實際計算的是表數，不能引用為 130 筆資料。

API 啟動前，按固定原 checkpoint producer 還原原 synthetic signed erasure ledger；完整 intent 摘要必須等於原 authority 的 `intent_digest`，ledger SHA 為 `f9d28e8a0915788d7fd5707bcd10180d8c2715f74a66f5d541769378fbd6529f`。未刪除或改寫任何 applied marker、authority 或投遞列。`bounded-stage-qfsgeb8u` 的 ledger 未接回失敗、`bounded-stage-7zj9hdv3` 的初始原群對照失敗均保留；後者受正常排程影響，不能單憑該失敗宣稱 B 越權。成功 run 的 Linux 配置高峰為 8,085,504 bytes，OOM／OOM kill 均為 0。本項沒有啟動 bot，不是 production retained authority 的成套恢復驗收。

本輪已獨立核對既有 Linux 12 項與原 API 回退的結果、固定 pin、runner success 及零 OOM，沒有重跑已完成案例。必要私人來源／結果及原失敗保持；已結束的 trace 以原 bytes／SHA／metadata 兩次實際獨立還原後封存。未啟用的下載工具只保留版本、摘要、member manifest 與重新取得方式，明示原 tar payload 已不可本機還原。共用 checker 仍沒有 artifacts 獨立門檻，歷史 wrapper 的 3 GiB 累積硬性門檻已被使用者澄清取代，現在仍完整計量並持續清理；容量取樣與實際差額見本輪私人 closure，並行工作的端點變動不全歸因本輪清理。

歷史容量收尾更正（下列數字不是現況）：較早 995,549,184 bytes 的 Docker 取樣只含三個驗證映像及兩個停止容器，漏計本機保留的正式 imgproxy／Napuketto 0.15.1 映像及 imgproxy 停止容器。補計為 2,010,898,432 bytes（48 個 snapshot、OCI blobs、三個停止容器及保守計入的共用 engine metadata），與工作樹／artifacts 合計超出 5 GiB；不能引用共用 checker 的單獨 PASS 宣稱全專案通過。正式版本相關映像保持，舊 entry 工作樹的依賴仍被其他預覽使用，舊 admin 工作樹含私人歷史證據，均未直接刪除。當時因歷史累積硬性門檻沒有啟動驗證；該限制已由使用者澄清取代。先前 protected provenance 更正仍未關閉，不因本輪新增成功改記為已恢復。

第二批本機範圍已完成，完整 checkpoint／保留權威接回有上述實際服務證據。必要 Linux runtime overlay 已物化並核對，沿用固定 API／bot 的 Debian 12 amd64 依賴。後續仍須完成全部原群操作、media／browser／在途授權、B01–B15、正式 authority 及最新一致性副本的最終發布驗收；本機通過不能替代正式切換條件。
