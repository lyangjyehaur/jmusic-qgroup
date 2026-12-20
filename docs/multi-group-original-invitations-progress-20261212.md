# 原群邀請恢復：固定正式版對照

日期 2026-12-12。實作發布範圍 `both`，文件與本機維護範圍 `none`。功能候選為 `32f93df1d053661acf5a2aff5e5c964032113f81`；只作本機提交，沒有推送、整合 main、部署、正式業務寫入或 QQ 投遞。

原群 registrar 接回原邀請 inspect／retry，涵蓋名冊邀請建立／接受、協辦與交接邀請建立／接受，以及邀請與角色撤銷。原群 SQL 明確限定群組，沿用原帳號稱呼、權限與解析順序、完整 review token、opaque receipt、交易及 optional bot savepoint；已保存的正式原回執只讀核對，不採用或重播。本階段指定情境已完成固定正式版對照；完整原群無感上線仍未完成。

## 固定來源與最新副本

以完整候選 SHA 的乾淨 Git archive 建置，核對 **2,741 Git blobs／mode、17 個全新 API／bot runtime 檔**，來源與 runtime 合計 49,931,312 bytes。執行建置時工作樹 HEAD 僅另有文件提交，應用來源與候選完全相同；沒有封存任意 HEAD 或建置未提交來源。各 `@qgroup` 綁定指向隔離來源自身，共用固定 provider；固定 Node v22.22.3 摘要核對保持。未建置前端或正式發布包。

**2026-12-12 16:48:29.580036（Asia/Taipei）** 唯讀擷取最新清理一致性副本，81 帳號、39 活動、207 報名、4 時間投票，含 manifest 共 118 檔。DB SHA256 為 `d18b779de1ba1eb286a92bbe595f91c4b40f17bdbe1a2d3147cbd3df87fa95b7`；正式憑證／token 替換、待送工作清除、外部投遞停用。不能把這份資料當成正式登入／待送狀態的完整保全證據。

**16:48:59.841706** 另唯讀核對正式 web／bot 各 8,442 個 native manifest 項目、bytes／摘要／mode、內部連結、release-source、current、固定 Node 及程序 exe／cwd；仍為固定正式 `4563395fff44e62e88a6292f73377dd904b68328`、schema19。MainPID 在核對期間保持，未發布或重啟；未遍驗前端或外部服務。

## 固定正式版直接對照

同一份副本、初始狀態／輸入／時間／設定與亂數，**136,773 觀測／0 偏差**：850 次完整 HTTP 比較（status、全部 headers、raw body bytes），135,923 次原 109 表比較（原欄位、明確 rowid、排序及精確整數）。獨立串流解壓重計分類、logical bytes／SHA，來源及副本保持。

- 全部 39 活動各六類操作，234 組；全部 81 帳號。副本的名冊 token、管理邀請及角色均為 0，沒有冒稱已驗證實際尚未完成的邀請。
- 13 變體 × active／suspended／left × null／明確通知目的地，78 組受控情境，活動／名冊由實際資料衍生，保留全部原活動與歷史。
- 成功提交 149 次、原拒絕 248 次；成功重送與 restart 不重播，membership 保持。4 組 optional bot 寫入失敗仍保全必要業務。
- 3 組 frozen 回執由本機固定正式版實際建立，再遷移並於八天後唯讀重驗，global receipt 保留，沒有採用或新增 scoped receipt。這些不是正式待辦。

HTTP 自動 Date 與未修改原限流 store 的取時在生成前由私人 native preload 控制，沒有比對後正規化。外部呼叫 0、正式業務寫入 0、QQ 訊息 0；`scenarioSuiteFinished:true`，但 `fullOriginalAcceptanceComplete:false`、`releaseEligible:false`。

## 相關回歸與原失敗

23 檔 **677 項相關回歸全部通過**，包含新邀請恢復 91 項，以及原活動、native 邀請／交接、跨群隔離與 bot 相關測試。兩套 TypeScript 型別檢查及 451 HTTP／227 browser 契約檢查通過；契約工具仍回報 `permissionBindingsComplete:false`、`openapiComplete:false`，不能視為完整權限或操作驗收。

首次完整相關回歸為 676／677，一項原活動修改的 header 對照失敗。原報告只有 header assertion，沒有足夠資訊判定具體 header 差異，不能將原因冒稱已證實為 Date。後續將該單元比較的 HTTP Date 與限流取時固定在同一測試時鐘，並增加完整 header 診斷；仍比較全部 status、headers 與 raw bytes，沒有比對後刪除或正規化欄位。重驗 677／677。更早邀請單元的 Date、fixture 與限流失敗及原 log 均保留。

私人結果位於 active checkout 的 `artifacts/private/original-legacy-invitations-20261212-v1/`：首次 `related-units-v1.json`、成功 `related-units-v2.json`、最新 `related-checks-v3.json`；成功 bounded runner 分別為 `bounded-stage-srp9zonv`、`bounded-stage-308p_br3`。測試暫存／log 高峰 25,804,800 bytes，成功後暫存自動清除。資料與失敗證據均不提交。

## 立即退役與尚未完成的發布條件

來源／runtime **2,758 檔**、snapshot **118 檔**全部實際還原，核對 bytes／SHA、必要 metadata 及獨立 inode，原 tar/gzip 也實際重建完整 bytes／SHA／mode 後退役展開副本及重複包；必要回退包、provider 與全部工作樹來源保持。退役子階段配置區塊淨減 **64,528,384 bytes（約 61.5 MiB）**。6 份終止報告再透明壓縮，原路徑／內容／metadata 保持，另淨減 **1,187,840 bytes**；新觀測、共用引用與最後文件／私人紀錄另計，不能把兩步減量冒稱整輪淨減。

私人證據仍在上述 stage：`legacy-invitations-fixed-v1-report.json`、gzip 觀測、`independent-evidence-seal-v1.json`、固定來源 checkpoint、正式 native 唯讀結果、入口盤點及實際退役／透明壓縮紀錄。固定比較成功 runner 為 `bounded-stage-ao87nc45`，還原退役 `bounded-stage-4fxek4kg`，壓縮 `bounded-stage-eqsfo6on`；舊驗證器先按來源／snapshot 相鄰 `.packed.json` 還原，結束立即退役。

**完整原群驗收仍未完成，不能正式切換。** 最新入口 metadata 為 **237／245、8 缺失、0 option 偏差**，只表示註冊盤點；participants、personal、settlement、finance 各 inspect／retry 仍缺。尚未完成的登入／PIN／QQ、browser、其他原操作、B01–B15、待送／重試／不確定投遞交接、版本組合、checkpoint、遷移／切換／回退及最新完整回歸繼續阻擋發布。schema20 正式 startup 守衛保持，演練 bootstrap 不能當成正式啟動能力。下一階段按[原群單群一致性驗收](multi-group-single-group-parity.md)完成剩餘恢復入口及指定情境固定對照。

前一階段完成依賴與舊前端展開副本去重，本階段立即退役新驗證展開資料，詳見[磁碟清理紀錄](project-disk-cleanup-20261211.md)。不能把清理或本階段對照當成完整無感上線完成。
