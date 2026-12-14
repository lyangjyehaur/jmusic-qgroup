# 原群原生活動發布與通知驗證：2026-12-12

實作發布範圍 `both`，本文件 `none`。候選固定為 `666d443c6c682fc75793be1583e4edbc5c937256`，正式對照固定為 `4563395fff44e62e88a6292f73377dd904b68328`。本階段通過指定情境的原生立即發布、草稿發布及通知對照；完整原群無感上線仍未驗收完成，沒有推送、合入 main 或部署。

## 真正偏差與修復

原群啟用 bot 時，候選的原生立即發布及草稿發布漏建原有 bot 工作；草稿發布遞補時亦漏掉原私訊。修正有效 fixture 後，保留 **9 個真失敗**，不是將設定或群政策差異當作豁免。

原群草稿業務改用私有原群 bot binding，保留原設定、目的地、通知與提醒內容／順序／dedupe。遞補使用原帳號稱呼及原排序，查詢限定原群；一般新群呼叫仍使用自己的設定與名冊。另一群不能借用原群已保留的目的地，包括原目的地停用的情境。

## 固定來源與一致性副本

2026-12-12 **01:19:21.357271（Asia/Taipei）** 從正式環境唯讀擷取清理一致性副本：81 帳號、39 活動、206 報名、4 時間投票。刪除權威及套用紀錄一致，正式登入／授權憑證、回執與待送工作清除，通知與外部投遞停用。含 manifest 共118檔；DB SHA256 為 `176f4ac4d384ae37a7ca723cb6e114e6db30e3d96831f3a76d281a8700b2a04e`。私人資料不提交或公開。

**01:35:26.177032** 另唯讀核對兩個實際正式原生包：web／bot各 **8,442檔**的 manifest、bytes／摘要、mode與內部連結，release-source、current、Node v22.22.3、實際程序 exe／cwd 及不變 MainPID一致，仍為固定正式來源及 schema19。未遍驗前端或外部服務，不當作完整版本組合驗收。

候選在乾淨目錄由完整 SHA 串流封存；**2,733 Git blobs／mode**及 **17個全新 API／bot runtime檔**核對通過。workspace綁定只指向自己的來源，外部依賴沿用固定 provider。未建置前端或正式發布包。

## 行為對照與相關回歸

同一副本、初始狀態、輸入、時間、設定及亂數，固定正式版與候選共 **30,558觀測／0偏差**：**256次完整 HTTP**（status、全部headers、原始body bytes），以及 **30,302次原109表的原欄位與按rowid排序的列比較**。壓縮觀測另獨立解壓、重計分類與完整 logical digest。 此比較當時沒有選出rowid值，不能當成rowid值保持的證明；後續活動恢復階段補上明確rowid比較，發現並修正遷移重建表時重新配置rowid的問題。原觀測與本階段結果保持，沒有改寫歷史失敗。

- 全部81帳號嘗試原生立即發布，**75次成功**，各有重播及不重寫斷言；全部39個既有活動嘗試原生發布，**1次成功**，其他原拒絕結果一致。
- null／明確 bot目的地 × active／suspended／left 共6組，保留立即發布、草稿發布、待補遞補、原帳號稱呼、群通知／私訊、建立識別唯讀、重啟與重播；不要求原帳號重新加入，membership不改寫。
- 2組可選bot失敗保持必要業務／回執，2組本機固定正式版生成的 frozen native回執遷移與重啟後唯讀承接。

HTTP自動Date與原限流store的取時在生成前由私人preload控制，固定Node／store來源核對；沒有正規化回應、改限流或排除資料欄位。受控輸入及frozen回執在隔離副本生成，**不代表真實正式未完成請求或投遞交接已驗收**。外部呼叫0、正式業務寫入0、QQ訊息0。

相關 **9檔／277項**全部通過，包含一般群草稿／名冊／報名／稱呼及另一群目的地隔離。兩套TypeScript及 **451 HTTP／227 browser綁定**有通過结果；最後補充隔離測試後另重驗rebuild型別。這些不當作最新候選完整回歸或全部bot功能驗收。

## 失敗證據及即時清理

首輪新增測試88／99；fixture需按原規則遞增profile revision、提供發布confirm／acceptConditions及正確activityBot設定。修正fixture後重現9個真通知缺口；應用修復後11項重驗通過，88項未在該窄重驗執行，另以完整相關277項驗證，不將skip記成通過。

直接比較v1完成30,558觀測／0偏差，但最後發現載入的preload沒有限流取時記錄，結果保留為未完成。v2只修正私人preload載入，完整重跑通過；兩批觀測的logical／gzip摘要相同，v1仍不改記成功。首次退役腳本因保護紀錄同名拒絕，未移除資料；改用新的紀錄名重驗，原拒絕保留。

來源／runtime **2,750檔**與副本 **118檔**全部實際還原，核對內容、必要metadata及獨立inode；原tar/gzip亦實際重建完整bytes／SHA／mode，再共用既有內容庫並立即退役展開。來源與snapshot的相鄰 `.packed.json`須先還原才可再用舊驗證器，用完立即退役。

退役子階段全專案配置區塊淨減 **64,327,680bytes（約61.3MiB）**，含新增引用，並非整個功能階段的淨回收。退役後約 **3.66GiB／2.51GiB artifacts／0快取**；本輪新增唯一來源／資料與壓縮證據，較前階段結束另增加約8.3MiB，最後文件及私人紀錄再納入結束檢查。剩餘歷史內容仍未全部證明長期必要。

私人主證據在active checkout的 `artifacts/private/original-native-publication-20261212-v1/`：`native-publication-fixed-v2-report.json`、`independent-evidence-seal-v1.json`、`related-v2.json`、固定來源checkpoint、正式逐檔核對及退役結果。比較成功runner `bounded-stage-vt2h9zyx`，退役成功runner `bounded-stage-d86h67hg`；首輪比較／fixture／退役失敗保持。

## 尚未完成的發布条件

沿用前階段入口metadata **233／245、12缺失、0 option偏差**，本輪未重新盤點。activity、invitations、participants、personal、settlement、finance的inspect／retry仍缺。完整原生／瀏覽器／草稿、登入／PIN／QQ授權、B01–B15與待送交接、checkpoint、版本組合、遷移／切換／回退及最新完整回歸仍待驗收。schema20正式啟動守衛與 `releaseEligible:false`保持，rehearsal不是發布模式。

