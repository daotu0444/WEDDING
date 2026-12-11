(() => {
  "use strict";
  const dialog = document.getElementById("qr-save-dialog");
  if (!dialog) return;
  const preview = document.getElementById("qr-save-image");
  const title = document.getElementById("qr-save-title");
  const status = document.getElementById("qr-save-status");
  const shareButton = document.getElementById("qr-save-share");
  const downloadLink = document.getElementById("qr-save-download");
  const openLink = document.getElementById("qr-save-open");
  const prepared = new Map();
  let currentFile = null;
  let requestId = 0;

  function prepareImage(src) {
    if (prepared.has(src)) return prepared.get(src);
    const promise = new Promise((resolve, reject) => {
      const image = new Image();
      image.crossOrigin = "anonymous";
      image.onload = () => {
        try {
          const canvas = document.createElement("canvas");
          canvas.width = image.naturalWidth;
          canvas.height = image.naturalHeight;
          const context = canvas.getContext("2d");
          // A white background keeps transparent QR images readable when saved.
          context.fillStyle = "#fff";
          context.fillRect(0, 0, canvas.width, canvas.height);
          context.drawImage(image, 0, 0);
          canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error("Image conversion failed")), "image/png");
        } catch (error) { reject(error); }
      };
      image.onerror = () => reject(new Error("Image unavailable"));
      image.src = src;
    });
    prepared.set(src, promise);
    promise.catch(() => prepared.delete(src));
    return promise;
  }

  let objectUrl = "";
  function releaseImage() {
    requestId++;
    currentFile = null;
    if (objectUrl) URL.revokeObjectURL(objectUrl);
    objectUrl = "";
    preview.removeAttribute("src");
    downloadLink.removeAttribute("href");
    openLink.removeAttribute("href");
  }

  async function showQr(link, side) {
    releaseImage();
    const request = requestId;
    const src = link.href;
    const cardTitle = document.getElementById(`gift-${side}-title`)?.textContent || "Mã QR";
    const filename = link.download || "QR.png";
    title.textContent = cardTitle;
    preview.alt = `Mã QR ${cardTitle}`;
    // Keep the original visible even if conversion is blocked by image CORS.
    preview.src = src;
    status.textContent = "Đang chuẩn bị ảnh… Bạn cũng có thể nhấn giữ ảnh để lưu.";
    shareButton.hidden = true;
    shareButton.disabled = false;
    downloadLink.hidden = true;
    openLink.hidden = true;
    dialog.showModal();
    try {
      const blob = await prepareImage(src);
      if (request !== requestId || !dialog.open) return;
      objectUrl = URL.createObjectURL(blob);
      currentFile = typeof File === "function" ? new File([blob], filename, { type: "image/png" }) : null;
      preview.src = objectUrl;
      downloadLink.href = objectUrl;
      downloadLink.download = filename;
      downloadLink.hidden = false;
      openLink.href = objectUrl;
      openLink.hidden = false;
      try {
        shareButton.hidden = !(currentFile && navigator.share && navigator.canShare?.({ files: [currentFile] }));
      } catch (_) { shareButton.hidden = true; }
      status.textContent = "Chọn cách lưu bên dưới hoặc nhấn giữ ảnh QR để lưu vào máy.";
    } catch (_) {
      if (request !== requestId || !dialog.open) return;
      status.textContent = "Hãy nhấn giữ ảnh QR để lưu. Nếu không có tùy chọn lưu, mở thiệp bằng Safari hoặc Chrome qua menu của ứng dụng.";
      if (/^https?:/i.test(src)) {
        openLink.href = src;
        openLink.hidden = false;
      }
    }
  }

  for (const side of ["groom", "bride"]) {
    const link = document.getElementById(`gift-${side}-dl`);
    link?.addEventListener("click", event => {
      // Preserve modifier-click and native link behavior where dialogs are unavailable.
      if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey || typeof dialog.showModal !== "function") return;
      event.preventDefault();
      showQr(link, side);
    });
  }
  shareButton.addEventListener("click", async () => {
    if (!currentFile || shareButton.disabled) return;
    const request = requestId;
    shareButton.disabled = true;
    try {
      // Preparation happens before this tap to retain the native share gesture.
      await navigator.share({ files: [currentFile] });
      if (request === requestId) status.textContent = "Bạn có thể chọn lưu ảnh hoặc ứng dụng nhận trong bảng chia sẻ của điện thoại.";
    } catch (error) {
      if (request === requestId && error.name !== "AbortError") {
        status.textContent = "Ứng dụng chưa hỗ trợ chia sẻ ảnh. Hãy nhấn giữ ảnh QR hoặc chọn Tải ảnh PNG.";
      }
    } finally {
      if (request === requestId) shareButton.disabled = false;
    }
  });
  downloadLink.addEventListener("click", () => {
    status.textContent = "Nếu ảnh chưa được tải xuống, hãy nhấn giữ ảnh QR hoặc mở ảnh riêng để lưu.";
  });
  document.getElementById("qr-save-close").addEventListener("click", () => dialog.close());
  dialog.addEventListener("click", event => { if (event.target === dialog) dialog.close(); });
  dialog.addEventListener("close", releaseImage);
})();
