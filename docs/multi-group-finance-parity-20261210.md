# 2026-12-10 原款項與結算表單延續

功能評估範圍 `both`，本文範圍 `none`。只有本機功能分支修改與隔離驗證，沒有推送、合入 main、部署、正式資料寫入或 QQ 投遞。原群全部操作一致的門檻、schema 20 正式 startup guard 及 `releaseEligible:false` 保持。

## 固定來源與修正

基準為唯讀核對的正式 `4563395fff44e62e88a6292f73377dd904b68328`；沿用 **2026-12-10 08:22:37.459747（Asia/Taipei）** 清理一致性副本，117 份 DB／ledger／媒體的來源證據保持。DB SHA256 為 `f258a3e2655bd281a65103e44b5ee9318d1c83200ed5a06d9a9775aaddb93f47`。沒有更新正式版本核對時間或重新擷取正式資料。

修正固定為 `0fcbff05a2b79efae193dc8721c2879211daedd3`。工作從唯讀核對的 main 建立獨立 `codex/multi-group-finance-parity` 分支，逐項納入已驗證功能依賴；不在已整合的 Bot 分支繼續開發。

- 凍結 `rebuild_v2` 原群來源保留原款項及結算預覽 token；新增群仍使用群 token。只重用原純 token formatter，業務資料、活動、名冊、付款身份與計算仍來自群 SQL。
- 原群款項與結算保存保留原 request signature、完整回應及回執時間格式；同 requestId、不同內容保留原拒絕代碼與提示。新群仍使用群簽章。
- 來源身份只選擇 wire protocol。Origin、CSRF、account／group scope、目前活動及命令權限、revision、預覽內容與回執 linkage 仍完整核對；重送及結果查回重驗目前權限，不猜測採用不可判定的舊回執。
- 移除原群預覽測試中替換 token 或明確容許 token 不同的斷言，直接比對完整原結果。新增群使用舊格式 token 必須拒絕，而且不寫入業務或回執。

## 實際副本原始對照

原、新使用相同副本、初始狀態、時間、測試身份及輸入，候選只遷移原群。沒有正規化 token、回執、錯誤或資料表內容。

最初乾淨 `5abb9b6` 的 v1 為 **360 個觀測：265 一致／95 偏差**。其中 68 個款項、5 個結算成功預覽的 token 不同；原版可提交的兩種舊表單在候選均被拒絕為 409，造成回執、重送、後續資料等差異。這輪失敗及原始差異保留。

修正後 v2 的同 360 個觀測全部一致；v3 另加入原版已提交成功、回應遺失後才遷移的結果恢復。最後 v4 在上述乾淨固定修正提交重驗，**514／514 全部一致**：

| 範圍 | 對照結果 |
| --- | --- |
| 款項及結算讀取／預覽 | 73 個實際可成功預覽，完整原 token 一致；其餘拒絕亦逐項比較 |
| 舊未提交表單 | 款項及結算各一個實際有效表單，保留原預覽後提交，完整成功結果一致 |
| 回執與重送 | signature、response JSON／status、時間、原 requestId 重送、同 key 改內容與過時表單拒絕一致 |
| 切換前已完成但結果遺失 | 原版先完整提交，再遷移；款項與結算各一個結果／回執恢復一致，兩份 DB 重送前後摘要不變 |
| 資料內容 | 每個寫入／切換情境對照原 72 張群表全部原欄位及順序，無改寫後比較 |

上述都是隔離的受控操作；`capturedPendingOperation:false`，不是擷取正式進行中的操作。DB source 始終不改寫，只有原群、FK 有效、fetch 為 0。沒有向正式服務提交表單或啟動真實投遞。

## 回歸與來源證據

最終相關回歸 **7 檔／99 項通過**，涵蓋原預覽／表單、款項各類操作、結算分攤及圖片、群隔離、現行權限與撤銷、回執及 journal 投影。獨立工作樹有自己的依賴及 cache，私人設定只固定本樹 domain 解析；期限與斷言未放寬。首輪新增測試錯把原回執時間寫成不含 `+00:00`，19／20 通過；改為原精確格式後整輪通過，失敗輪保留。

TypeScript rebuild、API／Bot 建置均退出 0，451 HTTP operations／227 browser bindings 通過。五個 source pins、46 個受影響 operation 的來源依賴已審查；補充原群協定條件，modes、必要 headers、operation IDs 及 `requireAllOperations:true` 保持。`permissionBindingsComplete:false` 保持。

整合至本機主功能工作樹後，原 `vitest.rebuild.config.ts` 的款項／結算、授權、HTTP 邊界及 Bot 回歸 **20 檔／222 項全部通過**，83.60 秒。沒有合入 main、推送或部署；完整回歸另以 `full-regression-v6.log` 記錄固定來源與最終結果，未完成前不計成功。

乾淨提交的 **2,642 個 Git blobs**、固定 Node 與全新建置的 **17 個入口／引用檔案**已逐項核對，私人 `finance-fixed-source-v1-checkpoint.json` 保存完整摘要與清單。封存為本機驗證產物，不是正式發布包。修正前完整 v5 的 357 檔／5,232 項成功不包含此修改，不能冒用為本修正的完整回歸。

## 剩餘發布阻擋

本輪只證明所列原表單及完成結果在 scoped HTTP 流程延續；原 namespace adapter、cached 舊前端、瀏覽器草稿 bytes／入口、全部款項與結算操作、正式身份、所有舊未知結果仍須驗證。原 session／匿名入口、管理／救援、PIN／QQ 找回、完整 B01–B15、Bot 綁定／設定及 pending／retry／sending／uncertain／sent／simulated 交接、實際版本組合、升級與回退亦仍阻擋切換。

私人主證據為 `artifacts/private/group-single-parity-20261210-v1/finance-forms-report-v4.json`、`finance-fixed-source-v1-checkpoint.json`、`finance-related-v3.log`。v1 失敗、各中間輪、原始輸入／比較與差異全部保留於忽略版控目錄；資料與身份不公開提交。
