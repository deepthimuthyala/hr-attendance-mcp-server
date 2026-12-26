import { z } from 'zod';
import crypto from 'node:crypto';
import { pool } from '../db.js';
import { ok, fail, readTool, writeTool } from '../utils.js';

export function registerDepartmentTools(server) {

  readTool(server, 'list_departments', {
    description: 'List all departments with location, budget and active employee count.'
  }, async () => {
    const [rows] = await pool.query(
      `SELECT d.department_id, d.name, d.location, d.budget,
              COUNT(e.employee_id) AS employee_count
       FROM department d
       LEFT JOIN employee e ON e.department_id = d.department_id AND e.is_active = 1
       GROUP BY d.department_id, d.name, d.location, d.budget
       ORDER BY d.name`);
    return ok(rows);
  });

  readTool(server, 'get_department', {
    description: 'Get one department with its roster of active employees.',
    inputSchema: { department_id: z.string().describe('Department UUID') }
  }, async ({ department_id }) => {
    const [dept] = await pool.query(
      'SELECT department_id, name, location, budget FROM department WHERE department_id = ?',
      [department_id]);
    if (!dept.length) return fail('Department not found');
    const [employees] = await pool.query(
      `SELECT employee_id, first_name, last_name, email, phone, designation, hire_date, salary
       FROM employee WHERE department_id = ? AND is_active = 1
       ORDER BY first_name, last_name`, [department_id]);
    return ok({ ...dept[0], employee_count: employees.length, employees });
  });

  writeTool(server, 'create_department', {
    description: 'Create a new department.',
    inputSchema: {
      name: z.string().min(1),
      location: z.string().min(1),
      budget: z.number().nonnegative()
    }
  }, async ({ name, location, budget }) => {
    const id = crypto.randomUUID();
    await pool.query(
      'INSERT INTO department (department_id, name, location, budget) VALUES (?, ?, ?, ?)',
      [id, name.trim(), location.trim(), budget]);
    const [rows] = await pool.query('SELECT * FROM department WHERE department_id = ?', [id]);
    return ok(rows[0]);
  });

  readTool(server, 'department_budget_report', {
    description: 'Compare a department budget with the total salary of its active employees.',
    inputSchema: { department_id: z.string() }
  }, async ({ department_id }) => {
    const [rows] = await pool.query(
      `SELECT d.department_id, d.name, d.budget,
              COUNT(e.employee_id) AS employee_count,
              COALESCE(SUM(e.salary), 0) AS total_salary
       FROM department d
       LEFT JOIN employee e ON e.department_id = d.department_id AND e.is_active = 1
       WHERE d.department_id = ?
       GROUP BY d.department_id, d.name, d.budget`, [department_id]);
    if (!rows.length) return fail('Department not found');
    const r = rows[0];
    const budget = Number(r.budget);
    const total = Number(r.total_salary);
    return ok({
      department_id: r.department_id,
      name: r.name,
      budget,
      employee_count: r.employee_count,
      total_salary: total,
      remaining_budget: budget - total,
      utilization_percent: budget > 0 ? Math.round((total / budget) * 10000) / 100 : null,
      over_budget: total > budget
    });
  });
}