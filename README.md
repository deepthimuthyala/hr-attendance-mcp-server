# HR & Attendance MCP Server

A Model Context Protocol (MCP) server that exposes an HR and attendance MySQL database (`hr_attendancemanagement`) as 20 tools. It runs over stdio, so there is no UI and no web server. Claude Desktop (or any MCP client) calls the tools directly.

## Features

- 20 tools covering departments, employees, leave requests and attendance
- Parameterized SQL queries (protection against SQL injection)
- Input validation with Zod (dates, emails, enums, limits)
- Soft delete for employees (`is_active = 0`), so history is kept
- Optional read-only mode (`READ_ONLY=true` removes every write tool)
- Dedicated MySQL user with limited privileges

## Tech Stack

- Node.js (ES modules)
- `@modelcontextprotocol/sdk`
- `zod` (v3)
- `mysql2`
- `dotenv`

## Project Structure

```
backend/
├── package.json
├── .env
├── .gitignore
└── src/
    ├── index.js            # starts the server (stdio transport)
    ├── config.js           # loads .env
    ├── db.js               # MySQL pool and helper checks
    ├── utils.js            # response helpers, validators
    └── tools/
        ├── department.js   # department tools
        ├── employee.js     # employee tools
        ├── leave.js        # leave tools
        └── attendance.js   # attendance tools
```

## Database

Schema: `hr_attendancemanagement`

| Table | Main columns |
|---|---|
| `department` | department_id, name, location, budget |
| `employee` | employee_id, first_name, last_name, email, phone, hire_date, department_id, salary, manager_id, designation, is_active |
| `leave_requests` | leave_id, employee_id, leave_type, start_date, end_date, status, reason, approver_email |
| `attendance` | attendance_id, employee_id, date, check_in_time, check_out_time, status |

## Setup

### 1. Install dependencies

```bash
cd backend
npm install
```

Make sure `package.json` contains:

```json
{
  "type": "module",
  "scripts": {
    "start": "node src/index.js",
    "inspect": "npx @modelcontextprotocol/inspector node src/index.js"
  }
}
```

### 2. Create a MySQL user

Run in MySQL Workbench as an admin:

```sql
CREATE USER 'hr_mcp'@'localhost' IDENTIFIED WITH mysql_native_password BY 'YourPassword';

GRANT SELECT ON hr_attendancemanagement.* TO 'hr_mcp'@'localhost';

-- Only if you want write tools to work:
GRANT INSERT, UPDATE ON hr_attendancemanagement.employee       TO 'hr_mcp'@'localhost';
GRANT INSERT, UPDATE ON hr_attendancemanagement.department     TO 'hr_mcp'@'localhost';
GRANT INSERT, UPDATE ON hr_attendancemanagement.leave_requests TO 'hr_mcp'@'localhost';
GRANT INSERT, UPDATE ON hr_attendancemanagement.attendance     TO 'hr_mcp'@'localhost';
FLUSH PRIVILEGES;
```

### 3. Configure environment

Create `backend/.env`:

```
DB_HOST=localhost
DB_PORT=3306
DB_USER=hr_mcp
DB_PASSWORD=YourPassword
DB_NAME=hr_attendancemanagement
READ_ONLY=false
```

### 4. Run the server

```bash
node src/index.js
```

Expected output:

```
HR MCP server running (database: hr_attendancemanagement, readOnly: false)
```

The process stays open, waiting for an MCP client. Stop it with `Ctrl + C`.

## Test with the MCP Inspector

```bash
npm run inspect
```

Open the printed URL, connect, then go to **Tools → List Tools**. You should see 20 tools.

## Connect to Claude Desktop

1. Open **Settings → Developer → Edit Config**.
2. Add this inside `mcpServers` (use your own path and password):

```json
{
  "mcpServers": {
    "hr-attendance": {
      "command": "C:/Program Files/nodejs/node.exe",
      "args": ["C:/path/to/hr-attendance-mcp-server/backend/src/index.js"],
      "env": {
        "DB_HOST": "localhost",
        "DB_PORT": "3306",
        "DB_USER": "hr_mcp",
        "DB_PASSWORD": "YourPassword",
        "DB_NAME": "hr_attendancemanagement",
        "READ_ONLY": "false"
      }
    }
  }
}
```

3. Save the file (it must be valid JSON).
4. Fully quit Claude Desktop from the system tray and reopen it.
5. In a new chat, check the tools icon for `hr-attendance`.

## Tools

| Tool | Type | Description |
|---|---|---|
| `list_departments` | read | All departments with budget and employee count |
| `get_department` | read | One department with its employee roster |
| `create_department` | write | Create a department |
| `department_budget_report` | read | Budget vs total salary |
| `list_employees` | read | Paginated, sortable, filterable employee list |
| `search_employees` | read | Keyword search across name, email, phone, designation, department |
| `get_employee` | read | Full profile with manager |
| `get_team` | read | Employees reporting to a manager |
| `top_paid_employees` | read | Highest-paid active employees |
| `add_employee` | write | Onboard a new employee |
| `update_employee` | write | Update phone, email, designation |
| `transfer_employee` | write | Move an employee to another department |
| `terminate_employee` | write | Soft delete an employee |
| `submit_leave_request` | write | Submit a leave request |
| `decide_leave_request` | write | Approve or reject a leave request |
| `get_employee_leave_history` | read | Leave history of one employee |
| `department_leave_report` | read | Leaves of a department overlapping a date range |
| `record_check_in` | write | Record check-in (one record per employee per day) |
| `record_check_out` | write | Record check-out |
| `get_attendance_log` | read | Attendance log with hours worked |

## Example Prompts

- "List all departments with their budgets."
- "Which department is closest to its budget limit?"
- "Show the top 3 highest-paid employees."
- "Find employees named Ravi and show his leave history."
- "Show attendance for Deepthi from 2026-11-01 to 2026-11-30."
- "Submit a sick leave for Neha from 2026-12-28 to 2026-12-30."

Claude asks for approval before each tool call. Review write actions before allowing them.

## Troubleshooting

| Problem | Fix |
|---|---|
| Server not listed in Claude Desktop | Check the JSON is valid, edit the file opened by Settings → Developer → Edit Config, and fully quit and reopen Claude |
| `spawn node ENOENT` | Use the full path to `node.exe` in `command` |
| `Access denied for user 'hr_mcp'` | Password in `.env` or the config does not match MySQL |
| RSA public key / `caching_sha2_password` error | Use `mysql_native_password` for the user, or set `allowPublicKeyRetrieval: true` in `db.js` (localhost only) |
| `Cannot find module` | A file is missing or misnamed under `src/` |
| Connection drops after a few calls | Something printed to stdout. Use `console.error`, never `console.log` |
| Inspector "Connection timed out" | Stop leftover processes (`taskkill /F /IM node.exe`) and start `npm run inspect` once |

## Security Notes

- Salary and personal data are sent to the model as part of the conversation. Use test data, or remove sensitive columns from the queries, for real HR data.
- Start with `READ_ONLY=true` and a SELECT-only MySQL user.
- Never commit `.env` or the Claude Desktop config with real passwords.
- The `hr_mcp` user has no DELETE permission by design.

## License

For learning and project use.