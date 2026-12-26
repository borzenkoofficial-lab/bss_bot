import pg from "pg";

const { Pool } = pg;
let pool;

export function getPool() {
  const connectionString = process.env.POSTGRESQL_POSTGRES_URL_NON_POOLING
    || process.env.POSTGRESQL_POSTGRES_URL
    || process.env.DATABASE_URL;
  if (!connectionString) throw new Error("Supabase PostgreSQL connection is not configured.");
  if (!pool) {
    pool = new Pool({
      connectionString,
      ssl: { rejectUnauthorized: false },
      max: 3,
      idleTimeoutMillis: 10000,
      connectionTimeoutMillis: 8000,
      allowExitOnIdle: true,
    });
  }
  return pool;
}

export async function query(text, values = []) {
  return getPool().query(text, values);
}

export function getSupabaseConfig() {
  const url = process.env.POSTGRESQL_SUPABASE_URL || process.env.NEXT_PUBLIC_POSTGRESQL_SUPABASE_URL;
  const key = process.env.POSTGRESQL_SUPABASE_SERVICE_ROLE_KEY || process.env.POSTGRESQL_SUPABASE_SECRET_KEY;
  if (!url || !key) throw new Error("Supabase Auth/Storage credentials are not configured.");
  return { url: url.replace(/\/$/, ""), key };
}

export async function supabaseRequest(path, options = {}) {
  const { url, key } = getSupabaseConfig();
  const response = await fetch(`${url}${path}`, {
    ...options,
    headers: {
      apikey: key,
      Authorization: `Bearer ${key}`,
      ...(options.headers || {}),
    },
  });
  const body = await response.text();
  let data;
  try { data = body ? JSON.parse(body) : null; } catch { data = body; }
  if (!response.ok) {
    const message = data?.message || data?.msg || data?.error_description || data?.error || "Supabase request failed";
    throw new Error(message);
  }
  return data;
}

export function parseCookies(header = "") {
  return Object.fromEntries(header.split(";").map(part => {
    const index = part.indexOf("=");
    if (index < 0) return ["", ""];
    const key = part.slice(0, index).trim();
    try { return [key, decodeURIComponent(part.slice(index + 1).trim())]; }
    catch { return [key, part.slice(index + 1).trim()]; }
  }).filter(([key]) => key));
}

export function setCustomerSession(res, session) {
  const maxAge = Math.max(0, Math.min(60 * 60 * 24 * 30, Number(session.expires_in) || 3600));
  const access = encodeURIComponent(session.access_token || "");
  const refresh = encodeURIComponent(session.refresh_token || "");
  res.setHeader("Set-Cookie", [
    `bss_customer_access=${access}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAge}`,
    `bss_customer_refresh=${refresh}; Path=/api/auth; HttpOnly; Secure; SameSite=Lax; Max-Age=2592000`,
  ]);
}

export function clearCustomerSession(res) {
  res.setHeader("Set-Cookie", [
    "bss_customer_access=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0",
    "bss_customer_refresh=; Path=/api/auth; HttpOnly; Secure; SameSite=Lax; Max-Age=0",
  ]);
}

export async function currentCustomer(req) {
  const cookies = parseCookies(req.headers.cookie || "");
  const token = cookies.bss_customer_access;
  if (!token) return null;
  const { url, key } = getSupabaseConfig();
  const response = await fetch(`${url}/auth/v1/user`, {
    headers: { apikey: key, Authorization: `Bearer ${token}` },
  });
  if (!response.ok) return null;
  return response.json();
}
