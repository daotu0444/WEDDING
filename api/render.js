import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { readJsonBlob } from "./_blob.js";
import "../defaults.js";

const defaultTemplate = globalThis.WEDDING_DEFAULT_TEMPLATE;

function escapeHtml(str) {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function readIndexHtml() {
  const candidates = [
    path.join(process.cwd(), "index.html"),
    new URL("../index.html", import.meta.url),
  ];
  for (const candidate of candidates) {
    try {
      return fs.readFileSync(candidate, "utf8");
    } catch (_) {}
  }
  throw new Error("Could not locate index.html");
}

function resolveOgImage(src, origin) {
  const clean = String(src || "").trim();
  if (/^https?:\/\//i.test(clean)) return clean;
  if (clean && !clean.startsWith("data:")) {
    const normalized = clean.replace(/^\.\//, "/");
    return `${origin}${normalized.startsWith("/") ? "" : "/"}${normalized}`;
  }
  return new URL(defaultTemplate.photos.album[0].src, origin).href;
}

export async function GET(request) {
  try {
    let html = readIndexHtml();
    const reqUrl = new URL(request.url);
    const origin = reqUrl.origin;
    const requestedTplId = reqUrl.searchParams.get("tpl");

    const savedStore = await readJsonBlob("wedding/store.json").catch(() => null);
    const store = savedStore?.templates?.length ? savedStore : {
      activeTemplateId: defaultTemplate.id,
      templates: [defaultTemplate],
    };
    // Use an absolute URL even when there is no saved configuration yet.
    html = html.replace(/<meta\s+property="og:image"\s+content="[^"]*"\s*\/?>/i,
      `<meta property="og:image" content="${escapeHtml(resolveOgImage("", origin))}" />`);
    if (store && Array.isArray(store.templates) && store.templates.length > 0) {
      const tpl =
        (requestedTplId && store.templates.find((t) => t.id === requestedTplId)) ||
        store.templates.find((t) => t.id === store.activeTemplateId) ||
        store.templates[0];

      const imageSrc = tpl.photos?.album?.[0]?.src || "";
      // Supply the saved audio before the first tap, rather than replacing
      // its source after an asynchronous browser-side configuration fetch.
      const initialMusic = JSON.stringify(tpl.music || defaultTemplate.music)
        .replace(/</g, "\\u003c").replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029");
      html = html.replace('<script src="./script.js"></script>',
        () => `<script>window.WEDDING_INITIAL_MUSIC=${initialMusic};</script>\n  <script src="./script.js"></script>`);
      const embeddedImage = /^data:(image\/(?:png|jpe?g|webp|gif|avif));base64,([a-z0-9+/=\s]+)$/i.exec(imageSrc);
      // Uploaded album photos are stored as data URLs. Serve them over HTTP for link previews.
      if (reqUrl.searchParams.get("shareImage") === "1") {
        if (!embeddedImage) return new Response("Image not found", { status: 404 });
        return new Response(Buffer.from(embeddedImage[2], "base64"), {
          headers: { "Content-Type": embeddedImage[1], "Cache-Control": "no-store" },
        });
      }
      const ogImage = embeddedImage
        ? `${origin}/api/render?shareImage=1&tpl=${encodeURIComponent(tpl.id)}&v=${createHash("sha256").update(imageSrc).digest("hex").slice(0, 16)}`
        : resolveOgImage(imageSrc, origin);
      html = html.replace(/<meta\s+property="og:image"\s+content="[^"]*"\s*\/?>/i,
        `<meta property="og:image" content="${escapeHtml(ogImage)}" />`);

      if (tpl && tpl.couple) {
        const groom = tpl.couple.groomShort || "Chú Rể";
        const bride = tpl.couple.brideShort || "Cô Dâu";
        const title = `Thiệp Cưới ${groom} & ${bride}`;
        const dateText = tpl.couple.introDateText ? `${tpl.couple.introDateText}` : "";
        const venueText = (tpl.venue && (tpl.venue.address || tpl.venue.name)) || "";
        const description = [dateText, venueText].filter(Boolean).join(" • ") || `Trân trọng kính mời dự tiệc cưới ${groom} & ${bride}`;

        html = html.replace(/<title>[\s\S]*?<\/title>/i, `<title>${escapeHtml(title)}</title>`);
        html = html.replace(
          /<meta\s+property="og:title"\s+content="[^"]*"\s*\/?>/i,
          `<meta property="og:title" content="${escapeHtml(title)}" />`
        );
        html = html.replace(
          /<meta\s+property="og:description"\s+content="[^"]*"\s*\/?>/i,
          `<meta property="og:description" content="${escapeHtml(description)}" />`
        );
      }
    }

    return new Response(html, {
      status: 200,
      headers: {
        "Content-Type": "text/html; charset=utf-8",
        "Cache-Control": "no-store, max-age=0",
      },
    });
  } catch (err) {
    console.error("[api/render] GET error:", err);
    return new Response("Internal Server Error", { status: 500 });
  }
}
