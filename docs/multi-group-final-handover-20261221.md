# 多群正式交接準備（2026-12-21）

2026-12-21 13:38:17（Asia/Taipei）已完成 `both` 正式切換，13:41:38 再次唯讀核對通過，`releaseEligible:true`。具體版本、授權／待送交接、成套備份及原失敗／回退見[發布紀錄](releases/2026-12-21-multi-group.md)。下文保留切換前的準備與待辦記錄，不代表目前仍未完成；本次文件同步範圍 `none`。應用固定來源仍為 `c87c3a2d164aa858cb8cdbc994d5ac643186851d`，備份工具來源另行固定，不把工具版本冒用為應用版本。

12月21日 10:44（Asia/Taipei）唯讀核對的正式 web／frontend 為 `e81da5c9845dc4dc88f65ce2136f5606df91125b`、bot 為 `867e40008afbc4817bcfc62d06fa68cc080d096e`，schema 21。兩程序運行、重啟計數為零，備份與健康計時器保持。10:55 取得最新一致性副本；正式授權與待送原件只在 server2 私人保全，本機副本清除正式憑證與待送。

最新清理副本已通過 113 個原表、typed 值／rowid／順序、自增序列、121 個外部媒體檔的遷移核對及保留新寫入的原生回退投影。原群業務對照 599 次 HTTP、67,200 次原表比較、47 組重播及重啟，零指定偏差；投遞 11 個情境、6,893 次比較，bot 業務 4,434 次比較，零指定偏差、零外部投遞。這些是隔離結果，不能冒稱正式授權、真實待送交接或真實 QQ 驗收。

使用者已明確指定一個現有帳號持有 `group_operations`，唯一身份及實際原 bot app／目的群已在私人紀錄核對。此權限管理跨群空間與綁定；原群管理者不自動取得平台權限。尚未寫入正式角色或修改正式群設定。

## 排程備份相容性

正式 `qgroup-backup.service` 仍使用舊 Python 刪除權威讀取器，只接受原 unified v1–v3 紀錄。多群刪除紀錄 v4–v7 會使此備份程序拒絕；不得沿用它完成切換。

新增 `deploy/backup_unified.py` 與 `tools/migration/verify-native-backup.ts`：先獨立取得 SQLite、引用的圖片／海報、刪除權威、原固定 checkpoint 及本地 ledger，再使用固定 Node／編譯驗證器核對完整權威鏈、簽章、已應用標記、lineage、integrity／FK。驗證器只讀，不重播刪除或啟動應用。完整 `.complete.json` 最後發布；失敗保留私人 stage 與輸出，不產生完成標記。

維持原 `kanban-*.sqlite3`、`.images.tar.gz`、`.retained`、`.complete.json` 配套格式及 14 份／14 天保留策略。退役前核对相鄰名稱、全部配套摘要及獨立內容，保留小型私人刪除紀錄；失敗 stage、內容改變或不能核對的舊資料保持，不按日期直接刪除。共享媒體索引只封存一次，同一原群媒體內容保持。

本輪 3 個相關測試檔共 46 項通過，涵蓋 schema 21／22、群／帳號簽章、錯誤權威與缺失 ledger、實際 Python 程序、保留策略及既有 retained／paired backup；TypeScript 檢查通過。最新清理副本另完成實際備份，5 張圖片／116 張海報全部逐 byte 核對，原資料庫與來源保持。該副本 ledger 為空，驗證使用隔離的空權威 fixture；正式權威驗收仍須在 server2 完成。

工具只從已合入遠端 main、來源檢查通過的完整 SHA 的乾淨 `git archive` 建置。以固定 esbuild 按 `tsconfig.rebuild.json` 封裝 `verify-native-backup.ts` 為 ESM，workspace 原碼封入 bundle、production dependencies 使用已核對的 web 原生包；不得在 server2 安裝開發依賴。保存編譯輸入 Git blob／SHA、驗證器／Python／Node 摘要及工具 manifest。

`backup_unified.py --config PRIVATE_CONFIG --config-sha256 FULL_SHA256` 的私人 0600 配置固定 `database`、`folder`、`authorityRoot`、`authorityManifestSha256`、`checkpoint`、`releaseManifest`、`node`／`nodeSha256`、`verifier`／`verifierSha256`；路徑須 canonical，Node／驗證器使用具体不可變版本路徑。安裝後仍使用原備份 timer 與資源限制，備份入口更新不自行重啟 web／bot。

## 正式切換剩餘門檻

隔離驗收與 staging 固定包保持。接下來須完成新備份工具的固定來源建置及成套交接演練，再取得部署鎖、保全 timer 狀態、先停唯一 bot 再停 web，確認程序及 owner lock 已釋放，取得最後一致性 fence。不能使用上午的 preflight 副本替代最後資料。

以最後原件建立獨立候選並再次核對全部原表、正式在途授權、待送／重試／不確定結果與媒體。只在候選中加入明確授權的平台角色、原群 bot 綁定與交接證明，採用原待送輔助 contract；原 payload、status、due、錯誤、回執保持。仍有原 sending 工作時不可改為 pending 取得啟動通過。

切換後核對固定 manifest／Node／exe／cwd、同一資料庫 inode、唯一投遞者、原入口與在途狀態、實際 bot 連線及新完整備份。失敗先保全最新完整 checkpoint，再以經驗證的原群投影恢復固定原生組合；不可用切換前舊資料庫覆蓋新寫入或回退刪除權威。完成後更新發布紀錄及服務總覽。

私人增量證據入口為 `artifacts/private/current-original-third-batch-20261220-v1/p8-*`。保留前輪完整回歸及各原失敗；本輪不重複封存相同來源、依賴或四固定應用包。
