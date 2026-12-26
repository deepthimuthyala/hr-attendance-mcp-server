import { z } from 'zod';
import crypto from 'node:crypto';
import { pool, employeeExists } from '../db.js';
import { ok, fail, readTool, writeTool, DATE, DATETIME, normDateTime } from '../utils.js';

export function registerAttendanceTools(server) {

  writeTool(server, 'record_check_in', {
    description: 'Record an employee check-in. One record per employee per day.',
    inputSchema: {
      employee_id: z.string(),
      check_in_time: DATETIME.describe('YYYY-MM-DD HH:mm:ss')
    }
  }, async ({ employee_id, check_in_time }) => {
    if (!(await employeeExists(employee_id))) return fail('Employee does not exist');
    const time = normDateTime(check_in_time);
    const date = time.slice(0, 10);
    const [dup] = await pool.query(
      'SELECT 1 FROM attendance WHERE employee_id = ? AND `date` = ? LIMIT 1', [employee_id, date]);
    if (dup.length) return fail('Attendance already recorded for this date');

    const id = crypto.randomUUID();
    await pool.query(
      `INSERT INTO attendance (attendance_id, employee_id, \`date\`, check_in_time, status)
       VALUES (?, ?, ?, ?, 'Present')`, [id, employee_id, date, time]);
    return ok({ message: 'Check-in recorded', attendance_id: id, date, check_in_time: time });
  });

  writeTool(server, 'record_check_out', {
    description: 'Record check-out for the open attendance record of that employee on the date of check_out_time.',
    inputSchema: {
      employee_id: z.string(),
      check_out_time: DATETIME.describe('YYYY-MM-DD HH:mm:ss')
    }
  }, async ({ employee_id, check_out_time }) => {
    const time = normDateTime(check_out_time);
    const date = time.slice(0, 10);
    const [rows] = await pool.query(
      `SELECT attendance_id, check_in_time, check_out_time FROM attendance
       WHERE employee_id = ? AND \`date\` = ?`, [employee_id, date]);
    if (!rows.length) return fail('No check-in found for this employee on that date');
    if (rows[0].check_out_time) return fail('Check-out already recorded');
    if (rows[0].check_in_time >= time) return fail('check_out_time must be after check-in time');

    await pool.query('UPDATE attendance SET check_out_time = ? WHERE attendance_id = ?',
      [time, rows[0].attendance_id]);
    return ok({ message: 'Check-out recorded', attendance_id: rows[0].attendance_id,
                check_out_time: time });
  });

  readTool(server, 'get_attendance_log', {
    description: 'Attendance log of one employee for a date range, with hours worked.',
    inputSchema: { employee_id: z.string(), start_date: DATE, end_date: DATE }
  }, async ({ employee_id, start_date, end_date }) => {
    if (end_date < start_date) return fail('end_date cannot be before start_date');
    if (!(await employeeExists(employee_id))) return fail('Employee not found');
    const [rows] = await pool.query(
      `SELECT attendance_id, \`date\`, check_in_time, check_out_time, status,
              ROUND(TIMESTAMPDIFF(MINUTE, check_in_time, check_out_time) / 60, 2) AS hours_worked
       FROM attendance
       WHERE employee_id = ? AND \`date\` BETWEEN ? AND ?
       ORDER BY \`date\``, [employee_id, start_date, end_date]);
    return ok({ count: rows.length, data: rows });
  });
}