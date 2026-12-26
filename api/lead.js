import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { put } from "@vercel/blob";

const BOT_TOKEN = process.env.TELEGRAM_BOT_TOKEN || process.env.BOT_TOKEN;
const ADMIN_CHAT_ID = process.env.ADMIN_CHAT_ID;
const BLOB_TOKEN = process.env.BLOB_READ_WRITE_TOKEN;

function verifyInitData(initData) {
  if (!BOT_TOKEN || !initData) return null;
  const params = new URLSearchParams(initData);
  const hash = params.get("hash");
  const authDate = Number(params.get("auth_date"));
  if (!hash || !Number.isFinite(authDate)) return null;
  if (Math.abs(Date.now() / 1000 - authDate) > 86400) return null;
  params.delete("hash");
  params.delete("signature");
  const dataCheckString = [...params.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, value]) => `${key}=${value}`)
    .join("\n");
  const secretKey = createHmac("sha256", "WebAppData").update(BOT_TOKEN).digest();
  const calculated = createHmac("sha256", secretKey).update(dataCheckString).digest();
  const supplied = Buffer.from(hash, "hex");
  if (supplied.length !== calculated.length || !timingSafeEqual(supplied, calculated)) return null;
  try {
    return JSON.parse(params.get("user") || "null");
  } catch {
    return null;
  }
}

async function telegram(method, payload) {
  const response = await fetch(`https://api.telegram.org/bot${BOT_TOKEN}/${method}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(payload),
  });
  const result = await response.json();
  if (!result.ok) throw new Error(result.description || "Telegram API error");
  return result.result;
}

async function sendPhoto(photo, caption) {
  const bytes = Buffer.from(photo.data, "base64");
  if (!bytes.length || bytes.length > 1_500_000) throw new Error("Фото слишком большое");
  const form = new FormData();
  form.append("chat_id", String(ADMIN_CHAT_ID));
  form.append("caption", caption);
  form.append("photo", new Blob([bytes], { type: "image/jpeg" }), "bss-request.jpg");
  const response = await fetch(`https://api.telegram.org/bot${BOT_TOKEN}/sendPhoto`, { method: "POST", body: form });
  const result = await response.json();
  if (!result.ok) throw new Error(result.description || "Photo delivery failed");
  return result.result?.photo?.at(-1)?.file_id || null;
}

export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ ok: false, error: "Method not allowed" });
  if (!BOT_TOKEN || !ADMIN_CHAT_ID || !BLOB_TOKEN) {
    return res.status(503).json({ ok: false, error: "Приём заявок временно не настроен. Попробуйте позже." });
  }
  try {
    const body = typeof req.body === "string" ? JSON.parse(req.body) : req.body || {};
    const user = verifyInitData(body.initData);
    if (!user) return res.status(401).json({ ok: false, error: "Не удалось подтвердить Telegram-профиль. Закройте приложение и откройте его заново." });
    const customer = String(body.customer || "").trim().slice(0, 80);
    const phone = String(body.phone || "").trim().slice(0, 30);
    const service = String(body.service || "").trim().slice(0, 80);
    if (!customer || !phone || !service) return res.status(400).json({ ok: false, error: "Заполните имя, телефон и услугу." });
    const id = randomBytes(4).toString("hex").toUpperCase();
    const request = {
      id,
      status: "new",
      createdAt: Date.now(),
      customer,
      phone,
      service,
      address: String(body.address || "").trim().slice(0, 160),
      details: String(body.details || "").trim().slice(0, 2000),
      username: user.username || "",
      telegramUserId: user.id,
      photos: [],
    };
    const photoList = Array.isArray(body.photos) ? body.photos.slice(0, 3) : [];
    const caption = [
      `НОВАЯ ЗАЯВКА БСС №${id}`,
      `Услуга: ${service}`,
      `Клиент: ${customer}`,
      `Телефон: ${phone}`,
      `Telegram: ${user.username ? "@" + user.username : user.first_name || user.id}`,
      `Объект: ${request.address || "не указан"}`,
      `Описание: ${request.details || "не указано"}`,
    ].join("\n");
    const blobPath = `requests/${id}.json`;
    await put(blobPath, JSON.stringify(request), {
      access: "private",
      addRandomSuffix: false,
      allowOverwrite: true,
      contentType: "application/json",
      token: BLOB_TOKEN,
    });
    await telegram("sendMessage", { chat_id: ADMIN_CHAT_ID, text: caption });
    for (const photo of photoList) {
      if (typeof photo?.data !== "string" || photo.data.length > 2_100_000) continue;
      const fileId = await sendPhoto(photo, `Фото к заявке №${id}`);
      if (fileId) request.photos.push(fileId);
    }
    if (request.photos.length) {
      await put(blobPath, JSON.stringify(request), {
        access: "private",
        addRandomSuffix: false,
        allowOverwrite: true,
        contentType: "application/json",
        token: BLOB_TOKEN,
      });
    }
    return res.status(200).json({ ok: true, id });
  } catch (error) {
    console.error("Mini App lead error:", error);
    return res.status(500).json({ ok: false, error: "Не удалось отправить заявку. Попробуйте ещё раз или свяжитесь с нами напрямую." });
  }
}