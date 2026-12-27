import { randomBytes, timingSafeEqual } from "node:crypto";
import { list, put } from "@vercel/blob";

const BOT_TOKEN = process.env.TELEGRAM_BOT_TOKEN || process.env.BOT_TOKEN;
const ADMIN_CHAT_ID = process.env.ADMIN_CHAT_ID;
const BLOB_TOKEN = process.env.BLOB_READ_WRITE_TOKEN;
const WEBHOOK_SETUP_KEY = process.env.WEBHOOK_SETUP_KEY;
const WEBHOOK_SECRET = process.env.WEBHOOK_SECRET;
const API = BOT_TOKEN ? `https://api.telegram.org/bot${BOT_TOKEN}` : null;
function secureEquals(a,b){const left=Buffer.from(String(a||""));const right=Buffer.from(String(b||""));return left.length===right.length&&timingSafeEqual(left,right);}

const brand = {
  name: "БСС",
  subtitle: "СТРОИТЕЛЬСТВО · ДЕМОНТАЖ · ОТДЕЛКА",
  hero: "https://www.hilti.ch/content/hilti/E3/CH/fr/business/trades/building-and-construction/_jcr_content/mainSection/mainColumn/three_image_text_col/image_text_column_1/image.coreimg.png/1665049910023/l142310.png",
};

const services = [
  {
    key: "demontazh",
    title: "Демонтаж",
    short: "Чистый результат начинается с правильного демонтажа.",
    description: "Демонтажные работы любой сложности: от отдельных помещений до крупных коммерческих объектов.",
    includes: ["Стяжка, плитка и напольные покрытия", "Перегородки, стены и штукатурка", "Потолки и отделочные материалы", "Ручной и механизированный демонтаж"],
    photo: "https://www.hilti.ch/content/hilti/E3/CH/fr/business/trades/building-and-construction/_jcr_content/mainSection/mainColumn/three_image_text_col/image_text_column_1/image.coreimg.png/1665049910023/l142310.png",
  },
  {
    key: "laminat",
    title: "Укладка ламината",
    short: "Геометрия, аккуратные стыки и внимание к деталям.",
    description: "Подготовка основания и профессиональная укладка ламината с учетом геометрии помещения и требований производителя.",
    includes: ["Проверка и подготовка основания", "Подложка и укладка покрытия", "Подрезка, примыкания и пороги", "Монтаж плинтуса"],
    photo: "https://images.leadconnectorhq.com/image/f_webp/q_80/r_1200/u_https%3A/assets.cdn.filesafe.space/bNjyY3OdiDBb5anrWoE4/media/6987b1ed2dd9854c90d4396c.png",
  },
  {
    key: "nalivnye-poly",
    title: "Наливные полы",
    short: "Ровное основание под финишное покрытие.",
    description: "Подготовка основания и устройство самонивелирующихся полов с контролем уровня и толщины слоя.",
    includes: ["Оценка основания и перепадов", "Грунтование и подготовка", "Установка маяков при необходимости", "Заливка и распределение смеси"],
    photo: "https://upload-santon.storage.yandexcloud.net/upload/chto-takoe-nalivnoj-pol/chto-takoe-nalivnoj-pol-6.png",
  },
  {
    key: "otdelka",
    title: "Отделочные работы",
    short: "Подготовка поверхностей и чистовая отделка.",
    description: "Комплексные отделочные работы для квартир, коммерческих и технических помещений.",
    includes: ["Штукатурка и выравнивание стен", "Шпаклевка и шлифовка", "Грунтование и покраска", "Подготовка поверхностей под финиш"],
    photo: "https://www.siltek.ch/m1.png",
  },
  {
    key: "electrika",
    title: "Электромонтаж",
    short: "Аккуратный монтаж с вниманием к безопасности.",
    description: "Электромонтажные работы в рамках строительных и отделочных проектов. Состав и объем уточняются после осмотра задачи.",
    includes: ["Прокладка кабельных линий", "Монтаж подрозетников и точек", "Сборка и подключение оборудования", "Подготовка под чистовую отделку"],
    photo: "https://contractortrainingcenter.com/cdn/shop/articles/Electrical_Guide_b4ce6ea3-87fa-4b6a-a43e-d564459e0ca5.png?v=1779821815&width=1100",
  },
];

