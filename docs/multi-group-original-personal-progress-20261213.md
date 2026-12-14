# 原群個人操作恢復：2026-12-13

本階段應用候選為 `718a8f0ffc9650c1c382bedc899e5e211c02956e`，發布範圍 `both`；本文件範圍 `none`。只有本機修改、提交、隔離驗證及正式唯讀核對，未推送、合入 main、部署、正式資料寫入或 QQ 投遞。個人操作這一階段通過，原群全部操作仍未完成驗收，`fullOriginalAcceptanceComplete:false`、`releaseEligible:false`、`permissionBindingsComplete:false` 保持。

## 行為修復

原個人 profile、通知選擇、收款碼建立／歸檔及其 legacy inspect／retry 沿用原帳號 `security.memberWrite`、帳號稱呼與收款碼 library；原群 binding 只決定群資料目標，不新增 membership、活動或 music 門檻，也不自動建立或恢復 membership。活動、名冊、通知與 bot 工作限定原群；帳號 audit 和收款碼 library 保持 global。必要回執及群 metadata 在同一交易完成；frozen 回執來源檢查保持唯讀，不採用或重播工作。

實際固定正式版對照發現 recovery token 被加入 `sourceAuthority:null`，使原合法重試由 200 變成 409。無 `authorityScope` 時省略該欄位，有明確 scope 的來源仍納入其 authority；另保存四個直接由固定正式版取得的 token golden cases。原 frozen code-create 只核對原 code ownership 及圖片，不重新要求當前活動／publisher 資格；新寫入仍核對有效活動及 publisher。圖片缺失與 kind 不匹配保持原错误及讀取順序。

## 固定正式版直接對照

固定正式來源 `4563395fff44e62e88a6292f73377dd904b68328`，使用 **2026-12-13 03:13:57.842947（Asia/Taipei）** 最新清理一致性副本：81 帳號、39 活動、211 報名、107 通知、5 收款碼、3 發布來源。正式憑證替換、待送清除、外部投遞停用；相同初始狀態、輸入、時間與設定，兩邊使用獨立可寫資料庫及圖片。

最終 v4 **114,734 比較／0 偏差**：2,339 完整 HTTP（status、全部 headers、raw bytes）、108,237 原表投影（109 表、原欄位、rowid、排序與 BigInt）、4,158 invariants。涵蓋全部 81 帳號的 same/new profile、owned/empty 通知與 upload，5 個實際歸檔、3 來源各 3 kinds 的 legacy／native 建立、30 membership／通知目的地案例、3 新帳號無 membership、2 optional bot failures、10 frozen／合法 paired 讀取、7 changed reviews、20 必要回執故障／完整 rollback 及 3 foreign isolation。成功恢復 profile 171、notifications 169、code-create 98、code-archive 11 次。

副本原 request results 為 0，受控 frozen、重試與故障資料不當成真正式待辦。外部呼叫、正式寫入及 QQ 消息均為 0；這份結果只證明上述個人操作範圍。

## 測試與證據完整性

- 最終 3 檔／142 項相關測試、runtime／rebuild 兩套型別檢查、451 HTTP／227 browser 契約及 error-display compiler 通過；契約檢查不是完整瀏覽器驗收，也不是最新全套回歸。
- 固定乾淨建置核對 2,751 Git blobs／mode、17 個全新 API／bot dist、固定 Node v22.22.3／完整摘要及 workspace binding。未重建前端，並非正式發布包。
- 獨立串流核對 v1–v4 gzip／logical bytes／SHA、HTTP wire hashes、行數／分類及原偏差。v1 preload 失敗及真 null-token 偏差保留；v1 報告 223 attempted／4 counter 與實際 222 行／3 記錄偏差的差額明確保留。v2 因 verifier 期望無關活動變動必須拒絕而中止，110,276 比較／0 偏差不改記完整通過。v3 114,734 比較／9 偏差源自兩邊 fixture UPDATE 未同樣生效；修正 fixture 並強制 changes 一致後完整重跑 v4，未修改應用或 normalize 比較。原單元／型別／工具失敗紀錄也保留。
- metadata 盤點為 **241／245、4 缺失、0 option 偏差**；缺 settlement／finance 的 inspect／retry，HTTP 0、DB 不變，只是入口盤點。

私人原報告、壓縮觀測、各 runner、manifest、獨立 seal、還原與退役結果保存於忽略版控的 `artifacts/private/original-legacy-personal-20261212-v1/`。三份固定來源共逐份核對 2,768 source/runtime 檔案，實際還原獨立 inode 及原 tar/gzip bytes／SHA／mode 後退役展開；三份 snapshot 各 118 檔實際核對內容、metadata 及獨立 inode 後退役。依相鄰 `.packed.json` 按需還原，使用後立即再次退役，不新增永久完整副本。原失敗結果不改寫。

## 正式狀態與後續門檻

**2026-12-13 03:10:14.866081（Asia/Taipei）** 唯讀核對正式 web／bot，各 8,442 個完整 native manifest 檔案、bytes／mode／內部 links、固定 Node、exe／cwd／current 及來源一致，核對期間 PID 不變；仍為固定 `4563395fff44e62e88a6292f73377dd904b68328`／schema 19（81 帳號、39 活動、211 報名、4 投票）。未重新遍驗前端或外部服務。

剩餘 settlement／finance 四恢復入口、全部瀏覽器與未完成登入／PIN／QQ 授權及草稿、B01–B15 與 pending／retry／uncertain delivery 交接、真正 checkpoint／schema 20 啟動、實際 web／bot 版本組合與切換／回退含新寫入、最新完整回歸及最後刷新副本的全原群逐項對照仍阻擋發布。不能解除 schema 守衛或用 metadata／健康檢查取代這些驗收。

磁碟上限不是程式需求，artifacts 不全部視為必要；容量及用途未證明大項見[本機用途複核](project-disk-necessity-20261212.md)。
