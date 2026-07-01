# 線下資訊競賽專用免登入即時留言板 (雲端免伺服器版 - CollabSync Serverless)

本版本專為方便參賽隊伍設計。**完全不需要在本地架設伺服器**，不需要下載 Node.js，不需要執行 `npm install`。您可以直接雙擊開啟 `index.html`，或者將其託管於任何免費的靜態網頁空間（例如 GitHub Pages、Netlify 或 Vercel），即可獲得一個點擊連結即可使用的即時通訊留言板。

---

## 🚀 核心優勢 (雲端免伺服器版)

1. **零安裝、零配置**：雙擊 [index.html](file:///C:/Users/emill/offline-contest-board-serverless/index.html) 即可直接在瀏覽器中使用，免去所有命令列與環境建置。
2. **免伺服器 (Serverless)**：利用免費且穩定的公共 MQTT over Secure WebSockets 傳輸通道。
3. **客戶端 AES 加密**：所有訊息與程式碼在傳送前，皆會在瀏覽器端使用您設定的 **四位數房間碼** 進行 AES 對稱加密。即使資料傳輸經過公共 MQTT Broker，其他人也絕對無法解密與竊聽，完美保障競賽防弊隱私。
4. **自動歷史紀錄同步 (Peer-to-Peer Style Sync)**：當新隊員輸入相同的四位數房號進入房間時，系統會自動在背景向已在房間內的隊友要求同步歷史訊息，並將訊息載入瀏覽器記憶體（RAM），關閉網頁或離開房間時即自動徹底銷毀。
5. **備用傳輸通道**：內建自動網路切換機制。如果預設的 EMQX 通道不可用，系統將在 7 秒內自動無縫切換至 HiveMQ 備用通道，確保在比賽的各種嚴格網路環境中皆能順暢連線。

---

## 📂 檔案結構

```text
offline-contest-board-serverless/
├── index.html         # 靜態網頁主頁面 (引入 CDN 庫: CryptoJS, MQTT.js)
├── style.css          # Cyber Tech 暗色系科技風與毛玻璃美學樣式
├── app.js             # 雲端傳輸通道邏輯、AES 加解密與歷史紀錄同步協議
└── README.md          # 本說明文件
```

---

## 💻 使用指南

### 方式一：直接在本機雙擊開啟 (最簡單快速)
1. 直接在檔案瀏覽器中對著 [index.html](file:///C:/Users/emill/offline-contest-board-serverless/index.html) 快點兩下，即可在瀏覽器開啟。
2. 輸入您的暱稱，點擊「**創建新群組**」生成 4 位數房號。
3. 點擊房間代號旁的複製按鈕，會複製如 `file:///C:/.../index.html?room=XXXX` 的網址，將此網址（或房號）傳送給同隊隊友。
4. 隊友在自己的電腦上開啟該連結/檔案，輸入暱稱後點擊「**加入**」，即可開始傳遞程式碼與指令！

### 方式二：託管至免費靜態網站服務 (最推薦，適合比賽直接點網址)
您可以將 `index.html`、`style.css`、`app.js` 三個檔案上傳到：
*   **GitHub Pages** (免費且極其穩定)
*   **Vercel** (免費且佈署快速)
*   **Netlify** (免費且簡便)

上傳後，您將會得到一個專屬的雲端網址（例如：`https://username.github.io/collabsync`）。
在比賽現場，隊伍只需要**直接點擊該網址**即可使用，不需在現場下載任何檔案或執行任何指令！
