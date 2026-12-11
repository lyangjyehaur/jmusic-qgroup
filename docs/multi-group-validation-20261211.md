# 原群無感切換：2026-12-11 驗證進度

全部原群操作一致才可正式切換；任何偏差或未驗證項目仍阻擋發布。依[原群单群一致性驗收](multi-group-single-group-parity.md)執行，不能用單元測試或入口盤點取代逐項對照。

## 磁碟清理

發布範圍 `none`。嚴格空間規則與按需還原方式已寫入 [AGENTS.md](../AGENTS.md)，新增三個 maintenance 工具；Vitest 停用持久模組快取，不變更測試期限與斷言。

相同配置區塊盤點的專案與 Codex 工作樹為 **19.461 → 9.059 GiB**，減少 **10.403 GiB**。另有未變更的 WorkBuddy 工作樹 0.333 GiB；全部登記工作樹 9.383 GiB、artifacts 7.602 GiB、快取 0、磁碟可用 12.123 GiB，預算檢查通過。配置區塊差額不等於 APFS 實際釋放量。

移除可重建快取、未使用的重複依賴與下載種子；不可變產物逐檔去重／壓縮。29 份舊來源以完整 bytes／mode／links 封存；33 份歷史 Docker 包保留精確解壓 tar，原 gzip 外包裝只保留來源摘要。正式原生壓縮包與必要回退包保留。

獨立核對 v33 全部 **20,970** 筆證據、29 份來源封存、33 份 Docker tar 還原、最新 2,697 Git blobs／17 份原生產物及原 117 檔資料副本。私人清理紀錄位於 `artifacts/private/disk-cleanup-20261211-v1`，不提交資料或測試身份。

## 圈子 worker 來源審查

本階段發布範圍 `none`，只更新審查摘要。運行來源仍為 `fa18ded044396ce34ef0761ff0c92c7c678a9c47`；圈子實作變更的整體影響仍按 `both` 驗收。

原 HTTP／browser 檢查失敗源於兩個過期摘要：`apps/api/src/music-circle-task.ts` 與 `packages/contracts/package.json`。實際修改只是匯入既有圈子 subpath、改為 type-only domain root import，以及在隔離 worker 中封裝相同 Zod；演算法、身份驗證、空環境、資源限制與原五秒期限不變。核對原／指定群兩條圈子路由及既有 contract／domain re-export 後更新兩筆摘要，沒有略過來源漂移檢查。

全部 **342** 個來源摘要相符，operation 描述與邊界綁定不變。重新生成後 **HTTP／browser 產物 bytes 不變**；**451 HTTP 契約／227 瀏覽器綁定**檢查通過。`permissionBindingsComplete:false`、`openapiComplete:false` 保持。原失敗 log 與新的來源審查／生成／檢查紀錄均保留於私人一致性目錄。

## 原報名預覽及提交修復

發布範圍 `both`。固定正式來源 `4563395fff44e62e88a6292f73377dd904b68328`、候選運行來源 `fa18ded044396ce34ef0761ff0c92c7c678a9c47`，使用同一 **2026-12-10 11:37:10.315049（Asia/Taipei）** 的117檔清理副本對照33個實際活動／78個帳號。baseline **883觀測／608一致／275偏差**：269個成功preview的token被groupId再雜湊，另6個auth／path拒絕被提前body解析改為400；545個原表投影一致。全部headers及原body bytes比較，未正規化，外部呼叫0，退出1保留。

原網址改用共用retained registrar與不可偽造原群binding；preview保留原token、memberWrite／activity access／body／revision順序。新helper重用原pure registration plans，SQL限定原群，保留原account名稱／排序、報名與退出、audit／通知／bot optional savepoints、原global receipt／signature／UUID與frozen重試承接。新群handler及namespaced token未改。

初步相關 **4檔／51項**全部通過，含切換前preview提交、原收據／重試／結果找回、退出通知、suspended membership不重新加入、global key衝突及required receipt ABORT／IGNORE回滾；原／新群報名回歸同輪執行。兩套型別、451 HTTP／227瀏覽器契約及error compiler通過；343個source pins全部核對，5個原報名邊界描述／依賴更新，完整permission驗收仍未完成。初次型別unused import失敗修正，不改測試期限或斷言。

乾淨候選 `fe6d30aa9bc804c60a8bc32303c242a025021a70` 已核對 **2,703 Git blobs／17 全新原生產物**及固定 Node v22.22.3；只有 API start 產物相較 fa18ded 改變，其餘16份相同。前端未重建，非正式發布包，schema 20 startup guard 保持。

同一副本完整 raw 重驗：preview **883／883**、報名整流程 **225,618／225,618**、合法編輯補驗 **33,477／33,477**，三批合計 **259,978** 觀測、0偏差。整流程含33個活動／78帳號、150人各6個action、報名／候補、同UUID重試、結果GET／重啟、原表與受控bot queue；其中edit輸入150次被原版與候選同樣以INVALID_PAYER拒絕，另外使用合法付款歸屬補驗150次成功編輯。5份frozen收據由本機原版建立後遷移，ended／suspended membership仍可重試，不重做加入；不是正式待辦交接驗收。

獨立串流核對全部comparison／wire、原始SHA／狀態／headers／bytes、source／產物／副本／Node及script／log／report摘要。整流程原report將5個membership isolation觀測算入httpComparisons；另保留獨立更正：**3,253 HTTP／222,360 原表／5 isolation**，總數與0偏差不變。初輪驗證器變數衝突在23,635項後中止、原baseline275偏差及independent首輪metrics標籤拒絕均保留；沒有覆寫為成功或調整產品契約。

完成核對後只透明壓縮16份comparison／wire證據，完整bytes／SHA／mode與路徑不變，配置佔用減少 **141,115,392 bytes**。上一個67007be展開來源已逐檔封存並按需還原；只保留fa18ded與fe6d30a兩份展開候選，共用依賴provider保持。最新預算檢查9.44 GiB／artifacts7.66 GiB／可用12.00 GiB通過。新版完整回歸正在固定fe6d30a archive上執行，不能冒用較早f9949b49的全套結果。

私人紀錄為 `original-activity-registration-preview-fixed-v3-report.json`、`original-activity-registration-flow-fixed-v2-report.json`、`original-activity-registration-edit-fixed-v1-report.json`、`original-activity-registration-independent-v2.json`與metrics correction；來源review及所有失敗log保留。原群本階段對照完成，不代表全部原群操作已驗收，`releaseEligible:false`。

## 尚未完成

報名預覽／提交與切換前 token、三個 invitation／claim／delegation preview、23 個 legacy check／inspect／retry、真實 checkpoint 規則、瀏覽器快取草稿／OAuth／PIN、完整 B01–B15 與投遞交接、最新完整回歸、實際 web／bot 版本組合、migration／cutover／rollback 含後續寫入，以及最終最新清理副本均須完成。metadata options 的 219／245、26 缺失不是功能驗收結果。

目前未推送、合入 main、部署、正式寫入或真 QQ 投遞。schema 20 startup guard、`releaseEligible:false` 與 active goal 保持；磁碟清理完成不代表無感切換已達標。
