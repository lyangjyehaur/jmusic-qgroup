# 原群邀請恢復：局部回歸進度

日期 2026-12-12。實作發布範圍 `both`，文件與本機維護範圍 `none`。功能候選為 `32f93df1d053661acf5a2aff5e5c964032113f81`；只作本機提交，沒有推送、整合 main、部署、正式業務寫入或 QQ 投遞。

原群 registrar 接回原邀請 inspect／retry，涵蓋名冊邀請建立／接受、協辦與交接邀請建立／接受，以及邀請與角色撤銷。原群 SQL 明確限定群組，沿用原帳號稱呼、權限與解析順序、完整 review token、opaque receipt、交易及 optional bot savepoint；已保存的正式原回執只讀核對，不採用或重播。這些行為已有局部測試，但尚未完成本階段固定正式版對照。

23 檔 **677 項相關回歸全部通過**，包含新邀請恢復 91 項，以及原活動、native 邀請／交接、跨群隔離與 bot 相關測試。兩套 TypeScript 型別檢查及 451 HTTP／227 browser 契約檢查通過；契約工具仍回報 `permissionBindingsComplete:false`、`openapiComplete:false`，不能視為完整權限或操作驗收。

首次完整相關回歸為 676／677，一項原活動修改的 header 對照失敗。原報告只有 header assertion，沒有足夠資訊判定具體 header 差異，不能將原因冒稱已證實為 Date。後續將該單元比較的 HTTP Date 與限流取時固定在同一測試時鐘，並增加完整 header 診斷；仍比較全部 status、headers 與 raw bytes，沒有比對後刪除或正規化欄位。重驗 677／677。更早邀請單元的 Date、fixture 與限流失敗及原 log 均保留。

私人結果位於 active checkout 的 `artifacts/private/original-legacy-invitations-20261212-v1/`：首次 `related-units-v1.json`、成功 `related-units-v2.json`、最新 `related-checks-v3.json`；成功 bounded runner 分別為 `bounded-stage-srp9zonv`、`bounded-stage-308p_br3`。測試暫存／log 高峰 25,804,800 bytes，成功後暫存自動清除。資料與失敗證據均不提交。

**完整原群驗收仍未完成，不能正式切換。** 本階段尚未從新候選建立乾淨固定來源、擷取新的最新一致性副本、執行正式固定來源逐項比較或重盤入口 metadata。前一活動階段的 236,867 觀測及 235／245 入口盤點不能冒用為此候選結果。尚未完成的登入／PIN／QQ、browser、其他恢復入口、B01–B15、待送／重試／不確定投遞交接、版本組合、checkpoint、遷移／切換／回退及最新完整回歸繼續阻擋發布。下一階段按[原群單群一致性驗收](multi-group-single-group-parity.md)完成新副本與固定版本對照。

本輪另完成依賴與舊前端展開副本去重，詳見[磁碟清理紀錄](project-disk-cleanup-20261211.md)。不能把清理或局部回歸當成無感上線完成。
