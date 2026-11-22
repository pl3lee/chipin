import "dotenv/config";
import { createDb, migrateDatabase } from "../src/index";

const url = process.env.DATABASE_URL;
if (!url) {
  console.error("DATABASE_URL is required");
  process.exit(1);
}
const db = createDb(url, { max: 2 });
try {
  await migrateDatabase(db);
  console.log("migrations applied");
} finally {
  await db.$client.end();
}
