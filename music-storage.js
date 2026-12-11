(() => {
  const PREFIX = "local-audio:";
  const urls = new Map();
  function database() {
    return new Promise((resolve, reject) => {
      const request = indexedDB.open("wedding_audio", 1);
      request.onupgradeneeded = () => request.result.createObjectStore("files");
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  }
  window.saveLocalWeddingAudio = async (file) => {
    const db = await database();
    const id = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
    await new Promise((resolve, reject) => {
      const tx = db.transaction("files", "readwrite");
      tx.objectStore("files").put(file, id);
      tx.oncomplete = resolve;
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    }).finally(() => db.close());
    return PREFIX + id;
  };
  window.resolveWeddingAudioSource = async (src) => {
    if (!src.startsWith(PREFIX)) return src;
    if (urls.has(src)) return urls.get(src);
    const db = await database();
    const file = await new Promise((resolve, reject) => {
      const request = db.transaction("files").objectStore("files").get(src.slice(PREFIX.length));
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    }).finally(() => db.close());
    if (!file) throw new Error("File nhạc cục bộ không còn. Vui lòng chọn lại file.");
    const url = URL.createObjectURL(file);
    urls.set(src, url);
    return url;
  };
})();
