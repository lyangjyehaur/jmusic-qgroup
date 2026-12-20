# 最新正式副本的原群帳號管理對照（2026-12-18）

2026-12-18 管理續驗：修正原PIN／成分關聯入口並固定於 `7ce137f3edfa13f4c2de27f67b47c77998e11919`。206情境的PIN／關聯／壁紙及109份成分刪除／三種身份RESET完整對照、獨立重算通過；原管理19項、outbox／bot41項及兩套型別通過。救援／設定134情境與bot管理182情境另外保留95a來源，不能冒稱最新提交全部重跑。具體已關閉與尚未驗收操作見[管理逐項對照](multi-group-current-original-management-parity-20261218.md)，`releaseEligible:false`。

本輪發布範圍 `none`。原群帳號管理及成功回執的指定對照通過；沒有產品程式修改、推送、合入 main、部署、正式服務重啟或真實 QQ 投遞。多群整體仍按 `both` 驗收，P6 進行中、P7 尚未開始，`fullOriginalAcceptanceComplete:false`、`releaseEligible:false`。

## 來源與一致性副本

乾淨測試 checkout 為 `ea0b2614d448a2d6cf7dc90d5b9cb5216fc48fc8`，本機分支 `codex/multi-group-main-20261217-v4`。固定正式 API 為 `8931990f72714353c3c3a30d6a4fa91dc0f57db7`，候選編譯來源為 `ab07caf72cab048737d073311c6ee29dc6e2c45a`；兩者使用前輪保存的不可變編譯入口，逐項核對 SHA。編譯後至測試 checkout 只差既有首頁 fixture 與文件，沒有應用來源變更。固定 Node 為 22.22.3；不執行正式 start。

本輪資料庫於 **2026-12-17 23:33:55（Asia/Taipei）** 唯讀 backup，成員觀測副本於 **23:33:56** 完成：89 個帳號、48 場活動、254 筆報名。99 個業務表的 typed 值、rowid、排序、schema、自增與刪除 ledger 核對，保留實際 enforce 設定與觀測時鐘；沒有 VACUUM。清除正式登入／QQ／PIN 憑證與真實待送工作，停用通知及外部投遞。清理副本經兩次完整獨立還原後才退役展開樹。

本輪帳號管理採同一副本、初始資料、輸入、時間與設定，尚未新增其他群。本機 session 同時加入兩份隔離資料庫，身份只對本機副本有效。前輪財務使用 19:58 副本，不能將兩個不同副本的結果合稱同一最新副本上的全部原群驗收。

## 完成的指定對照

| 項目 | 結果與範圍 |
| --- | --- |
| 帳號及管理讀取 | 全部89帳號與一個本機訪客的 session、profile、活動、通知計數及管理 session；兩名現存管理員、普通帳號與訪客的帳號名單、全部分頁、准入／QQ綁定篩選、搜尋、詳情、受限訪問及管理權歷史。 |
| 成功帳號管理操作 | 89次管理備註保存，保留原 manualQQ；174次授予／撤銷管理權；170次拉黑／解除，另85次拉黑後profile拒絕核對。原管理員的自撤權及自拉黑均403。 |
| 重播與錯誤 | 433組同key重播、不同內容409、失效revision409、scope及CSRF／admin CSRF拒絕；關閉並重建兩版app後，433組重播不改SQLite bytes。 |
| 帳號管理完整觀測 | **7,474次HTTP／837,200次原表比較，0指定偏差**；7,475個檢查點。 |
| 成功管理回執 | 433筆正確admin scope的回執均200／committed true；重建app後再查433筆仍成立。未知key433筆、另一管理員自己的scope433筆，均committed false；433筆跨管理授權scope均409，433筆member命名空間均committed false。 |
| 回執拒絕及原群範圍 | 缺少／格式錯誤／過期admin scope、缺少／失效account scope、普通帳號、訪客、錯誤UUID與額外query逐項對照；433筆foreign group headers保持原群結果。全部查詢不改兩份資料庫bytes。 |
| 回執完整觀測 | **5,200次HTTP／582,512次原表比較，0指定偏差**；5,201個檢查點。 |
| 獨立重算 | 兩套完整觀測字典、SHA與回應重算；各224項最終SQLite原表投影、integrity／FK核對。主矩陣另驗證752個固定Git來源輸入，回執續驗引用該固定來源稽核。 |

每個HTTP檢查點比較全部112個原表的原欄位、精確integer、rowid與順序；候選原群 `group_id` 明確投影，原 `request_results` 對照候選 `group_request_results` 的原欄位及rowid。回應比較status、raw body及指定headers：content-type、content-length、cache-control、location、set-cookie、retry-after、x-api-error-code、x-ratelimit-limit、x-ratelimit-remaining；不是全部HTTP headers驗收。沒有外部fetch或真實投遞。

## 原結果與驗證工具更正

主矩陣最初的866次管理回執查詢缺少 `x-admin-scope`，兩版均400。原結果保持，這部分只證明拒絕一致；成功回執由上述續驗補齊，沒有改寫原觀測。

回執v1在訪客案例將預期寫為401，兩版依實際enforce准入都403，工具因此失敗。保存原失敗、完整已有觀測及來源；v2只把該斷言改為原正式版實測的403並使用新結果路徑，全部案例、權限／回執／表比較、環境與期限保持，完整重跑通過。沒有調低成功、重播或隔離要求。

失敗runtime的兩個成員觀測SQLite WAL／SHM原bytes與metadata完成兩次獨立實際還原後保全；其餘逐檔與固定來源引用核對後退役展開輸入。首次退役因額外sidecars而阻擋，以及v2容量預檢拒絕均保留；不將失敗或未啟動測試改記通過。主矩陣21 MiB、回執14 MiB bounded runner按實際新增量預檢，成功後清除展開輸入，保留結果、完整觀測及必要來源引用。

## 尚未完成的操作與發布條件

本文件上方是前輪帳號管理結果。後續救援／設定、bot管理、PIN／關聯／壁紙及刪除／RESET已有各自固定來源的完整結果；不再用「五組未驗證」表示進度。最新[管理逐項對照](multi-group-current-original-management-parity-20261218.md)記錄實際修正、每項通過／原失敗與具體待驗操作。

尚未完成：最終候選其餘原業務的同一副本對照、持久配對備份／歷史下載／還原、全部原瀏覽器步驟／多分頁／草稿／未知結果、PIN／QQ／OAuth真在途與PWA、最終API／frontend／bot／群名服務的B01–B15及Linux唯一投遞者、A／B／C成套負載、checkpoint／升級中止／保留新寫入的rollback，以及最終完整回歸／main雙邊同步。每項接受條件與版本限制在上述文件列明；沒有整體完成百分比或發布資格。

私人增量入口為 `artifacts/private/current-original-admin-parity-20261217-v1/`；索引僅引用固定SHA、manifest、原結果及本輪增量，不複製歷史來源、依賴或前輪完整索引。兩份最終資料庫分別保存為gzip，供帳號管理與回執續驗按引用使用；續驗在記憶體中分別載入，沒有以hard link共用可寫資料庫。容量以本輪最後clean／check為準；不宣稱其他歷史payload均有長期保留必要。