const portfolio = [
  "Курская, офис LADA — демонтаж старой отделки, восстановление оконных элементов, окраска и восстановление декоративных деталей.",
  "ВДНХ, павильон «Нефть» — демонтаж отделки колонн и подготовка поверхностей.",
  "Серпухов, поликлиника №7 — удаление поврежденной штукатурки после подтопления и обработка бетонных стен.",
  "Санкт-Петербург — демонтаж цементной стяжки толщиной около 15 см, площадь 300 м².",
  "Демонтаж кирпичных перегородок — 450 м² за 4 дня, вынос и организация удаления строительного мусора.",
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
      [{ text: "ОТКРЫТЬ ПРИЛОЖЕНИЕ", web_app: { url: "https://bss-bot.vercel.app" } }],
      [{ text: "УСЛУГИ", callback_data: "services" }, { text: "ПОРТФОЛИО", callback_data: "portfolio" }],
      [{ text: "ОСТАВИТЬ ЗАЯВКУ", callback_data: "apply" }],
      [{ text: "О КОМПАНИИ", callback_data: "about" }, { text: "СВЯЗАТЬСЯ", callback_data: "contact" }],
    ],
  };
}

function servicesKeyboard() {
  const rows = [];
  for (let i = 0; i < services.length; i += 2) {
    rows.push(services.slice(i, i + 2).map((service) => ({
      text: service.title.toUpperCase(),
      callback_data: `service:${service.key}`,
    })));
  }
  rows.push([{ text: "← ГЛАВНОЕ МЕНЮ", callback_data: "home" }]);
  return { inline_keyboard: rows };
}

function serviceByKey(key) {
  return services.find((service) => service.key === key);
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

async function sendPhotoMessage(chatId, photo, caption, replyMarkup) {
  try {
    return await telegram("sendPhoto", {
      chat_id: chatId,
      photo,
      caption,
      reply_markup: replyMarkup,
    });
  } catch (error) {
    console.error("Photo delivery failed:", error.message);
    return telegram("sendMessage", { chat_id: chatId, text: caption, reply_markup: replyMarkup });
  }
}

async function sendWelcome(chatId) {
  const caption = [
    "Б С С  /  CONSTRUCTION",
    "ДЕМОНТАЖ · ПОЛЫ · ОТДЕЛКА",
    "",
    "Работаем с частными и коммерческими объектами.",
    "Своя бригада, собственный инструмент, прямое взаимодействие без посредников.",
    "",
    "Выберите направление или расскажите о своей задаче — обсудим объем, сроки и стоимость.",
  ].join("\n");
  await sendPhotoMessage(chatId, brand.hero, caption, mainKeyboard());
}

async function sendServices(chatId) {
  await telegram("sendMessage", {
    chat_id: chatId,
    text: "НАПРАВЛЕНИЯ РАБОТ\n\nВыберите услугу, чтобы посмотреть описание и оставить заявку.",
    reply_markup: servicesKeyboard(),
  });
}

async function sendService(chatId, service) {
  const caption = [
    `БСС  /  ${service.title.toUpperCase()}`,
    "",
    service.short,
    "",
    service.description,
    "",
    "В РАБОТЫ МОЖЕТ ВХОДИТЬ:",
    ...service.includes.map((item) => `— ${item}`),
    "",
    "Чтобы рассчитать задачу, нажмите «Оставить заявку».",
    "Фото в карточках услуг — иллюстрации направления, не фотографии объектов БСС.",
  ].join("\n");
  await sendPhotoMessage(chatId, service.photo, caption, {
    inline_keyboard: [
      [{ text: "ОСТАВИТЬ ЗАЯВКУ", callback_data: `service:request:${service.key}` }],
      [{ text: "← ВСЕ УСЛУГИ", callback_data: "services" }, { text: "ГЛАВНОЕ МЕНЮ", callback_data: "home" }],
    ],
  });
}

async function startRequest(chatId, serviceTitle) {
  await telegram("sendMessage", {
    chat_id: chatId,
    text: [
      `Заявка: ${serviceTitle}`,
      "",
      "Опишите, что нужно сделать, где находится объект и какой примерный объем работ.",
      "Укажите номер телефона. При необходимости прикрепите фотографии следующим сообщением.",
      "",
      "Менеджер БСС свяжется с вами для уточнения деталей.",
    ].join("\n"),
    reply_markup: { force_reply: true, input_field_placeholder: "Описание задачи и телефон" },
  });
}

async function sendPortfolio(chatId) {
  await telegram("sendMessage", {
    chat_id: chatId,
    text: [
      "БСС  /  ВЫПОЛНЕННЫЕ РАБОТЫ",
      "",
      ...portfolio.map((item, index) => `${String(index + 1).padStart(2, "0")}  /  ${item}`),
      "",
      "Это часть выполненных объектов. Фотографии реальных работ добавим в галерею отдельно.",
    ].join("\n\n"),
    reply_markup: {
      inline_keyboard: [
        [{ text: "ОБСУДИТЬ МОЙ ОБЪЕКТ", callback_data: "apply" }],
        [{ text: "← ГЛАВНОЕ МЕНЮ", callback_data: "home" }],
      ],
    },
  });
}

async function sendAbout(chatId) {
  await telegram("sendMessage", {
    chat_id: chatId,
    text: [
      "БСС  /  О КОМПАНИИ",
      "",
      "Строительные и отделочные работы для частных и коммерческих объектов.",
      "",
      "— Работаем своей бригадой.",
      "— Используем собственный инструмент.",
      "— Берем на себя организацию и выполнение работ.",
      "— Обсуждаем задачу напрямую, без посредников.",
      "",
      "Опишите объект — подскажем по технологии, срокам и расчету.",
    ].join("\n"),
    reply_markup: {
      inline_keyboard: [
        [{ text: "ОСТАВИТЬ ЗАЯВКУ", callback_data: "apply" }],
        [{ text: "← ГЛАВНОЕ МЕНЮ", callback_data: "home" }],
      ],
    },
  });
}

async function sendContact(chatId) {
  await telegram("sendMessage", {
    chat_id: chatId,
    text: "Чтобы связаться с БСС, оставьте заявку и укажите номер телефона. Можно сразу приложить фотографии объекта и описать задачу.",
    reply_markup: {
      inline_keyboard: [
        [{ text: "ОСТАВИТЬ ЗАЯВКУ", callback_data: "apply" }],
        [{ text: "← ГЛАВНОЕ МЕНЮ", callback_data: "home" }],
      ],
    },
  });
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
      "BSS / ADMIN",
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
    await sendWelcome(chatId);
    return;
  }

  if (text.startsWith("/services")) {
    await sendServices(chatId);
    return;
  }

  if (text.startsWith("/portfolio")) {
    await sendPortfolio(chatId);
    return;
  }

  const repliedText = message.reply_to_message?.text || message.reply_to_message?.caption || "";
  if (repliedText.startsWith("Заявка:")) {
    const service = repliedText.split("\n")[0].replace("Заявка:", "").trim();
    const customer = [message.from?.first_name, message.from?.last_name].filter(Boolean).join(" ");
    const username = message.from?.username || "";
    const phone = message.contact?.phone_number || "";
    const details = [message.text, message.caption].filter(Boolean).join("\n") || "Описание не добавлено";
    const photos = message.photo?.length ? [message.photo[message.photo.length - 1].file_id] : [];
    const request = {
      id: randomBytes(4).toString("hex").toUpperCase(),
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
      text: "ЗАЯВКА ПРИНЯТА\n\nСпасибо. Информация сохранена. Мы свяжемся с вами для уточнения объема работ, стоимости и сроков.",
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
      return telegram("sendMessage", { chat_id: chatId, text: `Статус заявки №${id}: ${statuses[status]}.`, reply_markup: requestKeyboard(request) });
    }
    return;
  }

  await telegram("answerCallbackQuery", { callback_query_id: query.id });
  if (data === "home") return sendWelcome(chatId);
  if (data === "services") return sendServices(chatId);
  if (data === "portfolio") return sendPortfolio(chatId);
  if (data === "about") return sendAbout(chatId);
  if (data === "contact") return sendContact(chatId);
  if (data === "apply") return sendServices(chatId);

  if (data.startsWith("service:request:")) {
    const service = serviceByKey(data.slice("service:request:".length));
    return startRequest(chatId, service?.title || "Другая услуга");
  }

  if (data.startsWith("service:")) {
    const service = serviceByKey(data.slice("service:".length));
    if (service) return sendService(chatId, service);
  }
}

