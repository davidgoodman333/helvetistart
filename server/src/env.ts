import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

// Settings from server/.env (git-ignored; .env.example lists them). Imported
// first, before any module reads process.env. A variable already set in the
// shell wins over the file.
const file = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", ".env");
if (fs.existsSync(file)) process.loadEnvFile(file);
