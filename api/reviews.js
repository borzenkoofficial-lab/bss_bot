import { createHash } from "node:crypto";
import { query } from "./_db.js";

let readyPromise;
function ensureReviews(){
 if(!readyPromise){
  readyPromise=(async()=>{
   try {
    await query(`create table if not exists public.reviews (
     id uuid primary key default gen_random_uuid(),
     reviewer_name varchar(60) not null,
     rating smallint not null check (rating between 1 and 5),
     body varchar(1200) not null,
     published boolean not null default false,
     fingerprint char(64),
     created_at timestamptz not null default now()
    )`);
   } catch(error) {
    if(!["23505","42P07","42710"].includes(error.code))throw error;
   }
   for(const statement of [
    "create index if not exists reviews_public_created_idx on public.reviews(published,created_at desc)",
    "create index if not exists reviews_fingerprint_created_idx on public.reviews(fingerprint,created_at desc)"
   ]) {
    try { await query(statement); }
    catch(error) { if(!["42P07","42710"].includes(error.code))throw error; }
   }
  })().catch(error=>{readyPromise=null;throw error;});
 }
 return readyPromise;
}

function clean(value,max){return String(value??"").split("").filter(ch=>ch.charCodeAt(0)>=32&&ch.charCodeAt(0)!==127).join("").trim().replaceAll("  "," ").slice(0,max);}
function shape(row){return {id:row.id,name:row.reviewer_name,rating:row.rating,text:row.body,createdAt:row.created_at};}
export default async function handler(req,res){
 res.setHeader("Cache-Control",req.method==="GET"?"public, s-maxage=60, stale-while-revalidate=180":"no-store");
 try{
  await ensureReviews();
  if(req.method==="GET"){
   const result=await query("select id,reviewer_name,rating,body,created_at from public.reviews where published=true order by created_at desc limit 60");
   return res.status(200).json({ok:true,reviews:result.rows.map(shape)});
  }
  if(req.method!=="POST")return res.status(405).json({ok:false,error:"Method not allowed"});
  const body=typeof req.body==="string"?JSON.parse(req.body||"{}"):req.body||{};
  if(body.website)return res.status(200).json({ok:true});
  const name=clean(body.name,60),text=clean(body.text,1200),rating=Number(body.rating);
  if(name.length<2)return res.status(400).json({ok:false,error:"Укажите имя (не менее 2 символов)."});
  if(!Number.isInteger(rating)||rating<1||rating>5)return res.status(400).json({ok:false,error:"Выберите оценку от 1 до 5."});
  if(text.length<12)return res.status(400).json({ok:false,error:"Добавьте немного больше деталей (от 12 символов)."});
  const ip=String(req.headers["x-forwarded-for"]||"").split(",")[0].trim();
  const fingerprint=createHash("sha256").update(ip+"|"+(process.env.BSS_REVIEW_RATE_SECRET||"bss-review-rate-v1")).digest("hex");
  const recent=await query("select count(*)::int as count from public.reviews where fingerprint=$1 and created_at>now()-interval '1 hour'",[fingerprint]);
  if(Number(recent.rows[0]?.count||0)>=3)return res.status(429).json({ok:false,error:"С этого устройства уже отправлено несколько отзывов. Попробуйте позже."});
  await query("insert into public.reviews(reviewer_name,rating,body,published,fingerprint) values($1,$2,$3,false,$4)",[name,rating,text,fingerprint]);
  return res.status(201).json({ok:true});
 }catch(error){console.error("Reviews API failed:",error);return res.status(500).json({ok:false,error:"Не удалось обработать отзыв. Попробуйте позже."});}
}
