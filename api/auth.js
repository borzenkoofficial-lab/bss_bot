import { currentCustomer, clearCustomerSession, getSupabaseConfig, query, setCustomerSession, supabaseRequest } from "./_db.js";

function clean(value, max = 160) { return String(value || "").trim().slice(0, max); }

async function authCall(path, body) {
  const { url, key } = getSupabaseConfig();
  const response = await fetch(`${url}${path}`, {
    method: "POST",
    headers: { apikey: key, "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.msg || data.message || data.error_description || data.error || "Ошибка авторизации.");
  return data;
}

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store, private");
  const action = String(req.query?.action || "");
  try {
    if (req.method === "GET" && (action === "me" || action === "history")) {
      const user = await currentCustomer(req, res);
      if (!user) return res.status(401).json({ ok: false, error: "Войдите в личный кабинет." });
      const profile = await query("select full_name, phone, email, address from public.profiles where id=$1", [user.id]);
      if (action === "me") return res.status(200).json({ ok: true, user: { id: user.id, email: user.email }, profile: profile.rows[0] || {} });
      const requests = await query(
        `select r.id, r.display_id, r.customer_name, r.phone, r.email, r.service, r.address, r.details, r.status, r.source, r.created_at, r.updated_at,
          coalesce(json_agg(json_build_object('path',p.storage_path,'type',p.content_type)) filter (where p.id is not null),'[]'::json) as photos
         from public.requests r left join public.request_photos p on p.request_id=r.id
         where r.customer_id=$1 group by r.id order by r.created_at desc limit 100`,
        [user.id]
      );
      return res.status(200).json({ ok: true, requests: requests.rows });
    }
    if (req.method !== "POST") return res.status(405).json({ ok: false, error: "Method not allowed." });
    const body = typeof req.body === "string" ? JSON.parse(req.body) : req.body || {};
    if (action === "signup") {
      const email = clean(body.email, 120).toLowerCase();
      const password = String(body.password || "");
      const fullName = clean(body.full_name, 80);
      const phone = clean(body.phone, 30);
      if (!email || !/^\S+@\S+\.\S+$/.test(email) || password.length < 8 || !fullName || phone.length < 5) {
        return res.status(400).json({ ok: false, error: "Укажите имя, телефон, корректную почту и пароль не короче 8 символов." });
      }
      const data = await authCall("/auth/v1/signup", { email, password, data: { full_name: fullName, phone } });
      if (data.access_token) setCustomerSession(res, data);
      return res.status(200).json({ ok: true, confirmationRequired: !data.access_token, user: data.user ? { id: data.user.id, email: data.user.email } : null });
    }
    if (action === "login") {
      const email = clean(body.email, 120).toLowerCase();
      const password = String(body.password || "");
      if (!email || !password) return res.status(400).json({ ok: false, error: "Введите почту и пароль." });
      const data = await authCall("/auth/v1/token?grant_type=password", { email, password });
      setCustomerSession(res, data);
      return res.status(200).json({ ok: true, user: { id: data.user.id, email: data.user.email } });
    }
    if (action === "logout") {
      const user = await currentCustomer(req, res).catch(() => null);
      if (user) {
        const { url, key } = getSupabaseConfig();
        const access = (req.headers.cookie || "").split(";").map(x => x.trim()).find(x => x.startsWith("bss_customer_access="))?.slice("bss_customer_access=".length);
        if (access) await fetch(`${url}/auth/v1/logout`, { method: "POST", headers: { apikey: key, Authorization: `Bearer ${decodeURIComponent(access)}` } }).catch(() => {});
      }
      clearCustomerSession(res);
      return res.status(200).json({ ok: true });
    }
    if (action === "profile") {
      const user = await currentCustomer(req, res);
      if (!user) return res.status(401).json({ ok: false, error: "Войдите в личный кабинет." });
      const fullName = clean(body.full_name, 80);
      const phone = clean(body.phone, 30);
      const email = clean(body.email, 120);
      const address = clean(body.address, 160);
      if (!fullName || phone.length < 5) return res.status(400).json({ ok: false, error: "Укажите имя и телефон." });
      const result = await query(
        `insert into public.profiles (id,full_name,phone,email,address)
         values ($1,$2,$3,$4,$5)
         on conflict (id) do update set full_name=excluded.full_name, phone=excluded.phone, email=excluded.email, address=excluded.address
         returning full_name,phone,email,address`,
        [user.id, fullName, phone, email, address]
      );
      return res.status(200).json({ ok: true, profile: result.rows[0] });
    }
    return res.status(400).json({ ok: false, error: "Неизвестное действие." });
  } catch (error) {
    console.error("Customer auth failed:", error.message);
    return res.status(400).json({ ok: false, error: error.message || "Не удалось выполнить запрос." });
  }
}
