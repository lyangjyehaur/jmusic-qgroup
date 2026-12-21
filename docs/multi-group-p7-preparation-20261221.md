# 多群 P7 發布前準備（2026-12-21）

前三批與 P6 本機接受已結案；本輪完成 main 雙邊同步、固定來源建置及 server2 staging。**剩一批正式維護窗工作**：最新正式保全與遷移、唯一 sender 交接、發布後原群對照。正式切換未執行，`releaseEligible:false`。本輪準備／文件範圍 `none`，正式多群切換範圍 `both`；Beta 預覽保持。

## 固定來源與 main

核准應用來源 **`c87c3a2d164aa858cb8cdbc994d5ac643186851d`**。main 由 `3e5a4e416290bd22ebd47ba4ac3a6e84c4c744de` 快轉至此提交，git.dan.tw 與 GitHub 的 main 完整 SHA 都已核對，沒有 force push。origin 抓取／發布倉庫維持 git.dan.tw；本機精確 SSH URL 映射使用已核對的直連入口，避免公開 DNS 的 SSH timeout。

`deploy/check_release_source.py --commit c87c3a2d164aa858cb8cdbc994d5ac643186851d` 通過。與 P6 產品 `8a8be86ec78b70619981e78f269b6e1a903b21ba` 的差異僅六份文件；應用、依賴、案例及建置來源一致，沿用 **424 檔／6,823 項全 PASS、0 failed／pending** 與原群逐項接受證據，沒有另稱本輪重新跑完全部測試。已從整合後 main 建立 `codex/multi-group-cutover-20261221-v1`，舊整合分支停止開發。

## 已驗證產物

全部從該完整提交的乾淨 archive 建置；web／bot 使用 Linux amd64、Node 22.22.3／npm 10.9.8，原生 `verify --execute` 通過，檢查僅執行版本查詢、記憶體 SQLite 與 sharp ABI。

| 產物 | 傳輸包 SHA-256 | manifest SHA-256 |
| --- | --- | --- |
| web | `c0ade32f48314bd32172f82c65995b8903cfea61581bf051a6d771af2d2e433a` | `7a3d690038c012ae58760b2d62499ea91a002e10e11e96204eaa71534ec7256c` |
| bot | `192590bdc95605745dfa2cad592fd2d9af3af7398964800c68c7a149eca2ad8c` | `a45292e05cd87ff80986e47bfa1894a28dc5e87848849329f36359a7df5c5505` |
| tools | `ed3cbb8d636acc08768d544354c535972895509e7e181060d50d2ef1e3a633c7` | `c89d3850241ade48c33afdae2bc73efed14de52aa1a92ade24094410171f160b` |
| frontend | `fa69395a0bfd1003c20b9605870a5ac7992d5d1b371cc038d477e26ae1e3cded` | `e1b01e7730172c5ac448a4149b5fdfaa7450b91e3be15aeb5c754ec386aedae2` |

前端 API pin 為同一 `c87c3a2d164aa858cb8cdbc994d5ac643186851d`，PWA build ID `7e0bddc68bdecdd50ff90e4203f8e25d230223eb0cb8483f423eb01ae2cf2728`，manifest 共 886 檔。本機以完整 `npm run build:frontend` 通過契約、browser bindings、生成檔、完整 rebuild 型別與 Vite 建置；採用已逐檔／權限／連結摘要核對的相容共用依賴，保留 archive 自己的 `@qgroup` workspace，沒有再执行 fresh npm ci。建置前後依賴摘要一致，主 checkout／Beta／依賴提供目錄沒有被修改。

遷移包包含固定來源的 `migrate-original-group.mjs`、`group-rollback-checkpoint.mjs`、相鄰 Python 檔案保全工具及 source pins；esbuild 0.27.0、186 個 Git input pins，另將 opencc-js 1.4.2 依固定 lock 的 sha512 核對原 tar 及實際 bundled inputs。包只外部引用 web 的固定 Node／production dependencies，沒有第二份 Node。實際 compiled CLI 驗證拒絕錯誤 input pin，保留 sessions、pending／sending、原 source SHA、sequence 5000 及兩個外部檔；compiled checkpoint 完整核對保留候選最新活動寫入。這是最小隔離 fixture，沒有真 QQ 或正式授權／待送資料。

## server2 staging 與正式現況

