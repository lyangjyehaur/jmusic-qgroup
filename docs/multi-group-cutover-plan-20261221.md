# 多群正式切換操作準備（2026-12-21）

本文件是未執行的操作計畫，發布範圍 `both`。本輪文件、固定來源建置與 staging 為 `none`；main 已雙邊同步，但沒有正式切換、授權新維運角色或啟停正式 sender。先通過[最新接受門檻](multi-group-cutover-progress-20261221.md)，再依使用者明確的正式發布要求安排維護窗。

核准產物來源固定為 `c87c3a2d164aa858cb8cdbc994d5ac643186851d`（產品與 P6 `8a8be86ec78b70619981e78f269b6e1a903b21ba` 相同，僅結案文件不同），目前核對的正式 web／frontend 為 `e81da5c9845dc4dc88f65ce2136f5606df91125b`、bot 為 `867e40008afbc4817bcfc62d06fa68cc080d096e`。這些版本是驗證來源；四個固定產物已通過 main 來源、乾淨 archive 建置及 server2 staging 核對，見[P7 準備與摘要](multi-group-p7-preparation-20261221.md)。正式啟用仍須下列維護窗門檻。

## 切換前準備

保留現行及必要前一版 native／frontend 包、完整 manifest、固定 Node 摘要與實際 exe／cwd；核對最新 SQLite、圖片、ledger、刪除權威與 checkpoint 的來源鏈。維護窗前再次取得實際運行版本與有效 sessions、OAuth／PIN／QQ 授權、回執、pending／retry／sending／uncertain 工作；數量取自當次一致性狀態，不能沿用較早的 pending 數量；09:16:26 唯讀快照為 6 筆，仍須維護窗再取值。正式值只保留於正式主機的私人保全目錄。

原群的 membership mapping、原 QQ app／平台目標、政策與 deployment 摘要須綁定同一份來源。新群及平台維運角色的授權另行明確核准，不能把原群管理者的權限默認擴大為所有群的管理權。原群既有管理、登入與有效找回授權必須承接。

## 維護窗順序

1. 記錄 health／backup timers 的原啟用狀態，防止維護期間被自動拉起。先正常停止 bot，確認 PID 退出、全部 `/proc/fd` 與 owner WRITE lock 都已釋放，再停止 web。任何仍在送出或結果未知的工作保留原欄位，不能先改為 pending 取得啟動通過。
2. 在來源 fence 下建立一次最新 standalone SQLite、圖片／海報 manifest 及 ledger，保留所有正式授權與投遞狀態；核對整包 bytes、mode、integrity、FK、lineage 與刪除權威。原正式來源保持。清理驗證副本不適用此正式交接來源。
3. 用外部 SHA 固定的原群 review、mapping 和檔案來源建立獨立 candidate。逐表核對原欄位、typed 值、rowid／順序、sqlite_sequence、授權與 outbox；輸出 `.incomplete` 或任何偏差時停止切換並保全結果。
4. 核對原 app／目標與 binding revision，依同一來源的 policy／deployment digest 明確確認 original bot handover，再採納原 pending／sending 的輔助 delivery contracts。交接 API 使用經明確核准的 `group_operations` 操作身份，不把原管理者默認升權。只有原群時的 maintenance fallback 保全啟動／政策，不授予 pending delivery authority；不可跳過顯式 binding／handover。採納不改原 payload、status、error、期限或已送紀錄。sending／uncertain 先按原查回流程處理；沒有結果不能啟動重送。
5. 在兩服務停止時安裝已驗證的 schema、API／frontend 組合及原憑證配置。保留 authority、ledger 及 checkpoint，核對新版 retained reader 的 lineage／ledger 與實際服務 uid 讀取。先啟動 web，驗原網址、權限、既有 sessions／回執及草稿；再啟動唯一 bot，核對 web／bot 同 DB inode、只有該 bot 持 owner WRITE lock、terminal 工作未重播及原目的地不變。
6. 完成服務與業務核對後，按記錄恢復 timers；更新兩個服務實際來源、Node、PID、manifest、前端 PWA build ID 與發布紀錄。健康與版本讀取不能代替原群操作對照。

## 回退與其他群恢復

切換後有新寫入時，從當次最新完整多群 image 與已驗證 ledger 建立原群 native 投影，使用固定原版 web／bot／frontend 組合回退；不得用切換前 SQLite 覆蓋新寫入，也不得回退最新刪除權威。完整多群 image 持續保留其他群，用已驗證候選明確 forward recovery；原群 native 投影不能代表其他群已恢復。

先停止候選 sender 並確認 owner lock 釋放，再啟動回退 sender；同樣保全 sending／uncertain 與原查回結果。必要回退包及本次唯一失敗證據不在可再生清理範圍。

## 工具界線

`migrate-original-group.ts` 只建立保留授權／outbox 的離線副本，不擷取 live DB、不停止或啟動服務、不取得 sender 所有權，也不授權發布。`capture:rebuild`／`capture:rollback` 使用各自聲明的停止 Docker 服務證據，不能冒稱已支援目前 systemd 正式切換。

`native_deploy.py activate` 更新單一服務並核對另一服務 PID 不變。共用 schema 的多群切換須先完成上面的成套停止、來源保全、相容性及交接；兩次單邊 activate 本身不是已實作的多群自動發布閘門。正式完整 migration／保全及真 sole sender 交接仍須在授權維護窗實際驗證，不能以本機受控投遞或唯讀現況代替。

參照：[發布與相容性規則](deployment-policy.md)、[原生發布](native-runtime.md)、[原群一致性驗收](multi-group-single-group-parity.md)、[README server2 保全](../README.md#server2-部署与保全)。
