import { config } from "dotenv"
import { defineConfig } from "drizzle-kit"

config({ path: ".env.local" })

const url = process.env.DATABASE_URL
if (!url) throw new Error("Set DATABASE_URL in .env.local")

export default defineConfig({
  schema: "./db/schema.ts",
  out: "./db/migrations",
  dialect: "mysql",
  dbCredentials: { url },
})
