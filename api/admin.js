import { createHmac, timingSafeEqual } from "node:crypto";
import { get, list, put } from "@vercel/blob";

const PASSWORD = process.env.BSS_ADMIN_PASSWORD;
const SESSION_SECRET = process.env.BSS_ADMIN_SESSION_SECRET;
const BLOB_TOKEN = process.env.BLOB_READ_WRITE_TOKEN;
const COOKIE = "bss_admin_session";
const SESSION_SECONDS = 7 * 24 * 60 * 60;
const STATUSES = new Set(["new", "in_progress", "waiting", "done", "rejected"]);

function sign(value) {
  return createHmac("sha256", SESSION_SECRET).update(value).digest("base64url");
}
function safeEqual(a, b) {
  const aa = Buffer.from(String(a));
  const bb = Buffer.from(String(b));
  return aa.length === bb.length && timingSafeEqual(aa, bb);
}
function cookieValue(header = "") {
  const item = header.split(";").map(v => v.trim()).find(v => v.startsWith(COOKIE + "="));
  return item ? decodeURIComponent(item.slice(COOKIE.length + 1)) : "";
}
function validSession(req) {
  if (!SESSION_SECRET) return false;
  const token = cookieValue(req.headers.cookie || "");
  const [payload, signature] = token.split(".");
  if (!payload || !signature || !safeEqual(sign(payload), signature)) return false;
  try {
    const data = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
    return Number.isFinite(data.exp) && data.exp > Date.now();
  } catch { return false; }
}
function setSession(res) {
  const payload = Buffer.from(JSON.stringify({ exp: Date.now() + SESSION_SECONDS * 1000 })).toString("base64url");
  const token = payload + "." + sign(payload);
  res.setHeader("Set-Cookie", `${COOKIE}=${encodeURIComponent(token)}; Path=/api/admin; HttpOnly; Secure; SameSite=Lax; Max-Age=${SESSION_SECONDS}`);
}
function clearSession(res) {
  res.setHeader("Set-Cookie", `${COOKIE}=; Path=/api/admin; HttpOnly; Secure; SameSite=Lax; Max-Age=0`);
}
async function readJson(pathname) {
  const blob = await get(pathname, { access: "private", token: BLOB_TOKEN });
  if (!blob) return null;
  return JSON.parse(await new Response(blob.stream).text());
}
async function getRequests() {
  let cursor;
  const requests = [];
  for (let page = 0; page < 10; page++) {
    const result = await list({ prefix: "requests/", limit: 100, cursor, token: BLOB_TOKEN });
    for (const blob of result.blobs || []) {
      if (!blob.pathname.endsWith(".json") || blob.pathname.includes("/")) continue;
      try {
        const item = await readJson(blob.pathname);
        if (item?.id) requests.push(item);
      } catch (error) {
        console.error("Could not read request", blob.pathname, error.message);
      }
    }
    cursor = result.cursor;
    if (!cursor) break;
  }
  return requests.sort((a, b) => Number(b.createdAt || 0) - Number(a.createdAt || 0));
}
export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store, private");
  if (!PASSWORD || !SESSION_SECRET || !BLOB_TOKEN) {
    return res.status(503).json({ ok: false, error: "Панель не настроена: проверьте секреты администратора и подключение хранилища." });
  }
  const action = String(req.query?.action || "");
  if (req.method === "GET" && req.query?.photo) {
    if (!validSession(req)) return res.status(401).json({ ok: false, error: "Требуется вход." });
    const pathname = String(req.query.photo);
    if (!/^requests\/[A-F0-9]{8}\/photo-[1-3]\.jpg$/.test(pathname)) return res.status(400).json({ ok: false, error: "Некорректный файл." });
    try {
      const blob = await get(pathname, { access: "private", token: BLOB_TOKEN });
      if (!blob) return res.status(404).end();
      const bytes = Buffer.from(await new Response(blob.stream).arrayBuffer());
      res.setHeader("Content-Type", "image/jpeg");
      res.setHeader("Content-Length", String(bytes.length));
      res.setHeader("Cache-Control", "private, no-store");
      return res.status(200).send(bytes);
    } catch (error) {
      console.error("Photo read failed:", error.message);
      return res.status(404).end();
    }
  }
  if (req.method === "POST") {
    const body = typeof req.body === "string" ? JSON.parse(req.body) : req.body || {};
    if (body.action === "login") {
      const supplied = createHmac("sha256", SESSION_SECRET).update(String(body.password || "")).digest();
      const expected = createHmac("sha256", SESSION_SECRET).update(PASSWORD).digest();
      if (!timingSafeEqual(supplied, expected)) return res.status(401).json({ ok: false, error: "Неверный пароль." });
      setSession(res);
      return res.status(200).json({ ok: true });
    }
    if (body.action === "logout") {
      clearSession(res);
      return res.status(200).json({ ok: true });
    }
    if (!validSession(req)) return res.status(401).json({ ok: false, error: "Сессия истекла. Войдите снова." });
    if (body.action === "status") {
      const id = String(body.id || "");
      const status = String(body.status || "");
      if (!/^[A-F0-9]{8}$/.test(id) || !STATUSES.has(status)) return res.status(400).json({ ok: false, error: "Некорректный статус." });
      const pathname = `requests/${id}.json`;
      const item = await readJson(pathname);
      if (!item) return res.status(404).json({ ok: false, error: "Заявка не найдена." });
      item.status = status;
      item.updatedAt = Date.now();
      await put(pathname, JSON.stringify(item), { access: "private", addRandomSuffix: false, allowOverwrite: true, contentType: "application/json", token: BLOB_TOKEN });
      return res.status(200).json({ ok: true, item });
    }
    return res.status(400).json({ ok: false, error: "Неизвестное действие." });
  }
  if (req.method === "GET" && action === "list") {
    if (!validSession(req)) return res.status(401).json({ ok: false, error: "Требуется вход." });
    try {
      return res.status(200).json({ ok: true, requests: await getRequests() });
    } catch (error) {
      console.error("Admin list failed:", error);
      return res.status(500).json({ ok: false, error: "Не удалось загрузить заявки." });
    }
  }
  return res.status(405).json({ ok: false, error: "Method not allowed" });
}
