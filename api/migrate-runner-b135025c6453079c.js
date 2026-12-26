import migrate from "./migrate.js";

export default async function handler(req, res) {
  req.query = { ...(req.query || {}), key: process.env.BSS_MIGRATION_KEY };
  return migrate(req, res);
}
