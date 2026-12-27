import { createHmac, timingSafeEqual, randomUUID } from "node:crypto";
import { getSupabaseConfig, query } from "./_db.js";
import { ensureLegacyProjects } from "./_legacy-projects.js";

const PASSWORD = process.env.BSS_ADMIN_PASSWORD;
const SESSION_SECRET = process.env.BSS_ADMIN_SESSION_SECRET;
const COOKIE = "bss_admin_session";
const SESSION_SECONDS = 7 * 24 * 60 * 60;
const STATUSES = new Set(["new", "in_progress", "waiting", "done", "rejected"]);
const BUCKET = "project-media";

let loginRateTableReady;
async function ensureLoginRateTable(){
  if(!loginRateTableReady){
    loginRateTableReady=query(`create table if not exists public.admin_login_attempts(
      fingerprint text primary key,
      window_started_at timestamptz not null default now(),
      attempts integer not null default 0,
      blocked_until timestamptz
    )`).catch(error=>{loginRateTableReady=null;throw error;});
  }
  return loginRateTableReady;
}
function loginFingerprint(req){
  const forwarded=String(req.headers["x-real-ip"]||req.headers["x-forwarded-for"]||"").split(",")[0].trim().slice(0,128);
  return createHmac("sha256",SESSION_SECRET).update(forwarded||"unknown-client").digest("hex");
}
async function loginIsBlocked(fingerprint){
  await ensureLoginRateTable();
  const result=await query("select blocked_until from public.admin_login_attempts where fingerprint=$1",[fingerprint]);
  const blockedUntil=result.rows[0]?.blocked_until?new Date(result.rows[0].blocked_until).getTime():0;
  return Number.isFinite(blockedUntil)&&blockedUntil>Date.now()?blockedUntil:0;
}
async function recordLoginFailure(fingerprint){
  await query(`insert into public.admin_login_attempts(fingerprint,window_started_at,attempts,blocked_until)
    values($1,now(),1,null)
    on conflict(fingerprint) do update set
      attempts=case when public.admin_login_attempts.window_started_at<now()-interval '15 minutes' then 1 else public.admin_login_attempts.attempts+1 end,
      window_started_at=case when public.admin_login_attempts.window_started_at<now()-interval '15 minutes' then now() else public.admin_login_attempts.window_started_at end,
      blocked_until=case
        when public.admin_login_attempts.window_started_at<now()-interval '15 minutes' then null
        when public.admin_login_attempts.attempts+1>=5 then now()+interval '15 minutes'
        else null end`,[fingerprint]);
}

