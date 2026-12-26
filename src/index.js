import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { config } from './config.js';
import { pool } from './db.js';
import { registerDepartmentTools } from './tools/department.js';
import { registerEmployeeTools } from './tools/employee.js';
import { registerLeaveTools } from './tools/leave.js';
import { registerAttendanceTools } from './tools/attendance.js';

// IMPORTANT: never use console.log in this project. stdout carries the MCP
// protocol, so any stray output breaks the connection. Use console.error.

try {
  await pool.query('SELECT 1');
} catch (err) {
  console.error('Cannot connect to MySQL:', err.message);
  process.exit(1);
}

const server = new McpServer({ name: 'hr-attendance', version: '1.0.0' });

registerDepartmentTools(server);
registerEmployeeTools(server);
registerLeaveTools(server);
registerAttendanceTools(server);

await server.connect(new StdioServerTransport());
console.error(`HR MCP server running (database: ${config.db.database}, readOnly: ${config.readOnly})`);