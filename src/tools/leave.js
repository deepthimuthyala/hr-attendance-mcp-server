import { z } from 'zod';
import crypto from 'node:crypto';
import { pool, employeeExists, departmentExists } from '../db.js';
import { ok, fail, readTool, writeTool, DATE } from '../utils.js';

// Your database uses 'Inprogress' as the starting status. Change here if needed.
const PENDING_STATUS = 'Inprogress';

export function registerLeaveTools(server) {

  writeTool(server, 'submit_leave_request', {
    description: 'Submit a leave request for an employee.',
    inputSchema: {
      employee_id: z.string(),
      leave_type: z.string().min(1).describe('e.g. Sick, Casual, Annual'),
      start_date: DATE,
      end_date: DATE,
      reason: z.string().optional()
    }
  }, async ({ employee_id, leave_type, start_date, end_date, reason }) => {
    if (end_date < start_date) return fail('end_date cannot be before start_date');
    if (!(await employeeExists(employee_id))) return fail('Employee does not exist');
    const id = crypto.randomUUID();
    await pool.query(
      `INSERT INTO leave_requests
         (leave_id, employee_id, leave_type, start_date, end_date, status, reason)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [id, employee_id, leave_type.trim(), start_date, end_date, PENDING_STATUS,
       reason?.trim() || null]);
    return ok({ message: 'Leave request submitted', leave_id: id, status: PENDING_STATUS });
  });

  writeTool(server, 'decide_leave_request', {
    description: 'Approve or reject a leave request that has not been decided yet.',
    inputSchema: {
      leave_id: z.string(),
      decision: z.enum(['Approved', 'Rejected']),
      approver_email: z.string().email().optional()
    }
  }, async ({ leave_id, decision, approver_email }) => {
    const [rows] = await pool.query(
      'SELECT status FROM leave_requests WHERE leave_id = ?', [leave_id]);
    if (!rows.length) return fail('Leave request not found');
    if (['Approved', 'Rejected'].includes(rows[0].status))
      return fail(`Leave request is already ${rows[0].status}`);

    if (approver_email) {
      await pool.query(
        'UPDATE leave_requests SET status = ?, approver_email = ? WHERE leave_id = ?',
        [decision, approver_email.trim().toLowerCase(), leave_id]);
    } else {
      await pool.query('UPDATE leave_requests SET status = ? WHERE leave_id = ?',
        [decision, leave_id]);
    }
    return ok({ message: `Leave request ${decision.toLowerCase()}`, leave_id });
  });

  readTool(server, 'get_employee_leave_history', {
    description: 'List all leave requests of one employee, newest first.',
    inputSchema: { employee_id: z.string() }
  }, async ({ employee_id }) => {
    if (!(await employeeExists(employee_id))) return fail('Employee not found');
    const [rows] = await pool.query(
      `SELECT leave_id, leave_type, start_date, end_date, status, reason, approver_email
       FROM leave_requests WHERE employee_id = ? ORDER BY start_date DESC`, [employee_id]);
    return ok({ count: rows.length, data: rows });
  });

  readTool(server, 'department_leave_report', {
    description: 'List leave requests of a department that overlap a date range.',
    inputSchema: { department_id: z.string(), start_date: DATE, end_date: DATE }
  }, async ({ department_id, start_date, end_date }) => {
    if (end_date < start_date) return fail('end_date cannot be before start_date');
    if (!(await departmentExists(department_id))) return fail('Department not found');
    const [rows] = await pool.query(
      `SELECT l.leave_id, l.employee_id, e.first_name, e.last_name, l.leave_type,
              l.start_date, l.end_date, l.status, l.reason, l.approver_email
       FROM leave_requests l
       JOIN employee e ON e.employee_id = l.employee_id
       WHERE e.department_id = ? AND l.start_date <= ? AND l.end_date >= ?
       ORDER BY l.start_date`, [department_id, end_date, start_date]);
    return ok({ count: rows.length, data: rows });
  });
}