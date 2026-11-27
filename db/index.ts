import { drizzle } from "drizzle-orm/mysql2"
import mysql from "mysql2/promise"

import * as schema from "./schema"

const url = process.env.DATABASE_URL
if (!url) {
  throw new Error("DATABASE_URL is not set. Add your MySQL connection string to .env.local.")
}

const globalForDb = globalThis as unknown as {
  pool: mysql.Pool | undefined
}

const pool =
  globalForDb.pool ??
  mysql.createPool(url)

if (process.env.NODE_ENV !== "production") {
  globalForDb.pool = pool
}

export const db = drizzle(pool, { schema, mode: "default" })
