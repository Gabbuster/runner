import { db } from "./db";
import {
  runs,
  badges,
  type InsertRun,
  type Run,
  type Badge,
  type InsertBadge
} from "@shared/schema";
import { eq } from "drizzle-orm";

export interface IStorage {
  // Runs
  createRun(run: InsertRun): Promise<Run>;
  getRuns(): Promise<Run[]>;
  getRun(id: number): Promise<Run | undefined>;

  // Badges
  createBadge(badge: InsertBadge): Promise<Badge>;
  getBadges(): Promise<Badge[]>;

  // Sync
  syncRuns(runs: InsertRun[]): Promise<number>;
}

function requireDb() {
  if (!db) {
    throw new Error("Database not configured. Set DATABASE_URL to enable server-side storage.");
  }
  return db;
}

export class DatabaseStorage implements IStorage {
  async createRun(run: InsertRun): Promise<Run> {
    const [newRun] = await requireDb().insert(runs).values(run).returning();
    return newRun;
  }

  async getRuns(): Promise<Run[]> {
    return await requireDb().select().from(runs).orderBy(runs.startTime);
  }

  async getRun(id: number): Promise<Run | undefined> {
    const [run] = await requireDb().select().from(runs).where(eq(runs.id, id));
    return run;
  }

  async createBadge(badge: InsertBadge): Promise<Badge> {
    const [newBadge] = await requireDb().insert(badges).values(badge).returning();
    return newBadge;
  }

  async getBadges(): Promise<Badge[]> {
    return await requireDb().select().from(badges);
  }

  async syncRuns(newRuns: InsertRun[]): Promise<number> {
    if (newRuns.length === 0) return 0;
    const result = await requireDb().insert(runs).values(newRuns).returning();
    return result.length;
  }
}

export const storage = new DatabaseStorage();
