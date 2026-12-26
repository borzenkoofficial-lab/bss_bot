import { query } from "./_db.js";
export default async function handler(req,res) {
  res.setHeader("Cache-Control","public, s-maxage=60, stale-while-revalidate=300");
  if(req.method!=="GET")return res.status(405).json({ok:false,error:"Method not allowed"});
  try {
    await query(`create table if not exists public.projects (
      id uuid primary key default gen_random_uuid(), title text not null, summary text not null default '',
      category text not null default '', area text not null default '', location text not null default '',
      description text not null default '', facts jsonb not null default '[]'::jsonb, media jsonb not null default '[]'::jsonb,
      published boolean not null default true, sort_order integer not null default 0,
      created_at timestamptz not null default now(), updated_at timestamptz not null default now()
    )`);
    const result=await query("select id,title,summary,category,area,location,description,facts,media,sort_order,updated_at from public.projects where published=true order by sort_order asc,updated_at desc");
    return res.status(200).json({ok:true,projects:result.rows});
  } catch(error) {
    console.error("Public projects failed:",error);
    return res.status(200).json({ok:true,projects:[]});
  }
}
