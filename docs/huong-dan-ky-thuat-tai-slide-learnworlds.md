# Hướng Dẫn Kỹ Thuật: Tải File Slide Từ LearnWorlds LMS Bằng JavaScript

## Tổng Quan

Tài liệu này mô tả kỹ thuật trích xuất và tải file PowerPoint (`.pptx`) được nhúng trong nền tảng học trực tuyến LearnWorlds, nơi slide được phân phối qua Microsoft Office Online Viewer với Azure Blob Storage SAS token có thời hạn ngắn.

---

## Kiến Trúc Hệ Thống

```
Browser
  └── Parent Page (aithucchien.vinuni.edu.vn)
        └── <iframe id="playerFrame">  ← Html Player (same-origin)
              └── Microsoft Office Online Viewer
                    └── Azure Blob Storage (.pptx) ← SAS Token URL
```

**Điểm mấu chốt:** Iframe `playerFrame` là **same-origin** với trang cha, cho phép `contentWindow.document` truy cập được từ JavaScript của trang cha. Đây là điều kiện tiên quyết để kỹ thuật này hoạt động.

---

## Quy Trình Từng Bước

### Bước 1: Xác Định Iframe Chứa Slide

```javascript
// Tìm iframe player bằng ID
const iframe = document.getElementById('playerFrame');

// Kiểm tra khả năng truy cập (same-origin)
try {
  const iDoc = iframe.contentWindow.document;
  console.log('Accessible:', iDoc.title); // "Html Player"
} catch (e) {
  console.error('Cross-origin blocked:', e.message);
}
```

**Lý do:** LearnWorlds inject nội dung slide vào iframe cùng domain thay vì dùng `src` URL ngoài, nên `iframe.src` trống (`""`) nhưng `contentWindow.document` vẫn truy cập được.

---

### Bước 2: Trích Xuất URL Office Online Viewer Từ Iframe

```javascript
const iframe = document.getElementById('playerFrame');
const iDoc = iframe.contentWindow.document;

// Lấy toàn bộ HTML của iframe
const fullHTML = iDoc.documentElement.outerHTML;

// Tìm URL Office Online Viewer bằng regex
const allURLs = fullHTML.match(/https?:\/\/[^\s"'<>\)\\]+/gi) || [];
const officeURL = allURLs.find(url => url.includes('view.officeapps.live.com'));

console.log('Office Viewer URL:', officeURL);
// Output: https://view.officeapps.live.com/op/view.aspx?src=https%3A%2F%2Flwfiles.blob...
```

**URL có cấu trúc:**
```
https://view.officeapps.live.com/op/view.aspx
  ?src=https%3A%2F%2Flwfiles.blob.core.windows.net%2F{tenant-id}-private%2Fattachments%2F{filename}.pptx
       %3Fsv%3D{api-version}
       %26st%3D{start-time}
       %26se%3D{expire-time}   ← Thời hạn ~2 phút
       %26sr%3Db
       %26sp%3Dr
       %26sig%3D{signature}    ← HMAC signature
```

---

### Bước 3: Giải Mã URL PPTX Trực Tiếp

URL PPTX bị double-encode (`%25` = `%`). Cần giải mã thủ công hoặc dùng string manipulation:

```javascript
// Cách an toàn: build URL trực tiếp từ các phần đã biết
// thay vì dùng URLSearchParams (bị chặn bởi browser security policy)

// Lấy phần sau "src=" và double-decode
const srcPart = officeURL.split('src=')[1];
const decodedOnce = decodeURIComponent(srcPart);
// Kết quả: https://lwfiles.blob.core.windows.net/.../file.pptx?sv=...&sig=...%2F...%3D

// Nếu vẫn còn ký tự encoded:
const decodedTwice = decodedOnce.replace(/%25/gi, '%');
const pptxURL = decodeURIComponent(decodedTwice);
```