四包已逐 SHA 傳至 `/opt/qgroup-cutover-staging/c87c3a2d164aa858cb8cdbc994d5ac643186851d/{web,bot,tools,frontend}` 的新目錄，實際解包核對。`qgroupsvc` 可讀取四包；web／bot 原生 execute verifier、前端 API pin／全部檔案及 tools manifest／檔案核對均通過。遷移工具的 `node_modules` 明確連至同一 staging web 的固定 production dependencies；`qgroupsvc` 實際 CLI 的錯誤 input pin 拒絕及 checkpoint import 亦通過，沒有開啟正式 DB。前端 staging 將公開程式檔 normalize 為目錄 0755／檔案 0644，避免本機 manifest 的 0600 造成讀取拒絕；原 tar／摘要保持。傳輸後的重複 tar 已刪除，原不可變 tar 保留於建置機或本機私人證據。staging 沒有指向 `current`，没有啟動候選或修改正式資料、配置、憑證與授權。

2026-12-21 **09:16:26（Asia/Taipei）** 正式唯一 sender 唯讀核對：web／frontend 仍為 `e81da5c9845dc4dc88f65ce2136f5606df91125b`，bot 仍為 `867e40008afbc4817bcfc62d06fa68cc080d096e`；原 web PID 3829473、bot PID 1391792，NRestarts 0，同 DB inode，只有原 bot 持 owner WRITE lock。outbox **430＝pending 6＋sent 394＋skipped 30**，6 pending 全未到期，retry_at 非空 0。這是當時快照，維護窗再取值；不沿用較早 426／4 pending。

## 失敗與證據界線

server4 frontend v2 誤套原生建置的 1 GiB heap，v5 的 2 GiB 也不足以完成包含全部案例的型別檢查，兩次 OOM／FAIL 保持。v2 的 wrapper 在 subprocess 失敗前未轉印 stdout，官方 TemporaryDirectory 已移除失敗展開樹，保全缺口明列；v5 保存完整 stdout／stderr 及失敗來源，不能把後續本機成功改寫成原失敗已通過。未改原案例、型別規則或期限取得成功。

私人準備腳本的早期 syntax／runtime 路徑、workspace／dependency 解析及 staging 的 SSH 入口／舊 Python `filter` API 與前端 staging 服務 uid 讀取失敗另保留；接受結果分別為 tools v10、local frontend v1、staging v4、server2 tool binding v2。正式來源與原驗證結果沒有被這些修正覆寫。

## 最後一批的放行條件

1. 明確核准正式維護窗、固定版本組合與可回退包，再依[切換計畫](multi-group-cutover-plan-20261221.md)停止原 bot／web，驗 owner lock 釋放並建立最新 fenced SQLite、圖片、ledger 與授權／在途操作保全。
2. 在同一來源建立並逐表核對 schema 22 candidate；原 QQ app／目標／政策與 binding／handover／delivery contracts 必須具體驗證。原群 admin 不默認取得 `group_operations`；若使用該 API 建立交接，操作身份及其平台授權須另外核准。原單群 maintenance fallback 只保全啟動／政策語意，**不能代替 delivery 的顯式綁定／交接**。
3. 成套安裝、先 web 後唯一 bot 啟動，核對正式版本、授權／回執／草稿、待送／不確定結果、原群全部操作與 timer 恢復；任何偏差保全原結果並走最新 checkpoint 回退。更新正式發布紀錄與服務總覽後才結案。

本輪私人索引位於忽略版控的 `artifacts/private/current-original-third-batch-20261220-v1`：`p7-main-integration-20261221-v1.json`、`p7-release-source-20261221-v1.json`、`p7-build-web-20261221-v2.json`、`p7-build-bot-20261221-v2.json`、`p7-build-tools-20261221-v10.json`、`p7-build-frontend-local-20261221-v1.json`、`p7-staging-20261221-v4.json`、`p7-server2-tool-binding-20261221-v2.json`、`p7-builder-retirement-20261221-v1.json`；P6 原索引保持。建置機退役已核對的 web／bot／tools 展開副本、可再生 npm cache，失敗 frontend v5 完整 bytes／mode／owner／奈秒時間／xattrs 經兩次獨立實際還原後封存，實際淨減 **948,654,080 bytes（904.71 MiB）**；原 FAIL 不改記。未知用途的舊建置 tar 保留並標示待查。本機 frontend 重複展開檔亦在 server2 實際還原及完整 tar bytes／mode 核對後退役。全專案本機清理與實際差額由本輪私人 closure 引用，不嵌入整份歷史清單。
