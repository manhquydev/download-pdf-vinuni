# LearnWorlds PDF Downloader — Kỹ thuật & Hướng dẫn chi tiết

> **Mục tiêu:** Tải các tài liệu PDF được nhúng trong nền tảng LearnWorlds LMS (và các LMS tương tự dùng PDF.js + JWT) mà không cần quyền download trực tiếp.

---

## 1. Phân tích kỹ thuật

### 1.1 Kiến trúc của LearnWorlds LMS

```
Browser
 └─ Trang khóa học (path-player)
     └─ <iframe id="playerFrame">   ← PDF viewer chạy trong iframe ẩn
         ├─ PDF.js (pdf.js + viewer.js)
         └─ Canvas elements (render từng trang PDF)
```

Khi người dùng click vào một unit PDF:
1. Trang gọi server để tạo **JWT token** (hết hạn sau ~120 giây)
2. JWT được nhúng vào URL của file PDF dạng:
   ```
   https://<school>.vinuni.edu.vn/pdf-server/v2/stamp/pdf/<filename>.pdf?jwt=<JWT>
   ```
3. URL này được truyền vào **PDFViewerApplication** (PDF.js) trong iframe
4. PDF.js fetch file về và render lên Canvas

### 1.2 Cấu trúc JWT

JWT có 3 phần (base64url): **Header.Payload.Signature**

Payload decode ra:
```json
{
  "iss": "api.learnworlds.com",
  "aud": "pdfservice.learnworlds.com",
  "iat": 1780248513,
  "exp": 1780248633,
  "payload": {
    "stampPayload": {
      "server": "asia-se1",
      "account": "lwfiles",
      "container": "69c6363813ee1804621a0912-private",
      "blobPath": "pdf/1-AICB_Ngày_1.pdf",
      "preview": false,
      "ownerPassword": true,
      "contentDisposition": "inline"
    }
  }
}
```

> ⚠️ Token chỉ có hiệu lực **120 giây** tính từ lúc mở unit.  
> File thực tế nằm trong Azure Blob Storage private container.

### 1.3 Tại sao không thể chặn bằng cách thông thường?

| Cơ chế bảo vệ | Mô tả |
|---|---|
| JWT short-lived | Token hết hạn sau 120s, không thể dùng lại |
| Private blob | File không public, cần JWT hợp lệ |
| iframe isolation | PDF render trong iframe, ẩn khỏi DevTools network thông thường |
| No direct download | UI không cung cấp nút tải về |
| Content-Disposition: inline | Server trả về inline, không phải attachment |

---

## 2. Phương pháp khai thác

### Bước 1 — Mở unit PDF muốn tải
Click vào tài liệu trong sidebar. Server sẽ tạo JWT và truyền vào iframe.

### Bước 2 — Truy cập PDFViewerApplication trong iframe
PDF.js expose một global object `PDFViewerApplication` trong `contentWindow` của iframe.

```javascript
const iframe = document.getElementById('playerFrame');
const pdfApp = iframe.contentWindow.PDFViewerApplication;
console.log(pdfApp.url); // URL đầy đủ với JWT còn hạn
```

### Bước 3 — Fetch và download trước khi JWT hết hạn
```javascript
const resp = await fetch(pdfApp.url, { credentials: 'include' });
const blob = await resp.blob();
// Tạo link tải về
const a = document.createElement('a');
a.href = URL.createObjectURL(blob);
a.download = 'file.pdf';
a.click();
```

---

## 3. Tool hoàn chỉnh (chạy trong DevTools Console)

Dán đoạn code sau vào **Console** của DevTools (F12) sau khi đã mở unit PDF cần tải:

```javascript
/**
 * LearnWorlds PDF Downloader
 * Dùng trong DevTools Console khi đang xem một unit PDF
 * Yêu cầu: đã đăng nhập và đang ở trang path-player
 */
(async function LearnWorldsPDFDownloader() {
  // ── 1. Tìm iframe chứa PDF viewer ──────────────────────────────
  const iframe = document.getElementById('playerFrame');
  if (!iframe) {
    console.error('[LW-DL] Không tìm thấy #playerFrame. Hãy mở một unit PDF trước.');
    return;
  }

  // ── 2. Lấy PDFViewerApplication từ iframe ──────────────────────
  let pdfApp;
  try {
    pdfApp = iframe.contentWindow.PDFViewerApplication;
  } catch (e) {
    console.error('[LW-DL] Không truy cập được iframe:', e.message);
    return;
  }
  if (!pdfApp || !pdfApp.url) {
    console.error('[LW-DL] PDF chưa load xong. Chờ vài giây rồi thử lại.');
    return;
  }

  const fullUrl = pdfApp.url;
  const baseUrl = fullUrl.split('?')[0];
  const filename = decodeURIComponent(baseUrl.split('/pdf/').pop());

  // ── 3. Kiểm tra JWT còn hạn không ─────────────────────────────
  try {
    const jwtToken = fullUrl.split('?jwt=')[1];
    const payload = JSON.parse(atob(jwtToken.split('.')[1]));
    const remainingSecs = payload.exp - Math.floor(Date.now() / 1000);
    if (remainingSecs <= 0) {
      console.warn('[LW-DL] JWT đã hết hạn! Hãy reload trang và mở lại unit PDF, sau đó chạy lại tool này.');
      return;
    }
    console.log(`[LW-DL] JWT còn hạn: ${remainingSecs}s | File: ${payload.payload.stampPayload.blobPath}`);
  } catch (e) {
    console.warn('[LW-DL] Không parse được JWT, thử tải thẳng...');
  }

  // ── 4. Fetch file ───────────────────────────────────────────────
  console.log('[LW-DL] Đang tải:', filename);
  let response;
  try {
    response = await fetch(fullUrl, { credentials: 'include' });
  } catch (e) {
    console.error('[LW-DL] Fetch lỗi:', e.message);
    return;
  }

  if (response.status === 401) {
    console.error('[LW-DL] 401 Unauthorized — JWT hết hạn. Reload trang và thử lại.');
    return;
  }
  if (!response.ok) {
    console.error('[LW-DL] HTTP Error:', response.status, response.statusText);
    return;
  }

  // ── 5. Tạo blob và trigger download ───────────────────────────
  const blob = await response.blob();
  const sizeKB = (blob.size / 1024).toFixed(1);
  const sizeMB = (blob.size / 1024 / 1024).toFixed(2);

  const blobUrl = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = blobUrl;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);

  // Cleanup sau 30s
  setTimeout(() => URL.revokeObjectURL(blobUrl), 30000);

  console.log(`[LW-DL] ✅ Đã tải: ${filename} (${sizeMB}MB / ${sizeKB}KB)`);
})();
```

---

## 4. Tool nâng cao — Tải hàng loạt (Batch Downloader)

Khi cần tải nhiều file liên tiếp, dán tool này vào Console một lần, sau đó chỉ cần click từng unit và gọi `lwdl()`:

```javascript
/**
 * LearnWorlds Batch Downloader
 * Cài đặt một lần, gọi lwdl() sau mỗi lần mở unit mới
 */
window.lwdl = async function(customFilename = null, delayMs = 0) {
  if (delayMs > 0) {
    console.log(`[LW-DL] Chờ ${delayMs}ms trước khi tải...`);
    await new Promise(r => setTimeout(r, delayMs));
  }

  const iframe = document.getElementById('playerFrame');
  if (!iframe) return console.error('[LW-DL] Không tìm thấy iframe');

  const pdfApp = iframe.contentWindow?.PDFViewerApplication;
  if (!pdfApp?.url) return console.error('[LW-DL] PDF chưa load. Thử: lwdl(null, 2000)');

  const url = pdfApp.url;

  // Kiểm tra JWT
  try {
    const jwt = url.split('?jwt=')[1];
    const pl = JSON.parse(atob(jwt.split('.')[1]));
    const left = pl.exp - Math.floor(Date.now() / 1000);
    if (left <= 5) return console.error('[LW-DL] JWT hết hạn hoặc sắp hết. Reload unit!');
    console.log(`[LW-DL] ⏱ JWT còn: ${left}s`);
  } catch(e) {}

  const defaultName = decodeURIComponent(url.split('/pdf/').pop().split('?')[0]);
  const filename = customFilename || defaultName;

  const res = await fetch(url, { credentials: 'include' });
  if (!res.ok) return console.error('[LW-DL] Fetch failed:', res.status);

  const blob = await res.blob();
  const a = Object.assign(document.createElement('a'), {
    href: URL.createObjectURL(blob),
    download: filename
  });
  document.body.appendChild(a);
  a.click();
  a.remove();

  console.log(`[LW-DL] ✅ ${filename} (${(blob.size/1048576).toFixed(2)}MB)`);
  return filename;
};

// Kiểm tra JWT của unit hiện tại
window.lwcheck = function() {
  const iframe = document.getElementById('playerFrame');
  const url = iframe?.contentWindow?.PDFViewerApplication?.url;
  if (!url) return console.log('[LW-DL] Không có PDF nào đang mở');
  const jwt = url.split('?jwt=')[1];
  const pl = JSON.parse(atob(jwt.split('.')[1]));
  const left = pl.exp - Math.floor(Date.now() / 1000);
  console.log('[LW-DL] File:', pl.payload.stampPayload.blobPath);
  console.log('[LW-DL] JWT expires in:', left, 'seconds');
  console.log('[LW-DL] Status:', left > 0 ? '✅ Valid' : '❌ Expired');
};

console.log('[LW-DL] ✅ Batch Downloader đã sẵn sàng!');
console.log('[LW-DL] Cách dùng:');
console.log('  lwdl()                    → tải file đang mở');
console.log('  lwdl("ten-file.pdf")      → tải với tên tùy chỉnh');
console.log('  lwdl(null, 2000)          → đợi 2s rồi tải (dùng khi PDF load chậm)');
console.log('  lwcheck()                 → kiểm tra JWT còn hạn không');
```

---

## 5. Quy trình sử dụng step-by-step

```
Bước 1: Vào trang khóa học LearnWorlds
         └─> Đăng nhập tài khoản của bạn

Bước 2: Mở DevTools (F12) → tab Console

Bước 3: Dán Batch Downloader vào Console → Enter
         └─> Bạn sẽ thấy: "[LW-DL] ✅ Batch Downloader đã sẵn sàng!"

Bước 4: Click vào tài liệu PDF trong sidebar
         └─> Đợi PDF load xong (xuất hiện trong viewer)

Bước 5: Trong Console, gõ: lwdl()  → Enter
         └─> File sẽ được tải về thư mục Downloads

Bước 6: Lặp lại Bước 4-5 cho các tài liệu tiếp theo
```

> ⚡ **Mẹo:** Nếu gõ `lwdl()` ngay sau khi click (PDF chưa load xong),  
> hãy dùng `lwdl(null, 2000)` để đợi thêm 2 giây.

---

## 6. Xử lý lỗi thường gặp

| Lỗi | Nguyên nhân | Giải pháp |
|---|---|---|
| `JWT hết hạn` | Mở unit > 2 phút mới chạy tool | Reload trang, mở lại unit, chạy ngay |
| `PDF chưa load` | Click xong chạy quá nhanh | Dùng `lwdl(null, 2000)` |
| `401 Unauthorized` | JWT hết hạn hoặc session logout | Đăng nhập lại |
| `Không tìm thấy iframe` | Không phải trang path-player | Vào đúng trang khóa học |
| File tải về bị hỏng | Blob download bị ngắt giữa chừng | Thử lại, kiểm tra mạng |

---

## 7. Ghi chú kỹ thuật nâng cao

### Tại sao dùng `credentials: 'include'`?
Server kiểm tra session cookie để xác thực user, JWT chỉ là lớp bảo vệ thứ hai.

### Tại sao không dùng Network tab trong DevTools?
Khi PDF load trong iframe từ cùng origin, request xuất hiện trong Network tab.  
Tuy nhiên URL chứa JWT sẽ bị invalidate sau 120s, không dùng lại được.  
Tool này fetch ngay khi JWT còn hạn nên đảm bảo thành công.

### PDF có watermark không?
Server endpoint là `/pdf-server/v2/**stamp**/pdf/...`  
→ PDF có thể được stamp (đóng dấu email/tên user) trước khi trả về.  
File tải về là PDF đã được stamp, giống hệt những gì viewer hiển thị.

---

*Tool tạo bởi: Claude AI | Phục vụ mục đích học tập cá nhân*