**Ví dụ URL PPTX sau khi giải mã:**
```
https://lwfiles.blob.core.windows.net/
  {tenant-id}-private/attachments/
  day12-cloud-services-and-deployment.pptx
  ?sv=2014-02-14
  &st=2026-06-12T02:22:32Z
  &se=2026-06-12T02:24:32Z    ← Hết hạn sau 2 phút!
  &sr=b
  &sp=r
  &sig=yYROadLcQo4uQ...       ← Chữ ký Azure SAS
```

---

### Bước 4: Tải File Qua XHR Và Trigger Download

`fetch()` có thể bị block bởi CORS policy. Dùng `XMLHttpRequest` với `responseType = 'blob'` ổn định hơn:

```javascript
function downloadPPTX(pptxURL, filename) {
  const xhr = new XMLHttpRequest();
  xhr.open('GET', pptxURL, true);
  xhr.responseType = 'blob';

  xhr.onload = function () {
    if (xhr.status === 200) {
      const blob = xhr.response;
      console.log('File size:', blob.size, 'bytes');

      // Tạo Blob URL tạm thời
      const blobURL = URL.createObjectURL(blob);

      // Tạo thẻ <a> ẩn và click để download
      const a = document.createElement('a');
      a.href = blobURL;
      a.download = filename;
      a.style.display = 'none';
      document.body.appendChild(a);
      a.click();

      // Dọn dẹp sau 3 giây
      setTimeout(() => {
        document.body.removeChild(a);
        URL.revokeObjectURL(blobURL);
      }, 3000);

    } else {
      console.error('Download failed:', xhr.status);
      // 403 = SAS token expired, cần reload trang để lấy token mới
    }
  };

  xhr.onerror = function (e) {
    console.error('Network error:', e);
  };

  xhr.send();
}

// Gọi hàm
downloadPPTX(pptxURL, 'day12-cloud-services-and-deployment.pptx');
```

---

### Bước 5: Xử Lý SAS Token Hết Hạn (Lỗi 403)

SAS token chỉ có hiệu lực khoảng **2 phút** kể từ khi trang load. Nếu gặp lỗi 403:

```javascript
// Kiểm tra thời hạn trước khi tải
function isSASTokenValid(pptxURL) {
  const seMatch = pptxURL.match(/[?&]se=([^&]+)/);
  if (!seMatch) return false;

  const expireTime = new Date(decodeURIComponent(seMatch[1]));
  const now = new Date();
  const remainingSeconds = (expireTime - now) / 1000;

  console.log(`Token expires in: ${remainingSeconds.toFixed(0)}s`);
  return remainingSeconds > 10; // Buffer 10 giây
}

// Nếu hết hạn → reload trang để server cấp token mới
if (!isSASTokenValid(pptxURL)) {
  console.warn('Token expired, reloading page...');
  window.location.reload();
}
```

**Workflow tự động hóa khi token hết hạn:**

```javascript
// Đặt handler TRƯỚC khi reload để tự động download khi iframe load lại
const iframe = document.getElementById('playerFrame');

iframe.addEventListener('load', async function onIframeLoad() {
  iframe.removeEventListener('load', onIframeLoad); // Chỉ chạy 1 lần

  // Chờ nội dung render
  await new Promise(r => setTimeout(r, 1000));

  const iDoc = iframe.contentWindow.document;
  const html = iDoc.documentElement.outerHTML;
  const urls = html.match(/https?:\/\/[^\s"'<>\)\\]+/gi) || [];
  const officeURL = urls.find(u => u.includes('officeapps'));

  if (officeURL) {
    const pptxURL = extractPPTXUrl(officeURL); // Hàm giải mã ở bước 3
    downloadPPTX(pptxURL, 'slide.pptx');
  }
});

window.location.reload(); // Trigger reload sau khi đã đặt handler
```

---

## Script Hoàn Chỉnh

