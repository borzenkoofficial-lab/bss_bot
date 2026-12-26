import { createHmac, timingSafeEqual } from "node:crypto";
import { getSupabaseConfig, query } from "./_db.js";

const PASSWORD = process.env.BSS_ADMIN_PASSWORD;
const SESSION_SECRET = process.env.BSS_ADMIN_SESSION_SECRET;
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
function shape(row) {
  return {
    id: row.id,
    displayId: row.display_id,
    customer: row.customer_name,
    phone: row.phone,
    email: row.email,
    service: row.service,
    address: row.address,
    details: row.details,
    status: row.status,
    source: row.source,
    username: row.telegram_user_id || "",
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    photos: row.photos || [],
  };
}
async function getRequests() {
  const result = await query(
    `select r.*, coalesce(json_agg(json_build_object('pathname',p.storage_path,'contentType',p.content_type)) filter (where p.id is not null),'[]'::json) as photos
     from public.requests r left join public.request_photos p on p.request_id=r.id
     group by r.id order by r.created_at desc limit 500`
  );
  return result.rows.map(shape);
}

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store, private");
  if (!PASSWORD || !SESSION_SECRET) {
    return res.status(503).json({ ok: false, error: "Панель не настроена: добавьте секреты администратора в Vercel." });
  }
  const action = String(req.query?.action || "");
  if (req.method === "GET" && req.query?.photo) {
    if (!validSession(req)) return res.status(401).json({ ok: false, error: "Требуется вход." });
    const pathname = String(req.query.photo);
    if (!/^[0-9a-f-]{36}\/photo-[1-3]\.(jpg|png)$/.test(pathname)) return res.status(400).json({ ok: false, error: "Некорректный файл." });
    try {
      const { url, key } = getSupabaseConfig();
      const response = await fetch(`${url}/storage/v1/object/authenticated/request-photos/${pathname}`, {
        headers: { apikey: key, Authorization: `Bearer ${key}` },
      });
      if (!response.ok) return res.status(404).end();
      const bytes = Buffer.from(await response.arrayBuffer());
      res.setHeader("Content-Type", pathname.endsWith(".png") ? "image/png" : "image/jpeg");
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
      if (!/^[0-9a-f-]{36}$/.test(id) || !STATUSES.has(status)) return res.status(400).json({ ok: false, error: "Некорректный статус." });
      const result = await query(
        "update public.requests set status=$2, updated_at=now() where id=$1 returning id",
        [id, status]
      );
      if (!result.rows[0]) return res.status(404).json({ ok: false, error: "Заявка не найдена." });
      const refreshed = await query(
        `select r.*, coalesce(json_agg(json_build_object('pathname',p.storage_path,'contentType',p.content_type)) filter (where p.id is not null),'[]'::json) as photos
         from public.requests r left join public.request_photos p on p.request_id=r.id
         where r.id=$1 group by r.id`,
        [id]
      );
      return res.status(200).json({ ok: true, item: shape(refreshed.rows[0]) });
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
