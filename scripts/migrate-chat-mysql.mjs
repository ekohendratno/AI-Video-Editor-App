import { readFile } from "node:fs/promises"

import { config } from "dotenv"
import mysql from "mysql2/promise"

config({ path: ".env.local" })

const url = process.env.DATABASE_URL
if (!url) throw new Error("Set DATABASE_URL in .env.local before migrating chat tables.")

const sql = await readFile(new URL("../db/mysql-migrations/0001_editor_chat.sql", import.meta.url), "utf8")
const connection = await mysql.createConnection(url)

try {
  for (const statement of sql.split(";").map((part) => part.trim()).filter(Boolean)) {
    await connection.query(statement)
  }
  console.info("MySQL editor chat tables are ready.")
} finally {
  await connection.end()
}
