import dotenv from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const dir = path.dirname(fileURLToPath(import.meta.url));

// quiet: true is required. Newer dotenv prints a log line to stdout,
// and that would corrupt the MCP protocol (stdout is reserved for it).
dotenv.config({ path: path.join(dir, '..', '.env'), quiet: true });

export const config = {
  db: {
    host: process.env.DB_HOST || 'localhost',
    port: Number(process.env.DB_PORT) || 3306,
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    database: process.env.DB_NAME || 'hr_attendancemanagement'
  },
  readOnly: process.env.READ_ONLY === 'true'
};