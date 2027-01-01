# Beta 參加人員成分與報名操作

2027-01-01 10:50:04（Asia/Taipei）在 server2 切換前端，2027-01-01 10:50:39 完成核對。發布範圍為 `web`（frontend）。文件同步為 `none`。

點頭像、姓名或共同喜好查看音樂成分。有編輯權限的人可點右側人像加鉛筆的圖示開啟表單，有退出申請時保留「處理」。未認領同行保留代報和認領操作。兩個入口分開後，返回時保留搜尋與原列焦點。

## 來源和實際版本

- 兩輪提交為 `f6fd583ab498fe9946da98189cbbb07e7befbfc9`、`01aa4e793e94c6be56b81cd87497ceac59f204af`。雙遠端 main 均已核對發布提交，通過來源檢查後從固定 Git archive 乾淨建置。
- 前端由 `aa25e8a793505df1d5acb7b760c48378d97582e6` 切至 `74c54d3483ca63d0d46359f5b11a1e09a6c4aa08`，共 1171 個靜態檔案。PWA build ID 為 `a1d444d658fd8a5d8be60df99609fbb1efa2aa424843f6274549edf041fca8cb`。manifest SHA-256 為 `7eae220f70565d48e437cc6c85a6cf68143fc04d31773459957b81ed2aac81b5`，傳輸包 SHA-256 為 `97498fe96ae1f2c2757497ddad74dc3f4f3d3b5b3f561ec74fab8a928ea49833`。
- 切換使用相同核准提交的 `deploy/frontend_release.py`，SHA-256 為 `444c577ed82b7d189f0cecd8a888a2a18f07f7d120ee0f2a18ae083a13b94675`。原生服務核對工具保留 `b6e390e5838a7a843e34a0c63e19711cbfc3798f`。
- API `6c1955691425034a9ba8b120e393e8e960ba5e61`，原生 manifest SHA-256 為 `542b3b1daa4520002e7687d6cebb13247e80cea5f320d9d3ce4525fbfaf843f2`，PID 272308。官方 bot `44ba51f5f6524f3d6295005f188b12c157348e39`，原生 manifest SHA-256 為 `7499c1c3a3ececb59833c72d56b243aa5f4770fa8906a3b6a96df5db3ef8927c`，PID 588。
- 服務的固定 Node、逐檔摘要、實際程序、啟動時間及健康狀態均通過核對。沿用[既有相容性核對](2027-01-01-wechat-bot-compatibility.json)，僅有一個正式 bot。沒有重啟、資料遷移、設定變更或投遞操作。原有 schema 22 和活動規劃擴充保持。

## 驗證

- 2027-01-01 10:47:26（Asia/Taipei）的唯讀一致性副本有 56 場活動、309 筆參加紀錄。清除正式憑證和待送工作並停用對外投遞，在隔離 API 上使用正式前端產物核對發起人、參加者和管理模式。測試涵蓋 320、390、1260 px，實測姓名、頭像、共同喜好、編輯入口和返回焦點。
- 18 個名冊與成分瀏覽器案例及 3 個 PWA 案例通過，涵蓋同名報名、退出申請、搜尋、QQ 轉址與更新提示。未向真實群組投遞。
- 公開 HTTPS 完成 158 次讀取核對，含前端版本、API 健康與版本、活動列表和詳情深連結、Service Worker、靜態檔案摘要與未登入權限。登入後的編輯在隔離副本驗證，未在正式站修改報名。

## 回退

成套備份、圖片、SQLite、刪除權威和固定檢查點摘要已核對。保留已驗證前版 `releases/aa25e8a793505df1d5acb7b760c48378d97582e6-5b848f386cd2f805`，manifest SHA-256 為 `5b848f386cd2f80555d6e0f4be6201430a1b25dffc43c0d960adcf4c88e04607`。按[獨立前端回退程序](../frontend-release.md)先核對當時 API、bot 與資料相容性，再以原包切回。保留舊版 hash 資源，不回寫業務資料。
