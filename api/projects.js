import { query } from "./_db.js";
import { ensureLegacyProjects } from "./_legacy-projects.js";
export default async function handler(req,res) {
  res.setHeader("Cache-Control","public, s-maxage=60, stale-while-revalidate=300");
  if(req.method!=="GET")return res.status(405).json({ok:false,error:"Method not allowed"});
  try {
    await ensureLegacyProjects();
    const result=await query("select id,title,summary,category,area,location,description,facts,media,sort_order,updated_at from public.projects where published=true order by sort_order asc,updated_at desc");
    return res.status(200).json({ok:true,projects:result.rows});
  } catch(error) {
    console.error("Public projects failed:",error);
    res.setHeader("Cache-Control","no-store, private");
    return res.status(503).json({ok:false,error:"Портфолио временно недоступно."});
  }
}
