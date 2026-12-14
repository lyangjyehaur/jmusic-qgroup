# 原群目前資料格式與訪問功能保全

本機實作範圍 `both`；文件 `none`。功能分支 `codex/multi-group-current-schema`，本階段修正基於完整 `e2485345333da9ab7e3c0f770fcc0bd2c419ac39`，已在本機整合 main `369954385d3ea2fb53572955ba400a6b87ee1b82`；整合 tree `a3fda6a78a53a2ba0afe211a4ff186c46709914f` 與預演一致。本次提交固定 rollback 驗證修正與四項新增拒絕測試；固定提交完整回歸仍待驗證。未推送、合入 main 或部署，`releaseEligible:false`、`fullOriginalAcceptanceComplete:false`。

2026-12-15 **00:30:31（Asia/Taipei）**，六檔完整專項 **361 PASS／0 FAIL／0 pending**：357 原案例與 4 新案例集合逐項核對，原完整回歸的 60 個失敗全部涵蓋並通過。標準設定、一個 worker、不並行檔案、原 5,000ms 期限與既有斷言保持，來源及原完整失敗報告前後摘要保持；私人 `bounded-stage-f1__6pze` 保存完整 JSON／log、來源 manifest 與結果，runner 實測高峰 25,587,712 bytes，成功暫存已清除。這是提交前專項，不是新固定提交完整回歸或全部原群操作驗收。

修正 public package 每次依 state → media → history 完整驗證，只由私有 history comparison 重用當次完整驗證；public standalone history 仍重新驗證 state。media 後及 history 後核對 state 完整 shape、版本、Buffer 類型及本次產生的全部 state digests，拒絕驗證中改動，不信任 caller report。decoder 只在當次完整驗證後走私有 canonical serializer，沒有 export bypass 或 verified flag。四項新增案例涵蓋曾驗證後修改、media 讀取中修改與非 canonical bytes；`bounded-stage-zfv6oofu` 的真 mutation 失敗保持，補 guard 後 `bounded-stage-8iviu8se` 五項 smoke／兩套 TypeScript 通過，再完成上述361項。

前階段 2026-12-14 **23:50:43（Asia/Taipei）**，草稿五檔專項完整結束：292 原案例與 2 新案例的集合逐項相同，**284 PASS／10 FAIL**；原完整回歸的 60 個失敗全部涵蓋，本輪其中 52 PASS／8 FAIL。10 個失敗均為 rollback-board-history 的原 5,000ms 逾時；沒有放寬期限或刪減斷言，原 6,585 項完整回歸的 60 個失敗及歷次重驗失敗全部保持。私人 `bounded-stage-0ossdmvi` 保留完整 JSON、log、來源 pins 與失敗暫存引用。codec 草稿移除 decoder 當次完整驗證後立即重複的驗證，public encoder 仍重新驗證可變輸入，decoder 仍核對完整語意與 canonical bytes；兩項新增拒絕案例通過。本輪尚未通過新固定來源完整回歸，不能據此切換。

兩套 TypeScript 與 454 HTTP／228 browser binding 靜態檢查有草稿通過證據；HTTP 仍回報 `permissionBindingsComplete:false`、`openapiComplete:false`，不是全部權限或 OpenAPI 驗收。23:40:44 正式唯讀核對實際 web／frontend 仍為 `f88bd09f7cb2c5af45a55f287e91380816a6ac7d`、bot 為 `276a29cc34b1c3621c55b67d34385ea1d46e1e15`，兩邊各 8,442 檔 manifest／mode、固定 Node exe／cwd 與單群 schema21 保持；不是候選 Linux 啟動或交接證明。

configured origin 與 GitHub 的遠端 main 唯讀核對均為完整 `369954385d3ea2fb53572955ba400a6b87ee1b82`；canonical git.dan.tw 路由核對失敗，Git 設定未修改，也沒有推送。最新同一清理副本為19:44:01擷取；較早 auth／PIN、public／bot／outbox／browser 等局部對照只適用其明確固定來源，不冒稱目前草稿全部原群操作完成。以下19:27及更早段落保留為歷史證據。

目前正式單群schema21與先前候選群21碰撞，導致原正式副本無法啟動／遷移。候選改用群22，兩個離線遷移入口明確接受已核對的單群19／20／21，拒絕實際已有groups的來源。保留目前訪問記錄全部資料、rowid、序號及trigger；歷史沒有訪問表時只新增空全域表，部分／孤立schema先拒絕。歷史單群20的備份、收據及舊資料讀取器仍受支持。

保留main的新全帳號及舊單帳號訪問查詢、頁面連結、原登入後記錄與面板限制語意。原群查詢以不可替換的原群綁定限定帳號、稱呼與metadata，其他群帳號／管理權及公開群提示不能取得原群權限。原管理者的現有角色撤銷會立即使權限失效，scope／CSRF仍使用原角色版本。

2026-12-14 19:27:16.692（Asia/Taipei）核對兩套型別、454 HTTP契約及瀏覽器綁定，實際20檔／217項全部PASS、0 FAIL／pending。全部2,819來源路徑的內容／mode在整輪保持；獨立逐項與實際檔清單核對通過。私人候選 `bounded-stage-x96vi05o` 保存原JSON、log、指令及摘要。先前同217項的10個失敗、草稿型別失敗及選錯工作根目錄的3檔39項均保留；不把舊來源通過冒稱新來源驗收。

沿用2026-12-14 17:52:10.889的實際正式276清理副本，單群21→群22對照113表／9,112原rows／68,472欄位值，全部原資料、rowid、排序、序號与訪問schema保持；兩種runtime辨識及舊碰撞群21拒絕通過。私人主工作目錄 `bounded-stage-21m2fx5k` 保存完整逐表摘要，副本SHA `8d8c48eeeece7879c471202b9e61f4d9a72eeb689eac6a273544b649e15422ad`；獨立展開及runtime副本成功後立即清理。第一版表數準備錯誤失敗保持。這是指定舊時點副本的遷移通過，不是最新正式全部操作對照。

19:32後另直接引用已保全的18:20:11.040896清理副本，沒有重新下載或常駐第二份資料樹。新的state SHA `0081b716219a85f0f91faea5e41e1327673442260984f40d23bcae2eb16f6494`，再次完成相同113表／9,112rows／68,472欄位值、序號与runtime核對，原manifest／資料bytes保持，暫存成功後立即清理。主工作目錄私人 `bounded-stage-j52g3y89` 保留完整索引。此副本擷取時正式來源仍276，最新正式版本組合與在途狀態須再刷新，不能冒稱發布後全原群驗收完成。

ed8的405檔／6,546項完整回歸全過只屬先前來源。此輪尚須固定新提交的完整回歸、刷新最新清理副本、原瀏覽器／草稿／在途授權與未知結果、B01–B15及待送／重試／不確定投遞、實際Linux版本組合與新寫入回退的完整對照。任何偏差或未驗證項目繼續阻擋正式切換，依[原群一致性規則](multi-group-single-group-parity.md)驗收。

容量上限仍是全部工作樹5 GiB、artifacts3 GiB、快取128 MiB，每階段512 MiB；不用上限解釋需求。此輪沒有新增工作樹、依賴或整份原生包。全部歷史資料的長期必要性仍未證明；主要1.21 GiB內容庫已保存精簡owner用途待核對索引，不能把有效還原引用當成用途核准。結尾容量與實際差額另存私人索引，見[容量必要性](project-disk-necessity-20261213-current.md)。