function sign(value) { return createHmac("sha256", SESSION_SECRET).update(value).digest("base64url"); }
function safeEqual(a, b) { const aa=Buffer.from(String(a)); const bb=Buffer.from(String(b)); return aa.length===bb.length && timingSafeEqual(aa,bb); }
function cookieValue(header="") { const item=header.split(";").map(v=>v.trim()).find(v=>v.startsWith(COOKIE+"=")); return item?decodeURIComponent(item.slice(COOKIE.length+1)):""; }
function validSession(req) {
  if (!SESSION_SECRET) return false;
  const token=cookieValue(req.headers.cookie||""); const [payload,signature]=token.split(".");
  if(!payload||!signature||!safeEqual(sign(payload),signature)) return false;
  try { const data=JSON.parse(Buffer.from(payload,"base64url").toString("utf8")); return Number.isFinite(data.exp)&&data.exp>Date.now(); } catch { return false; }
}
function setSession(res) {
  const payload=Buffer.from(JSON.stringify({exp:Date.now()+SESSION_SECONDS*1000})).toString("base64url");
  res.setHeader("Set-Cookie",`${COOKIE}=${encodeURIComponent(payload+"."+sign(payload))}; Path=/api/admin; HttpOnly; Secure; SameSite=Lax; Max-Age=${SESSION_SECONDS}`);
}
function clearSession(res) { res.setHeader("Set-Cookie",`${COOKIE}=; Path=/api/admin; HttpOnly; Secure; SameSite=Lax; Max-Age=0`); }
function shape(row) {
  return {id:row.id,displayId:row.display_id,customer:row.customer_name,phone:row.phone,email:row.email,service:row.service,address:row.address,details:row.details,status:row.status,source:row.source,username:row.telegram_user_id||"",createdAt:row.created_at,updatedAt:row.updated_at,photos:row.photos||[]};
}
function shapeProject(row) {
  return {id:row.id,title:row.title,summary:row.summary||"",category:row.category||"",area:row.area||"",location:row.location||"",description:row.description||"",facts:row.facts||[],media:row.media||[],published:row.published,sortOrder:row.sort_order||0,createdAt:row.created_at,updatedAt:row.updated_at};
}
async function ensureProjects() {
  await ensureLegacyProjects();
  const {url,key}=getSupabaseConfig();
  const response=await fetch(url+"/storage/v1/bucket",{method:"POST",headers:{apikey:key,Authorization:`Bearer ${key}`,"Content-Type":"application/json"},body:JSON.stringify({id:BUCKET,name:BUCKET,public:true,file_size_limit:52428800,allowed_mime_types:["image/jpeg","image/png","image/webp","image/heic","video/mp4","video/quicktime","video/webm"]})});
  if(!response.ok && response.status!==409) { const body=await response.text(); if(!/already exists|duplicate/i.test(body)) throw new Error("Не удалось подготовить хранилище объектов."); }
}
async function removeMedia(paths) {
  const clean=(Array.isArray(paths)?paths:[]).filter(p=>typeof p==="string"&&p.startsWith("projects/")&&!p.includes(".."));
  if(!clean.length)return;
  const {url,key}=getSupabaseConfig();
  await fetch(url+"/storage/v1/object/"+BUCKET,{method:"DELETE",headers:{apikey:key,Authorization:`Bearer ${key}`,"Content-Type":"application/json"},body:JSON.stringify({prefixes:clean})});
}
async function getRequests() {
  const result=await query(`select r.*, coalesce(json_agg(json_build_object('pathname',p.storage_path,'contentType',p.content_type)) filter (where p.id is not null),'[]'::json) as photos from public.requests r left join public.request_photos p on p.request_id=r.id group by r.id order by r.created_at desc limit 500`);
  return result.rows.map(shape);
}
async function getProjects() {
  await ensureProjects();
  const result=await query("select * from public.projects order by sort_order asc, updated_at desc");
  return result.rows.map(shapeProject);
}
export default async function handler(req,res) {
  res.setHeader("Cache-Control","no-store, private");
  if(!PASSWORD||!SESSION_SECRET) return res.status(503).json({ok:false,error:"Панель не настроена: добавьте секреты администратора в Vercel."});
  const action=String(req.query?.action||"");
  if(req.method==="GET"&&req.query?.photo) {
    if(!validSession(req)) return res.status(401).json({ok:false,error:"Требуется вход."});
    const pathname=String(req.query.photo);
    if(!/^[0-9a-f-]{36}\/photo-[1-3]\.(jpg|png)$/.test(pathname)) return res.status(400).json({ok:false,error:"Некорректный файл."});
    try {
      const {url,key}=getSupabaseConfig();
      const response=await fetch(`${url}/storage/v1/object/authenticated/request-photos/${pathname}`,{headers:{apikey:key,Authorization:`Bearer ${key}`}});
      if(!response.ok)return res.status(404).end();
      const bytes=Buffer.from(await response.arrayBuffer());
      res.setHeader("Content-Type",pathname.endsWith(".png")?"image/png":"image/jpeg");res.setHeader("Content-Length",String(bytes.length));res.setHeader("Cache-Control","private, no-store");
      return res.status(200).send(bytes);
    } catch(error) { console.error("Photo read failed:",error.message);return res.status(404).end(); }
  }
  if(req.method==="POST") {
    let body;
    try { body=typeof req.body==="string"?JSON.parse(req.body):req.body||{}; } catch { return res.status(400).json({ok:false,error:"Некорректные данные."}); }
    if(body.action==="login") {
      const fingerprint=loginFingerprint(req);
      const blockedUntil=await loginIsBlocked(fingerprint);
      if(blockedUntil){
        res.setHeader("Retry-After",String(Math.max(1,Math.ceil((blockedUntil-Date.now())/1000))));
        return res.status(429).json({ok:false,error:"Слишком много попыток входа. Повторите через 15 минут."});
      }
      const supplied=createHmac("sha256",SESSION_SECRET).update(String(body.password||"")).digest();
      const expected=createHmac("sha256",SESSION_SECRET).update(PASSWORD).digest();
      if(!timingSafeEqual(supplied,expected)){
        await recordLoginFailure(fingerprint);
        return res.status(401).json({ok:false,error:"Неверный пароль."});
      }
      await query("delete from public.admin_login_attempts where fingerprint=$1",[fingerprint]);
      setSession(res);return res.status(200).json({ok:true});
    }
    if(body.action==="logout"){clearSession(res);return res.status(200).json({ok:true});}
    if(!validSession(req))return res.status(401).json({ok:false,error:"Сессия истекла. Войдите снова."});
    if(body.action==="review-moderate") {
      const id=String(body.id||""),published=body.published===true;
      if(!/^[0-9a-f-]{36}$/i.test(id))return res.status(400).json({ok:false,error:"Некорректный отзыв."});
      const result=await query("update public.reviews set published=$2 where id=$1 returning id",[id,published]);
      if(!result.rows[0])return res.status(404).json({ok:false,error:"Отзыв не найден."});
      return res.status(200).json({ok:true});
    }
    if(body.action==="review-delete") {
      const id=String(body.id||"");
      if(!/^[0-9a-f-]{36}$/i.test(id))return res.status(400).json({ok:false,error:"Некорректный отзыв."});
      const result=await query("delete from public.reviews where id=$1 returning id",[id]);
      if(!result.rows[0])return res.status(404).json({ok:false,error:"Отзыв не найден."});
      return res.status(200).json({ok:true});
    }
    if(body.action==="status") {
      const id=String(body.id||""),status=String(body.status||"");
      if(!/^[0-9a-f-]{36}$/.test(id)||!STATUSES.has(status))return res.status(400).json({ok:false,error:"Некорректный статус."});
      const result=await query("update public.requests set status=$2,updated_at=now() where id=$1 returning id",[id,status]);
      if(!result.rows[0])return res.status(404).json({ok:false,error:"Заявка не найдена."});
      const refreshed=await query(`select r.*,coalesce(json_agg(json_build_object('pathname',p.storage_path,'contentType',p.content_type)) filter(where p.id is not null),'[]'::json) as photos from public.requests r left join public.request_photos p on p.request_id=r.id where r.id=$1 group by r.id`,[id]);
      return res.status(200).json({ok:true,item:shape(refreshed.rows[0])});
    }
    if(body.action==="media-sign") {
      const type=String(body.type||"");const name=String(body.name||"file").slice(0,100);
      const allowed=new Set(["image/jpeg","image/png","image/webp","image/heic","video/mp4","video/quicktime","video/webm"]);
      if(!allowed.has(type))return res.status(400).json({ok:false,error:"Формат файла не поддерживается."});
      const ext=({ "image/jpeg":"jpg","image/png":"png","image/webp":"webp","image/heic":"heic","video/mp4":"mp4","video/quicktime":"mov","video/webm":"webm"})[type];
      await ensureProjects();
      const path=`projects/${randomUUID()}/${randomUUID()}.${ext}`;
      const {url,key}=getSupabaseConfig();
      const signed=await fetch(`${url}/storage/v1/object/upload/sign/${BUCKET}/${path}`,{method:"POST",headers:{apikey:key,Authorization:`Bearer ${key}`,"Content-Type":type,"x-upsert":"false"}});
      const data=await signed.json().catch(()=>({}));
      if(!signed.ok)throw new Error(data.message||"Не удалось подготовить загрузку файла.");
      return res.status(200).json({ok:true,uploadUrl:url+"/storage/v1"+data.url,publicUrl:`${url}/storage/v1/object/public/${BUCKET}/${path}`,path,type,name});
    }
    if(body.action==="project-save") {
      await ensureProjects();
      const id=/^[0-9a-f-]{36}$/i.test(String(body.id||""))?String(body.id):randomUUID();
      const title=String(body.title||"").trim().slice(0,120);
      const summary=String(body.summary||"").trim().slice(0,180);
      const category=String(body.category||"").trim().slice(0,80);
      const area=String(body.area||"").trim().slice(0,80);
      const location=String(body.location||"").trim().slice(0,120);
      const description=String(body.description||"").trim().slice(0,4000);
      const facts=Array.isArray(body.facts)?body.facts.map(x=>String(x).trim().slice(0,100)).filter(Boolean).slice(0,8):[];
      const media=Array.isArray(body.media)?body.media.slice(0,10):[];
      if(!title)return res.status(400).json({ok:false,error:"Укажите название объекта."});
      if(media.some(m=>!m||typeof m.path!=="string"||!(m.path.startsWith("projects/")||m.path.startsWith("legacy:"))||!(m.url||"").startsWith("https://")&&!(m.path.startsWith("legacy:")&&(m.url||"").startsWith("data:image/"))||!["image","video"].includes(m.kind)))return res.status(400).json({ok:false,error:"Проверьте список фото и видео."});
      const old=await query("select media from public.projects where id=$1",[id]);
      const oldMedia=old.rows[0]?.media||[];
      await query(`insert into public.projects(id,title,summary,category,area,location,description,facts,media,published,sort_order,updated_at)
        values($1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9::jsonb,$10,$11,now())
        on conflict(id) do update set title=excluded.title,summary=excluded.summary,category=excluded.category,area=excluded.area,location=excluded.location,description=excluded.description,facts=excluded.facts,media=excluded.media,published=excluded.published,sort_order=excluded.sort_order,updated_at=now()`,
        [id,title,summary,category,area,location,description,JSON.stringify(facts),JSON.stringify(media),body.published!==false,Number.isFinite(Number(body.sortOrder))?Number(body.sortOrder):0]);
      const keep=new Set(media.map(m=>m.path));
      await removeMedia(oldMedia.filter(m=>!keep.has(m.path)).map(m=>m.path));
      const saved=await query("select * from public.projects where id=$1",[id]);
      return res.status(200).json({ok:true,project:shapeProject(saved.rows[0])});
    }
    if(body.action==="project-delete") {
      await ensureProjects();const id=String(body.id||"");
      if(!/^[0-9a-f-]{36}$/i.test(id))return res.status(400).json({ok:false,error:"Некорректный объект."});
      const old=await query("delete from public.projects where id=$1 returning media",[id]);
      if(!old.rows[0])return res.status(404).json({ok:false,error:"Объект не найден."});
      await removeMedia(old.rows[0].media||[]);
      return res.status(200).json({ok:true});
    }
    if(body.action==="status"||body.action==="project-save"||body.action==="project-delete"||body.action==="media-sign")return res.status(400).json({ok:false,error:"Не удалось выполнить действие."});
    return res.status(400).json({ok:false,error:"Неизвестное действие."});
  }
  if(req.method==="GET"&&action==="list") {
    if(!validSession(req))return res.status(401).json({ok:false,error:"Требуется вход."});
    try{return res.status(200).json({ok:true,requests:await getRequests()});}
    catch(error){console.error("Admin list failed:",error);return res.status(500).json({ok:false,error:"Не удалось загрузить заявки."});}
  }
  if(req.method==="GET"&&action==="reviews") {
    if(!validSession(req))return res.status(401).json({ok:false,error:"Требуется вход."});
    try {
      const result=await query("select id,reviewer_name,rating,body,published,created_at from public.reviews order by published asc,created_at desc limit 200");
      return res.status(200).json({ok:true,reviews:result.rows.map(r=>({id:r.id,name:r.reviewer_name,rating:r.rating,text:r.body,published:r.published,createdAt:r.created_at}))});
    } catch(error) {
      console.error("Reviews admin list failed:",error);
      return res.status(500).json({ok:false,error:"Не удалось загрузить отзывы."});
    }
  }
  if(req.method==="GET"&&action==="projects") {
    if(!validSession(req))return res.status(401).json({ok:false,error:"Требуется вход."});
    try{return res.status(200).json({ok:true,projects:await getProjects()});}
    catch(error){console.error("Projects list failed:",error);return res.status(500).json({ok:false,error:"Не удалось загрузить объекты."});}
  }
  return res.status(405).json({ok:false,error:"Method not allowed"});
}
