const BOT_TOKEN = process.env.BOT_TOKEN;
const ADMIN_CHAT_ID = process.env.ADMIN_CHAT_ID;
const API = BOT_TOKEN ? `https://api.telegram.org/bot${BOT_TOKEN}` : null;

const services = [
  ["Демонтаж", "demontazh"],
  ["Укладка ламината", "laminat"],
  ["Наливные полы", "nalivnye-poly"],
  ["Отделочные работы", "otdelka"],
  ["Электромонтаж", "electrika"],
];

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

async function handleMessage(message) {
  const chatId = message.chat.id;
  const text = (message.text || "").trim();

  if (text.startsWith("/start")) {
    await telegram("sendMessage", {
      chat_id: chatId,
      text: "БСС — строительные и отделочные работы.\n\nРаботаем своей бригадой и собственным инструментом. Выберите услугу или оставьте заявку.",
      reply_markup: mainKeyboard(),
    });
    return;
  }

  if (text.startsWith("/services")) {
    await telegram("sendMessage", {
      chat_id: chatId,
      text: "Выберите направление работ:",
      reply_markup: servicesKeyboard(),
    });
    return;
  }

  // The client replies directly to the bot's request prompt.
  const repliedText = message.reply_to_message?.text || "";
  if (repliedText.startsWith("Заявка:")) {
    const service = repliedText.split("\n")[0].replace("Заявка:", "").trim();
    const customer = [message.from?.first_name, message.from?.last_name].filter(Boolean).join(" ");
    const username = message.from?.username ? `@${message.from.username}` : "не указан";
    const contact = message.contact?.phone_number || "не указан";
    const details = text || "Описание не добавлено";
    if (ADMIN_CHAT_ID) {
      await telegram("sendMessage", {
        chat_id: ADMIN_CHAT_ID,
        text: [
          "НОВАЯ ЗАЯВКА — БСС",
          `Услуга: ${service}`,
          `Клиент: ${customer || "не указано"}`,
          `Telegram: ${username}`,
          `Телефон: ${contact}`,
          `Задача: ${details}`,
        ].join("\n"),
      });
    }
    await telegram("sendMessage", {
      chat_id: chatId,
      text: "Заявка передана. Свяжемся с вами для уточнения объёма работ, стоимости и сроков.",
      reply_markup: mainKeyboard(),
    });
  }
}

async function handleCallback(query) {
  const chatId = query.message.chat.id;
  const data = query.data || "";

  await telegram("answerCallbackQuery", { callback_query_id: query.id });

  if (data === "apply" || data === "services") {
    await telegram("sendMessage", {
      chat_id: chatId,
      text: "Какой вид работ вас интересует?",
      reply_markup: servicesKeyboard(),
    });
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
      text: `Заявка: ${service}\n\nОтветьте на это сообщение одним сообщением: кратко опишите задачу и укажите номер телефона. Можно также прикрепить фото объекта.`,
      reply_markup: {
        force_reply: true,
        input_field_placeholder: "Описание работ и телефон",
      },
    });
  }
}

export default async function handler(req, res) {
  if (req.method === "GET") {
    res.status(200).send("BSS Telegram bot is running");
    return;
  }
  if (req.method !== "POST") {
    res.status(405).json({ ok: false, error: "Method not allowed" });
    return;
  }
  if (!BOT_TOKEN) {
    res.status(500).json({ ok: false, error: "BOT_TOKEN is not configured" });
    return;
  }

  try {
    const update = req.body;
    if (update?.message) await handleMessage(update.message);
    if (update?.callback_query) await handleCallback(update.callback_query);
    res.status(200).json({ ok: true });
  } catch (error) {
    console.error("Webhook error:", error);
    res.status(200).json({ ok: false });
  }
}
