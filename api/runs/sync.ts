import type { VercelRequest, VercelResponse } from "@vercel/node";
import { db } from "../_db";
import { runs, insertRunSchema } from "../../shared/schema";
import { z } from "zod";

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== "POST") {
    return res.status(405).json({ message: "Method not allowed" });
  }

  if (!db) {
    return res.status(503).json({ message: "Database not configured" });
  }

  try {
    const input = z.array(insertRunSchema).parse(req.body);

    if (input.length === 0) {
      return res.status(200).json({ synced: 0 });
    }

    const result = await db.insert(runs).values(input).returning();
    return res.status(200).json({ synced: result.length });
  } catch (err) {
    if (err instanceof z.ZodError) {
      return res.status(400).json({
        message: err.errors[0].message,
        field: err.errors[0].path.join("."),
      });
    }
    console.error("Failed to sync runs:", err);
    return res.status(500).json({ message: "Internal server error" });
  }
}
