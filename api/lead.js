import { createHmac, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import { currentCustomer, getSupabaseConfig, query } from "./_db.js";

const BOT_TOKEN = process.env.TELEGRAM_BOT_TOKEN || process.env.BOT_TOKEN;
const ADMIN_CHAT_ID = process.env.ADMIN_CHAT_ID;

let leadRateTableReady;
async function ensureLeadRateTable(){
  if(!leadRateTableReady){
    leadRateTableReady=query(`create table if not exists public.lead_rate_limits(
      fingerprint text primary key,
      window_started_at timestamptz not null default now(),
      submissions integer not null default 0
    )`).catch(error=>{leadRateTableReady=null;throw error;});
  }
  return leadRateTableReady;
}
function leadFingerprint(req,telegramUser){
  const secret=process.env.BSS_LEAD_RATE_SECRET||process.env.BSS_ADMIN_SESSION_SECRET||BOT_TOKEN||"bss-lead-rate-v1";
  const identity=telegramUser?.id?("telegram:"+String(telegramUser.id)):("ip:"+String(req.headers["x-real-ip"]||req.headers["x-forwarded-for"]||"unknown").split(",")[0].trim().slice(0,128));
  return createHmac("sha256",secret).update(identity).digest("hex");
}
async function registerLeadSubmission(fingerprint){
  await ensureLeadRateTable();
  const result=await query(`insert into public.lead_rate_limits as limits(fingerprint,window_started_at,submissions)
    values($1,now(),1)
    on conflict(fingerprint) do update set
      submissions=case when limits.window_started_at<now()-interval '1 hour' then 1 else limits.submissions+1 end,
      window_started_at=case when limits.window_started_at<now()-interval '1 hour' then now() else limits.window_started_at end
    returning submissions`,[fingerprint]);
  return Number(result.rows[0]?.submissions||0);
}

async function telegram(method, payload) {
  if (!BOT_TOKEN) return;
  const response = await fetch(`https://api.telegram.org/bot${BOT_TOKEN}/${method}`, {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(payload),
  });
  const result = await response.json();
  if (!result.ok) throw new Error(result.description || "Telegram API error");
  return result.result;
}

function verifyTelegramUser(initData) {
  if (!BOT_TOKEN || !initData) return null;
  const params = new URLSearchParams(initData);
  const hash = params.get("hash");
  const authDate = Number(params.get("auth_date"));
  if (!hash || !Number.isFinite(authDate) || Math.abs(Date.now() / 1000 - authDate) > 86400) return null;
  params.delete("hash");
  params.delete("signature");
  const dataCheckString = [...params.entries()].sort(([a],[b]) => a.localeCompare(b)).map(([key,value]) => `${key}=${value}`).join("\n");
  const secretKey = createHmac("sha256", "WebAppData").update(BOT_TOKEN).digest();
  const calculated = createHmac("sha256", secretKey).update(dataCheckString).digest();
  const supplied = Buffer.from(hash, "hex");
  if (supplied.length !== calculated.length || !timingSafeEqual(supplied, calculated)) return null;
  try { return JSON.parse(params.get("user") || "null"); } catch { return null; }
}

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store, private");
  if (req.method !== "POST") return res.status(405).json({ ok: false, error: "Method not allowed" });
  try {
    const body = typeof req.body === "string" ? JSON.parse(req.body) : req.body || {};
    const initData = String(body.initData || "");
    if (String(body.companyWebsite || "").trim()) return res.status(200).json({ ok: true, id: "" });
    let telegramUser = null;
    if (initData) {
      telegramUser = verifyTelegramUser(initData);
      if (!telegramUser) return res.status(401).json({ ok: false, error: "Не удалось подтвердить Telegram-профиль. Обновите приложение и попробуйте снова." });
    }

    const customer = String(body.customer || "").trim().slice(0, 80);
    const phone = String(body.phone || "").trim().slice(0, 30);
    const service = String(body.service || "").trim().slice(0, 80);
    const email = String(body.email || "").trim().slice(0, 120);
    if (!customer || !phone || !service) return res.status(400).json({ ok: false, error: "Заполните имя, телефон и услугу." });
    if (!/^.{5,30}$/.test(phone)) return res.status(400).json({ ok: false, error: "Проверьте номер телефона." });
    const submissions = await registerLeadSubmission(leadFingerprint(req, telegramUser));
    if (submissions > 8) return res.status(429).json({ ok: false, error: "Слишком много заявок с этого устройства. Попробуйте позже." });

    const user = await currentCustomer(req, res).catch(() => null);
    const id = randomUUID();
    const displayId = `BSS-${new Date().getFullYear()}-${randomBytes(3).toString("hex").toUpperCase()}`;
    const source = telegramUser ? "telegram-mini-app" : "web";
    const photos = Array.isArray(body.photos) ? body.photos.slice(0, 3) : [];
    const uploadedPaths = [];
    let requestInserted = false;
    try {
      let storage = null;
      if (photos.length) storage = getSupabaseConfig();
      for (let i = 0; i < photos.length; i++) {
        const photo = photos[i];
        if (typeof photo?.data !== "string" || photo.data.length > 2_100_000 || !/^[A-Za-z0-9+/]+={0,2}$/.test(photo.data)) {
          throw new Error("Одна из фотографий повреждена. Выберите её ещё раз.");
        }
        if (photo.data.length % 4 !== 0) throw new Error("Одна из фотографий повреждена. Выберите её ещё раз.");
        const bytes = Buffer.from(photo.data, "base64");
        if (!bytes.length || bytes.length > 1_500_000 || bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes[2] !== 0xff) {
          throw new Error("Фотография не прошла проверку. Выберите изображение ещё раз.");
        }
        const contentType = "image/jpeg";
        const extension = "jpg";
        const path = `${id}/photo-${i + 1}.${extension}`;
        const upload = await fetch(`${storage.url}/storage/v1/object/request-photos/${path}`, {
          method: "POST",
          headers: { apikey: storage.key, Authorization: `Bearer ${storage.key}`, "Content-Type": contentType, "x-upsert": "false" },
          body: bytes,
        });
        if (!upload.ok) throw new Error("Не удалось сохранить фотографию объекта.");
        uploadedPaths.push({ path, contentType });
      }

      await query(
        `insert into public.requests
         (id, display_id, customer_id, customer_name, phone, email, service, address, details, status, source, telegram_user_id)
         values ($1,$2,$3,$4,$5,$6,$7,$8,$9,'new',$10,$11)`,
        [id, displayId, user?.id || null, customer, phone, email, service,
         String(body.address || "").trim().slice(0,160),
         String(body.details || "").trim().slice(0,2000), source,
         telegramUser?.id ? String(telegramUser.id) : null]
      );
      requestInserted = true;
      for (const photo of uploadedPaths) {
        await query(
          "insert into public.request_photos (request_id, storage_path, content_type) values ($1,$2,$3)",
          [id, photo.path, photo.contentType]
        );
      }
    } catch (error) {
      if (requestInserted) {
        await query("delete from public.request_photos where request_id=$1",[id]).catch(cleanupError=>console.error("Request photo metadata cleanup failed:",cleanupError.message));
        await query("delete from public.requests where id=$1",[id]).catch(cleanupError=>console.error("Incomplete request cleanup failed:",cleanupError.message));
      }
      if (uploadedPaths.length) {
        try {
          const storage = getSupabaseConfig();
          const cleanup = await fetch(`${storage.url}/storage/v1/object/request-photos`, {
            method: "DELETE",
            headers: { apikey: storage.key, Authorization: `Bearer ${storage.key}`, "Content-Type": "application/json" },
            body: JSON.stringify({ prefixes: uploadedPaths.map(photo=>photo.path) })
          });
          if (!cleanup.ok) console.error("Request photo storage cleanup failed:",cleanup.status);
        } catch (cleanupError) {
          console.error("Request photo storage cleanup failed:",cleanupError.message);
        }
      }
      throw error;
    }

    if (BOT_TOKEN && ADMIN_CHAT_ID) {
      const caption = [
        `НОВАЯ ЗАЯВКА БСС ${displayId}`, `Услуга: ${service}`,
        `Клиент: ${customer}`, `Телефон: ${phone}`, ...(email ? [`Email: ${email}`] : []),
        `Объект: ${String(body.address || "не указан")}`,
        `Описание: ${String(body.details || "не указано")}`,
        `Источник: ${source}`,
      ].join("\n");
      try { await telegram("sendMessage", { chat_id: ADMIN_CHAT_ID, text: caption }); }
      catch (error) { console.error("Optional Telegram notification failed:", error.message); }
    }
    return res.status(200).json({ ok: true, id: displayId });
  } catch (error) {
    console.error("Lead submission failed:", error);
    return res.status(500).json({ ok: false, error: "Не удалось отправить заявку. Попробуйте ещё раз или свяжитесь с нами напрямую." });
  }
}
