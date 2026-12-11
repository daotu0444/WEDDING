import crypto from "node:crypto";
import { get, put } from "@vercel/blob";
import { jsonResponse, verifyAdminRequest } from "./_blob.js";

const MAX_BYTES = 4 * 1024 * 1024;
const TYPES = new Set(["audio/mpeg", "audio/mp3", "audio/mp4", "audio/x-m4a", "audio/aac", "audio/ogg", "audio/wav", "audio/x-wav", "audio/webm", "audio/flac", "audio/x-flac"]);

export async function POST(request) {
  if (!verifyAdminRequest(request)) return jsonResponse({ ok: false, error: "Chưa xác thực quản trị." }, 401);
  const type = (request.headers.get("content-type") || "").split(";")[0].toLowerCase();
  if (!TYPES.has(type)) return jsonResponse({ ok: false, error: "Định dạng âm thanh chưa được hỗ trợ." }, 400);
  if (Number(request.headers.get("content-length")) > MAX_BYTES) return jsonResponse({ ok: false, error: "File nhạc vượt quá 4 MB." }, 413);
  try {
    const bytes = await request.arrayBuffer();
    if (!bytes.byteLength || bytes.byteLength > MAX_BYTES) return jsonResponse({ ok: false, error: "File nhạc rỗng hoặc vượt quá 4 MB." }, 400);
    // Content-addressed files keep existing invitations valid when music changes.
    const id = crypto.createHash("sha256").update(Buffer.from(bytes)).digest("hex");
    await put(`wedding/audio/${id}`, bytes, {
      access: "private", contentType: type, addRandomSuffix: false, allowOverwrite: true,
    });
    return jsonResponse({ ok: true, src: `/api/music?id=${id}` });
  } catch (err) {
    console.error("[api/music] upload failed:", err);
    return jsonResponse({ ok: false, error: "Không thể tải nhạc lên. Vui lòng thử lại." }, 500);
  }
}

export async function GET(request) {
  const id = new URL(request.url).searchParams.get("id") || "";
  if (!/^[a-f0-9]{64}$/.test(id)) return new Response("Not found", { status: 404 });
  try {
    const result = await get(`wedding/audio/${id}`, { access: "private" });
    if (!result?.stream) return new Response("Not found", { status: 404 });
    const bytes = new Uint8Array(await new Response(result.stream).arrayBuffer());
    const headers = { "Content-Type": result.blob.contentType || "audio/mpeg", "Accept-Ranges": "bytes", "Cache-Control": "public, max-age=31536000, immutable", "X-Content-Type-Options": "nosniff" };
    const range = request.headers.get("range");
    if (range) {
      const match = /^bytes=(\d*)-(\d*)$/.exec(range);
      const start = match?.[1] ? Number(match[1]) : Math.max(0, bytes.length - Number(match?.[2]));
      const end = match?.[1] && match[2] ? Math.min(Number(match[2]), bytes.length - 1) : bytes.length - 1;
      if (!match || (!match[1] && !match[2]) || !Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start > end || start >= bytes.length) {
        return new Response(null, { status: 416, headers: { "Content-Range": `bytes */${bytes.length}` } });
      }
      return new Response(bytes.slice(start, end + 1), { status: 206, headers: { ...headers, "Content-Range": `bytes ${start}-${end}/${bytes.length}`, "Content-Length": String(end - start + 1) } });
    }
    return new Response(bytes, { headers: { ...headers, "Content-Length": String(bytes.length) } });
  } catch (err) {
    console.error("[api/music] playback failed:", err);
    return new Response("Audio unavailable", { status: 502 });
  }
}