export default async function handler(req, res) {
  if (req.method === "GET" && req.query?.setup) {
    if (!WEBHOOK_SETUP_KEY || !secureEquals(req.query.setup, WEBHOOK_SETUP_KEY)) {
      return res.status(403).json({ ok: false, error: "Forbidden" });
    }
    if (!BOT_TOKEN) return res.status(400).json({ ok: false, error: "TELEGRAM_BOT_TOKEN is empty" });
    if (!WEBHOOK_SECRET) return res.status(503).json({ ok: false, error: "WEBHOOK_SECRET must be configured before setup" });
    try {
      const result = await telegram("setWebhook", {
        url: "https://bss-bot.vercel.app/api/webhook",
        secret_token: WEBHOOK_SECRET,
        allowed_updates: ["message", "callback_query"],
        drop_pending_updates: false,
      });
      return res.status(200).json({ ok: true, webhookConfigured: result, message: "Telegram webhook configured" });
    } catch (error) {
      return res.status(502).json({ ok: false, error: error.message });
    }
  }
  if (req.method === "GET") {
    return res.status(200).json({ service: "BSS Telegram bot", status: "ok" });
  }
  if (req.method !== "POST") return res.status(405).json({ ok: false, error: "Method not allowed" });
  if (!BOT_TOKEN) return res.status(500).json({ ok: false, error: "BOT_TOKEN is not configured" });
  if (!WEBHOOK_SECRET || !secureEquals(req.headers["x-telegram-bot-api-secret-token"], WEBHOOK_SECRET)) {
    return res.status(403).json({ ok: false, error: "Invalid webhook secret" });
  }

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
