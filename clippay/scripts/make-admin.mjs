import { DatabaseSync } from "node:sqlite";
import { resolve, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const dbPath = resolve(process.env.CLIPPAY_DB_PATH || join(root, "data", "clippay.sqlite"));
const email = process.argv[2]?.trim().toLowerCase();

if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
  console.error("Usage: npm run make-admin -- user@example.com");
  process.exit(2);
}

const db = new DatabaseSync(dbPath);
try {
  const result = db.prepare("UPDATE users SET role = 'admin' WHERE email = ?").run(email);
  if (Number(result.changes) !== 1) {
    console.error("No matching account found. Have the user create an account first.");
    process.exitCode = 1;
  } else {
    console.log(`Administrator role granted to ${email}.`);
  }
} finally {
  db.close();
}
