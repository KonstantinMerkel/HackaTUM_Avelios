import { sql } from "drizzle-orm";
import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

export const patients = sqliteTable("patients", {
  id: text("id").primaryKey(),
  personalityTraits: text("personality_traits", { mode: "json" }).$type<string[]>().notNull(),
  preExistingConditions: text("pre_existing_conditions", { mode: "json" }).$type<string[]>().notNull(),
  sex: text("sex", { enum: ["male", "female", "diverse"] }).notNull(),
  medication: text("medication", { mode: "json" }).$type<string[]>().notNull(),
  problem: text("problem").notNull(),
  createdAt: integer("created_at", { mode: "timestamp" }).notNull().default(sql`(unixepoch())`),
});
