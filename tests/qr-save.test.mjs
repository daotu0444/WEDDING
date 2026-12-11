import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

const source = fs.readFileSync(new URL("../qr-save.js", import.meta.url), "utf8");
const settle = () => new Promise(resolve => setImmediate(resolve));
function setup({ canShare = true, conversionFails = false, shareError = null } = {}) {
  const elements = new Map();
  const revocations = [], shares = [], imageRequests = [];
  let created = 0;
  function element() {
    const handlers = new Map();
    return {
      hidden: false, open: false, disabled: false, textContent: "",
      addEventListener(type, listener) { handlers.set(type, listener); },
      emit(type, event = {}) { return handlers.get(type)?.(event); },
      showModal() { this.open = true; },
      close() { this.open = false; this.emit("close"); },
      removeAttribute(name) { delete this[name]; },
    };
  }
  const document = {
    getElementById(id) {
      if (!elements.has(id)) elements.set(id, element());
      return elements.get(id);
    },
    createElement(tag) {
      assert.equal(tag, "canvas");
      return {
        getContext: () => ({ fillRect() {}, drawImage() {} }),
        toBlob(callback, type) { assert.equal(type, "image/png"); callback(new Blob(["png"], { type })); },
      };
    },
  };
  for (const side of ["groom", "bride"]) {
    Object.assign(document.getElementById(`gift-${side}-dl`), { href: `https://wedding.test/${side}.webp`, download: `QR-${side}-updated.png` });
    document.getElementById(`gift-${side}-title`).textContent = `${side} updated title`;
  }
  class Image {
    naturalWidth = 500;
    naturalHeight = 500;
    set src(value) {
      imageRequests.push(value);
      queueMicrotask(() => conversionFails ? this.onerror() : this.onload());
    }
  }
  const navigator = canShare ? {
    canShare: ({ files }) => files[0].type === "image/png",
    share: async data => { shares.push(data); if (shareError) throw shareError; },
  } : {};
  vm.runInNewContext(source, {
    document, navigator, Image, File, Blob,
    URL: { createObjectURL: () => `blob:qr-${++created}`, revokeObjectURL: url => revocations.push(url) },
  });
  return {
    get: id => document.getElementById(id), shares, revocations, imageRequests,
    click(side) {
      let prevented = false;
      document.getElementById(`gift-${side}-dl`).emit("click", { preventDefault() { prevented = true; } });
      return prevented;
    },
  };
}

test("saved QR is a PNG file named from the current card title and sharing uses the prepared file", async () => {
  const app = setup();
  assert.equal(app.click("groom"), true);
  assert.equal(app.get("qr-save-dialog").open, true);
  assert.equal(app.get("qr-save-title").textContent, "groom updated title");
  await settle();
  const download = app.get("qr-save-download");
  assert.equal(download.download, "QR-groom-updated.png");
  assert.equal(download.hidden, false);
  assert.equal(app.get("qr-save-share").hidden, false);
  await app.get("qr-save-share").emit("click");
  assert.equal(app.shares[0].files[0].name, "QR-groom-updated.png");
  assert.equal(app.shares[0].files[0].type, "image/png");
  app.get("qr-save-close").emit("click");
  assert.equal(app.get("qr-save-dialog").open, false);
  assert.deepEqual(app.revocations, [download.href || "blob:qr-1"]);
});

test("unsupported sharing retains download and a large image for long-press saving", async () => {
  const app = setup({ canShare: false });
  app.click("bride");
  await settle();
  assert.equal(app.get("qr-save-share").hidden, true);
  assert.equal(app.get("qr-save-download").hidden, false);
  assert.equal(app.get("qr-save-image").src, "blob:qr-1");
  assert.equal(app.get("qr-save-open").hidden, false);
  app.get("qr-save-download").emit("click");
  assert.match(app.get("qr-save-status").textContent, /Nếu ảnh chưa/);
});

test("conversion failure keeps the original image visible and offers an original image link", async () => {
  const app = setup({ conversionFails: true });
  app.click("groom");
  await settle();
  assert.equal(app.get("qr-save-image").src, "https://wedding.test/groom.webp");
  assert.equal(app.get("qr-save-share").hidden, true);
  assert.equal(app.get("qr-save-download").hidden, true);
  assert.equal(app.get("qr-save-open").href, "https://wedding.test/groom.webp");
  assert.match(app.get("qr-save-status").textContent, /nhấn giữ/);
});

test("cancelling native sharing does not trigger a download or claim the image was saved", async () => {
  const app = setup({ shareError: Object.assign(new Error("Cancelled"), { name: "AbortError" }) });
  app.click("groom");
  await settle();
  const before = app.get("qr-save-status").textContent;
  await app.get("qr-save-share").emit("click");
  assert.equal(app.get("qr-save-status").textContent, before);
  assert.equal(app.get("qr-save-share").disabled, false);
});

test("closing before image preparation finishes leaves no stale file or object URL", async () => {
  const app = setup();
  app.click("groom");
  app.get("qr-save-close").emit("click");
  await settle();
  assert.equal(app.get("qr-save-image").src, undefined);
  assert.equal(app.get("qr-save-download").href, undefined);
  app.click("bride");
  await settle();
  assert.equal(app.get("qr-save-download").download, "QR-bride-updated.png");
});
