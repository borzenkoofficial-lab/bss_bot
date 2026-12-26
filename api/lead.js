import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { put } from "@vercel/blob";

const BOT_TOKEN = process.env.TELEGRAM_BOT_TOKEN || process.env.BOT_TOKEN;
const ADMIN_CHAT_ID = process.env.ADMIN_CHAT_ID;
const BLOB_TOKEN = process.env.BLOB_READ_WRITE_TOKEN;

function verifyInitData(initData) {
  if (!BOT_TOKEN || !initData) return null;
  const { createHmac, timingSafeEqual } = awaitlessCrypto;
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
  if (req.method !== "POST") return res.status(405).json({ ok: false, error: "Method not allowed" });
  if (!BLOB_TOKEN) return res.status(503).json({ ok: false, error: "Приём заявок временно недоступен. Попробуйте позже." });
  try {
    const body = typeof req.body === "string" ? JSON.parse(req.body) : req.body || {};
    const initData = String(body.initData || "");
    let telegramUser = null;
    if (initData) {
      telegramUser = verifyTelegramUser(initData);
      if (!telegramUser) return res.status(401).json({ ok: false, error: "Не удалось подтвердить Telegram-профиль. Обновите приложение и попробуйте снова." });
    }

    const customer = String(body.customer || "").trim().slice(0, 80);
    const phone = String(body.phone || "").trim().slice(0, 30);
    const service = String(body.service || "").trim().slice(0, 80);
    if (!customer || !phone || !service) return res.status(400).json({ ok: false, error: "Заполните имя, телефон и услугу." });
    if (!/^.{5,30}$/.test(phone)) return res.status(400).json({ ok: false, error: "Проверьте номер телефона." });

    const id = randomBytes(4).toString("hex").toUpperCase();
    const request = {
      id, status: "new", createdAt: Date.now(), customer, phone, service,
      address: String(body.address || "").trim().slice(0, 160),
      details: String(body.details || "").trim().slice(0, 2000),
      username: telegramUser?.username || "",
      telegramUserId: telegramUser?.id || null,
      source: telegramUser ? "telegram-mini-app" : "web",
      photos: [],
    };

    const photoList = Array.isArray(body.photos) ? body.photos.slice(0, 3) : [];
    for (let i = 0; i < photoList.length; i++) {
      const photo = photoList[i];
      if (typeof photo?.data !== "string" || photo.data.length > 2_100_000) continue;
      const bytes = Buffer.from(photo.data, "base64");
      if (!bytes.length || bytes.length > 1_500_000) continue;
      const path = `requests/${id}/photo-${i + 1}.jpg`;
      const blob = await put(path, bytes, {
        access: "private", addRandomSuffix: false, allowOverwrite: true,
        contentType: "image/jpeg", token: BLOB_TOKEN,
      });
      request.photos.push({ pathname: blob.pathname, contentType: "image/jpeg" });
    }

    await put(`requests/${id}.json`, JSON.stringify(request), {
      access: "private", addRandomSuffix: false, allowOverwrite: true,
      contentType: "application/json", token: BLOB_TOKEN,
    });

    // Telegram notifications are optional. The same endpoint becomes Telegram-aware
    // later by adding the bot token and admin chat ID; web submissions work without them.
    if (BOT_TOKEN && ADMIN_CHAT_ID) {
      const caption = [
        `НОВАЯ ЗАЯВКА БСС №${id}`, `Услуга: ${service}`,
        `Клиент: ${customer}`, `Телефон: ${phone}`,
        `Объект: ${request.address || "не указан"}`,
        `Описание: ${request.details || "не указано"}`,
        `Источник: ${request.source}`,
      ].join("\n");
      try { await telegram("sendMessage", { chat_id: ADMIN_CHAT_ID, text: caption }); }
      catch (error) { console.error("Optional Telegram notification failed:", error.message); }
    }

    return res.status(200).json({ ok: true, id });
  } catch (error) {
    console.error("Lead submission failed:", error);
    return res.status(500).json({ ok: false, error: "Не удалось отправить заявку. Попробуйте ещё раз или свяжитесь с нами напрямую." });
  }
}
