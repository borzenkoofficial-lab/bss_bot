import { query } from "./_db.js";

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "GET") return res.status(405).json({ ok: false });
  try {
    const result = await query(
      "select version from public.schema_migrations order by applied_at desc limit 1"
    );
    const bucket = await query("select id from storage.buckets where id='request-photos' and public=false");
    return res.status(200).json({
      ok: true,
      database: "connected",
      schema: result.rows[0]?.version || null,
      privatePhotoStorage: bucket.rowCount === 1,
    });
  } catch (error) {
    console.error("Health check failed:", error.message);
    return res.status(503).json({ ok: false, database: "unavailable" });
  }
}
