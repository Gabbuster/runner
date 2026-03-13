import type { VercelRequest, VercelResponse } from "@vercel/node";
import { db } from "../_db";
import { badges } from "../../shared/schema";

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== "GET") {
    return res.status(405).json({ message: "Method not allowed" });
  }

  if (!db) {
    return res.status(503).json({ message: "Database not configured" });
  }

  try {
    const allBadges = await db.select().from(badges);
    return res.status(200).json(allBadges);
  } catch (err) {
    console.error("Failed to fetch badges:", err);
    return res.status(500).json({ message: "Internal server error" });
  }
}
