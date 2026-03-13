import type { VercelRequest, VercelResponse } from "@vercel/node";
import { db } from "../_db";
import { runs } from "../../shared/schema";

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== "GET") {
    return res.status(405).json({ message: "Method not allowed" });
  }

  if (!db) {
    return res.status(503).json({ message: "Database not configured" });
  }

  try {
    const allRuns = await db.select().from(runs).orderBy(runs.startTime);
    return res.status(200).json(allRuns);
  } catch (err) {
    console.error("Failed to fetch runs:", err);
    return res.status(500).json({ message: "Internal server error" });
  }
}
