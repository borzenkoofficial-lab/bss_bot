import { randomBytes } from "node:crypto";
import { list, put } from "@vercel/blob";

const BOT_TOKEN = process.env.TELEGRAM_BOT_TOKEN || process.env.BOT_TOKEN;
const ADMIN_CHAT_ID = process.env.ADMIN_CHAT_ID;
const BLOB_TOKEN = process.env.BLOB_READ_WRITE_TOKEN;
const API = BOT_TOKEN ? `https://api.telegram.org/bot${BOT_TOKEN}` : null;

const services = [
  ["Демонтаж", "demontazh"],
  ["Укладка ламината", "laminat"],
  ["Наливные полы", "nalivnye-poly"],
  ["Отделочные работы", "otdelka"],
  ["Электромонтаж", "electrika"],
];

const statuses = {
  new: "Новая",
  in_progress: "В работе",
  waiting: "Ожидает ответа",
  done: "Выполнена",
  rejected: "Отклонена",
};

async function telegram(method, payload) {
  const response = await fetch(`${API}/${method}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(payload),
  });
  const data = await response.json();
  if (!data.ok) throw new Error(data.description || "Telegram API error");
  return data.result;
}

function isAdmin(chatId) {
  return ADMIN_CHAT_ID && String(chatId) === String(ADMIN_CHAT_ID);
}

function mainKeyboard() {
  return {
    inline_keyboard: [
      [{ text: "Оставить заявку", callback_data: "apply" }],
      [{ text: "Услуги", callback_data: "services" }, { text: "Портфолио", callback_data: "portfolio" }],
    ],
  };
}

function servicesKeyboard() {
  return {
    inline_keyboard: services.map(([label, key]) => [{ text: label, callback_data: `service:${key}` }]),
  };
}

function serviceName(key) {
  return services.find(([, value]) => value === key)?.[0] || "Другая услуга";
}

function requestPath(id) {
  return `requests/${id}.json`;
}

async function saveRequest(request) {
  if (!BLOB_TOKEN) throw new Error("BLOB_READ_WRITE_TOKEN is not configured");
  await put(requestPath(request.id), JSON.stringify(request), {
    access: "private",
    addRandomSuffix: false,
    allowOverwrite: true,
    contentType: "application/json",
    token: BLOB_TOKEN,
  });
}

async function getRequests() {
  if (!BLOB_TOKEN) throw new Error("BLOB_READ_WRITE_TOKEN is not configured");
  const result = await list({ prefix: "requests/", limit: 1000, token: BLOB_TOKEN });
  const requests = await Promise.all((result.blobs || []).map(async (blob) => {
    const response = await fetch(blob.url, {
      headers: { Authorization: `Bearer ${BLOB_TOKEN}` },
    });
    if (!response.ok) throw new Error(`Cannot read request ${blob.pathname}`);
    return response.json();
  }));
  return requests.sort((a, b) => b.createdAt - a.createdAt);
}

async function getRequest(id) {
  return (await getRequests()).find((request) => request.id === id);
}

function adminMenuKeyboard() {
  return {
    inline_keyboard: [
      [{ text: "🆕 Новые заявки", callback_data: "admin:list:new" }],
      [{ text: "🛠 В работе", callback_data: "admin:list:in_progress" }],
      [{ text: "⏳ Ожидают ответа", callback_data: "admin:list:waiting" }],
      [{ text: "✅ Завершённые", callback_data: "admin:list:done" }],
      [{ text: "📋 Все заявки", callback_data: "admin:list:all" }],
    ],
  };
}

function requestKeyboard(request) {
  return {
    inline_keyboard: [
      [{ text: "🛠 В работу", callback_data: `admin:status:${request.id}:in_progress` }],
      [{ text: "⏳ Ожидает ответа", callback_data: `admin:status:${request.id}:waiting` }],
      [{ text: "✅ Выполнена", callback_data: `admin:status:${request.id}:done` }],
      [{ text: "❌ Отклонить", callback_data: `admin:status:${request.id}:rejected` }],
      [{ text: "↩️ К панели", callback_data: "admin:home" }],
    ],
  };
}

function formatRequest(request) {
  return [
    `ЗАЯВКА №${request.id}`,
    `Статус: ${statuses[request.status] || request.status}`,
    `Дата: ${new Date(request.createdAt).toLocaleString("ru-RU", { timeZone: "Europe/Moscow" })}`,
    `Услуга: ${request.service}`,
    `Клиент: ${request.customer || "не указано"}`,
    `Telegram: ${request.username ? "@" + request.username : "не указан"}`,
    `Телефон: ${request.phone || "не указан"}`,
    `Описание: ${request.details || "не указано"}`,
    `Фото: ${request.photos?.length || 0}`,
  ].join("\n");
}

async function sendAdminRequest(request) {
  if (!ADMIN_CHAT_ID) return;
  await telegram("sendMessage", {
    chat_id: ADMIN_CHAT_ID,
    text: formatRequest(request),
    reply_markup: requestKeyboard(request),
  });
  for (const photo of request.photos || []) {
    await telegram("sendPhoto", {
      chat_id: ADMIN_CHAT_ID,
      photo,
      caption: `Фото к заявке №${request.id}`,
    });
  }
}

async function showAdminList(chatId, filter) {
  const all = await getRequests();
  const filtered = filter === "all" ? all : all.filter((item) => item.status === filter);
  const title = filter === "all" ? "Все заявки" : `Заявки: ${statuses[filter] || filter}`;
  if (!filtered.length) {
    await telegram("sendMessage", { chat_id: chatId, text: `${title}\n\nЗаявок пока нет.`, reply_markup: adminMenuKeyboard() });
    return;
  }
  const rows = filtered.slice(0, 20).map((item) => [{
    text: `№${item.id} · ${item.service} · ${item.customer || "Клиент"}`,
    callback_data: `admin:open:${item.id}`,
  }]);
  rows.push([{ text: "↩️ К панели", callback_data: "admin:home" }]);
  await telegram("sendMessage", {
    chat_id: chatId,
    text: `${title}. Показаны последние ${Math.min(filtered.length, 20)} из ${filtered.length}.`,
    reply_markup: { inline_keyboard: rows },
  });
}

async function showAdminHome(chatId) {
  const all = await getRequests();
  const count = (status) => all.filter((item) => item.status === status).length;
  await telegram("sendMessage", {
    chat_id: chatId,
    text: [
      "АДМИН-ПАНЕЛЬ БСС",
      `Всего заявок: ${all.length}`,
      `Новые: ${count("new")}`,
      `В работе: ${count("in_progress")}`,
      `Ожидают ответа: ${count("waiting")}`,
      `Завершённые: ${count("done")}`,
      "",
      "Выберите раздел:",
    ].join("\n"),
    reply_markup: adminMenuKeyboard(),
  });
}

async function handleMessage(message) {
  const chatId = message.chat.id;
  const text = (message.text || "").trim();

  if (text.startsWith("/id")) {
    await telegram("sendMessage", { chat_id: chatId, text: `Ваш Telegram Chat ID: ${chatId}` });
    return;
  }

  if (text.startsWith("/admin")) {
    if (!isAdmin(chatId)) {
      await telegram("sendMessage", { chat_id: chatId, text: "Доступ запрещён." });
      return;
    }
    await showAdminHome(chatId);
    return;
  }

  if (text.startsWith("/start")) {
    await telegram("sendMessage", {
      chat_id: chatId,
      text: "БСС — строительные и отделочные работы.\n\nРаботаем своей бригадой и собственным инструментом. Выберите услугу или оставьте заявку.",
      reply_markup: mainKeyboard(),
    });
    return;
  }

  if (text.startsWith("/services")) {
    await telegram("sendMessage", { chat_id: chatId, text: "Выберите направление работ:", reply_markup: servicesKeyboard() });
    return;
  }

  const repliedText = message.reply_to_message?.text || "";
  if (repliedText.startsWith("Заявка:")) {
    const service = repliedText.split("\n")[0].replace("Заявка:", "").trim();
    const customer = [message.from?.first_name, message.from?.last_name].filter(Boolean).join(" ");
    const username = message.from?.username || "";
    const phone = message.contact?.phone_number || "";
    const details = [message.text, message.caption].filter(Boolean).join("\n") || "Описание не добавлено";
    const photos = message.photo?.length ? [message.photo[message.photo.length - 1].file_id] : [];
    const request = {
      id: randomBytes(3).toString("hex").toUpperCase(),
      status: "new",
      createdAt: Date.now(),
      service,
      customer,
      username,
      phone,
      details,
      photos,
      customerChatId: chatId,
    };
    await saveRequest(request);
    await sendAdminRequest(request);
    await telegram("sendMessage", {
      chat_id: chatId,
      text: "Заявка принята и сохранена. Мы свяжемся с вами для уточнения объёма работ, стоимости и сроков.",
      reply_markup: mainKeyboard(),
    });
  }
}

async function handleCallback(query) {
  const chatId = query.message.chat.id;
  const data = query.data || "";

  if (data.startsWith("admin:")) {
    if (!isAdmin(chatId)) {
      await telegram("answerCallbackQuery", { callback_query_id: query.id, text: "Доступ запрещён.", show_alert: true });
      return;
    }
    await telegram("answerCallbackQuery", { callback_query_id: query.id });
    if (data === "admin:home") return showAdminHome(chatId);
    if (data.startsWith("admin:list:")) return showAdminList(chatId, data.split(":")[2]);
    if (data.startsWith("admin:open:")) {
      const request = await getRequest(data.split(":")[2]);
      if (!request) return telegram("sendMessage", { chat_id: chatId, text: "Заявка не найдена.", reply_markup: adminMenuKeyboard() });
      return telegram("sendMessage", { chat_id: chatId, text: formatRequest(request), reply_markup: requestKeyboard(request) });
    }
    if (data.startsWith("admin:status:")) {
      const [, , id, status] = data.split(":");
      if (!statuses[status]) return;
      const request = await getRequest(id);
      if (!request) return telegram("sendMessage", { chat_id: chatId, text: "Заявка не найдена." });
      request.status = status;
      request.updatedAt = Date.now();
      await saveRequest(request);
      await telegram("sendMessage", { chat_id: chatId, text: `Статус заявки №${id}: ${statuses[status]}.`, reply_markup: requestKeyboard(request) });
      return;
    }
  }

  await telegram("answerCallbackQuery", { callback_query_id: query.id });
  if (data === "apply" || data === "services") {
    await telegram("sendMessage", { chat_id: chatId, text: "Какой вид работ вас интересует?", reply_markup: servicesKeyboard() });
    return;
  }
  if (data === "portfolio") {
    await telegram("sendMessage", {
      chat_id: chatId,
      text: "Портфолио объектов и выполненных работ подготовим к публикации. Чтобы обсудить похожую задачу, оставьте заявку.",
      reply_markup: mainKeyboard(),
    });
    return;
  }
  if (data.startsWith("service:")) {
    const service = serviceName(data.slice("service:".length));
    await telegram("sendMessage", {
      chat_id: chatId,
      text: `Заявка: ${service}\n\nОтветьте на это сообщение: опишите задачу, укажите телефон. Фото можно отправить ответом на это сообщение.`,
      reply_markup: { force_reply: true, input_field_placeholder: "Описание работ и телефон" },
    });
  }
}

export default async function handler(req, res) {
  if (req.method === "GET") {
    return res.status(200).json({
      service: "BSS Telegram bot",
      status: "deployed",
      telegramTokenConfigured: Boolean(BOT_TOKEN),
      adminConfigured: Boolean(ADMIN_CHAT_ID),
      storageConfigured: Boolean(BLOB_TOKEN),
      webhookReady: Boolean(BOT_TOKEN && ADMIN_CHAT_ID && BLOB_TOKEN),
    });
  }
  if (req.method !== "POST") return res.status(405).json({ ok: false, error: "Method not allowed" });
  if (!BOT_TOKEN) return res.status(500).json({ ok: false, error: "BOT_TOKEN is not configured" });

  try {
    const update = req.body;
    if (update?.message) await handleMessage(update.message);
    if (update?.callback_query) await handleCallback(update.callback_query);
    return res.status(200).json({ ok: true });
  } catch (error) {
    console.error("Webhook error:", error);
    return res.status(200).json({ ok: false });
  }
}