```javascript
(async function downloadLearnWorldsSlide() {
  const FILENAME = 'day12-cloud-services-and-deployment.pptx';

  // 1. Tìm iframe
  const iframe = document.getElementById('playerFrame');
  if (!iframe) return console.error('playerFrame not found');

  // 2. Lấy HTML từ iframe
  let iDoc;
  try {
    iDoc = iframe.contentWindow.document;
  } catch (e) {
    return console.error('Cannot access iframe (cross-origin?):', e.message);
  }

  const html = iDoc.documentElement.outerHTML;
  const urls = html.match(/https?:\/\/[^\s"'<>\)\\]+/gi) || [];

  // 3. Tìm Office Viewer URL
  const officeURL = urls.find(u => u.includes('view.officeapps.live.com'));
  if (!officeURL) return console.error('No Office Viewer URL found in iframe');

  // 4. Giải mã PPTX URL
  const srcMatch = officeURL.match(/[?&]src=([^"&\s]+)/);
  if (!srcMatch) return console.error('Cannot parse src param');

  let pptxURL = decodeURIComponent(srcMatch[1]);
  if (pptxURL.includes('%')) pptxURL = decodeURIComponent(pptxURL);
  console.log('PPTX URL:', pptxURL.substring(0, 100) + '...');

  // 5. Kiểm tra token còn hạn
  const seMatch = pptxURL.match(/[?&]se=([^&]+)/);
  if (seMatch) {
    const expiry = new Date(decodeURIComponent(seMatch[1]));
    const remaining = (expiry - new Date()) / 1000;
    if (remaining < 0) return console.error(`Token expired ${Math.abs(remaining).toFixed(0)}s ago. Reload page.`);
    console.log(`Token valid for ${remaining.toFixed(0)} more seconds`);
  }

  // 6. Download qua XHR
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('GET', pptxURL, true);
    xhr.responseType = 'blob';

    xhr.onload = function () {
      if (xhr.status === 200) {
        const blob = xhr.response;
        const blobURL = URL.createObjectURL(blob);
        const a = Object.assign(document.createElement('a'), {
          href: blobURL,
          download: FILENAME,
          style: 'display:none'
        });
        document.body.appendChild(a);
        a.click();
        setTimeout(() => { document.body.removeChild(a); URL.revokeObjectURL(blobURL); }, 3000);
        resolve(`Downloaded: ${FILENAME} (${(blob.size / 1024 / 1024).toFixed(2)} MB)`);
      } else {
        reject(new Error(`HTTP ${xhr.status}: ${xhr.statusText}`));
      }
    };

    xhr.onerror = () => reject(new Error('Network error'));
    xhr.send();
  });
})().then(console.log).catch(console.error);
```

---

## Các Vấn Đề Thường Gặp

| Lỗi | Nguyên nhân | Giải pháp |
|-----|-------------|-----------|
| `HTTP 403` | SAS token hết hạn | Reload trang, chạy lại script trong vòng 2 phút |
| `Cannot access iframe` | Cross-origin policy | Kỹ thuật này không áp dụng được |
| `No Office Viewer URL` | Slide dùng định dạng khác (PDF, video) | Kiểm tra phần tử `<embed>` hoặc `<object>` |
| Timeout sau 45 giây | File quá lớn, fetch bị block | Dùng XHR thay fetch; chia nhỏ request |
| `[BLOCKED: Cookie/query string data]` | Browser security chặn URL params | Build URL thủ công, không dùng `URLSearchParams` |

---

## Lưu Ý Bảo Mật

- **SAS Token** là chữ ký dùng một lần, giới hạn thời gian — không có giá trị sau khi hết hạn.
- Kỹ thuật này chỉ hoạt động khi iframe là **same-origin**. Không thể áp dụng nếu iframe từ domain khác.
- File tải về là bản quyền của đơn vị phát hành — chỉ sử dụng cho mục đích học tập cá nhân.
