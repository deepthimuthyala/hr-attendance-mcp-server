import { z } from 'zod';
import crypto from 'node:crypto';
import { pool, employeeExists, departmentExists } from '../db.js';
import { ok, fail, readTool, writeTool, DATE } from '../utils.js';

const SORT_COLUMNS = ['first_name', 'last_name', 'hire_date', 'salary', 'email', 'designation'];

export function registerEmployeeTools(server) {

  readTool(server, 'list_employees', {
    description: 'Paginated list of active employees, optionally filtered by department or manager.',
    inputSchema: {
      page: z.number().int().min(1).default(1),
      limit: z.number().int().min(1).max(100).default(10),
      sort: z.enum(SORT_COLUMNS).default('first_name'),
      order: z.enum(['asc', 'desc']).default('asc'),
      department_id: z.string().optional(),
      manager_id: z.string().optional()
    }
  }, async ({ page = 1, limit = 10, sort = 'first_name', order = 'asc', department_id, manager_id }) => {
    const conditions = ['e.is_active = 1'];
    const params = [];
    if (department_id) { conditions.push('e.department_id = ?'); params.push(department_id); }
    if (manager_id)    { conditions.push('e.manager_id = ?');    params.push(manager_id); }
    const where = `WHERE ${conditions.join(' AND ')}`;
    const safeSort = SORT_COLUMNS.includes(sort) ? sort : 'first_name';
    const safeOrder = order === 'desc' ? 'DESC' : 'ASC';

    const [count] = await pool.query(`SELECT COUNT(*) AS total FROM employee e ${where}`, params);
    const [rows] = await pool.query(
      `SELECT e.employee_id, e.first_name, e.last_name, e.email, e.phone, e.hire_date,
              e.salary, e.designation, e.manager_id, e.department_id, d.name AS department_name
       FROM employee e
       LEFT JOIN department d ON d.department_id = e.department_id
       ${where}
       ORDER BY e.${safeSort} ${safeOrder}
       LIMIT ? OFFSET ?`,
      [...params, limit, (page - 1) * limit]);
    return ok({ page, limit, total: count[0].total,
                total_pages: Math.ceil(count[0].total / limit), data: rows });
  });

  readTool(server, 'search_employees', {
    description: 'Search active employees by keyword across name, email, phone, designation and department.',
    inputSchema: { keyword: z.string().min(1) }
  }, async ({ keyword }) => {
    const like = `%${keyword.trim()}%`;
    const [rows] = await pool.query(
      `SELECT e.employee_id, e.first_name, e.last_name, e.email, e.phone, e.hire_date,
              e.salary, e.designation, e.manager_id, e.department_id, d.name AS department_name
       FROM employee e
       LEFT JOIN department d ON d.department_id = e.department_id
       WHERE e.is_active = 1
         AND (e.first_name LIKE ? OR e.last_name LIKE ? OR e.email LIKE ?
              OR e.phone LIKE ? OR e.designation LIKE ? OR d.name LIKE ?)
       ORDER BY e.first_name, e.last_name`,
      [like, like, like, like, like, like]);
    return ok({ count: rows.length, data: rows });
  });

  readTool(server, 'get_employee', {
    description: 'Get a full employee profile including their manager.',
    inputSchema: { employee_id: z.string() }
  }, async ({ employee_id }) => {
    const [rows] = await pool.query(
      `SELECT e.employee_id, e.first_name, e.last_name, e.email, e.phone, e.hire_date,
              e.salary, e.designation, e.department_id, d.name AS department_name,
              m.employee_id AS m_id, m.first_name AS m_first, m.last_name AS m_last,
              m.email AS m_email, m.designation AS m_designation
       FROM employee e
       LEFT JOIN department d ON d.department_id = e.department_id
       LEFT JOIN employee m ON m.employee_id = e.manager_id
       WHERE e.employee_id = ? AND e.is_active = 1`, [employee_id]);
    if (!rows.length) return fail('Employee not found');
    const r = rows[0];
    return ok({
      employee_id: r.employee_id, first_name: r.first_name, last_name: r.last_name,
      email: r.email, phone: r.phone, hire_date: r.hire_date, salary: r.salary,
      designation: r.designation, department_id: r.department_id,
      department_name: r.department_name,
      manager: r.m_id ? {
        employee_id: r.m_id, first_name: r.m_first, last_name: r.m_last,
        email: r.m_email, designation: r.m_designation
      } : null
    });
  });

  readTool(server, 'get_team', {
    description: 'List the active employees who report to a given manager.',
    inputSchema: { manager_id: z.string() }
  }, async ({ manager_id }) => {
    if (!(await employeeExists(manager_id))) return fail('Manager not found');
    const [rows] = await pool.query(
      `SELECT e.employee_id, e.first_name, e.last_name, e.email, e.phone, e.hire_date,
              e.designation, e.department_id, d.name AS department_name
       FROM employee e
       LEFT JOIN department d ON d.department_id = e.department_id
       WHERE e.manager_id = ? AND e.is_active = 1
       ORDER BY e.first_name, e.last_name`, [manager_id]);
    return ok({ count: rows.length, data: rows });
  });

  readTool(server, 'top_paid_employees', {
    description: 'List the highest-paid active employees.',
    inputSchema: { limit: z.number().int().min(1).max(100).default(5) }
  }, async ({ limit = 5 }) => {
    const [rows] = await pool.query(
      `SELECT e.employee_id, e.first_name, e.last_name, e.email, e.designation,
              e.salary, e.department_id, d.name AS department_name
       FROM employee e
       LEFT JOIN department d ON d.department_id = e.department_id
       WHERE e.is_active = 1
       ORDER BY e.salary DESC
       LIMIT ?`, [limit]);
    return ok({ count: rows.length, data: rows });
  });

  writeTool(server, 'add_employee', {
    description: 'Onboard a new employee.',
    inputSchema: {
      first_name: z.string().min(1),
      last_name: z.string().min(1),
      email: z.string().email(),
      phone: z.string().optional(),
      hire_date: DATE,
      department_id: z.string(),
      salary: z.number().nonnegative(),
      designation: z.string().min(1),
      manager_id: z.string().optional()
    }
  }, async (a) => {
    if (!(await departmentExists(a.department_id))) return fail('Department does not exist');
    if (a.manager_id && !(await employeeExists(a.manager_id))) return fail('Manager does not exist');
    const email = a.email.trim().toLowerCase();
    const [dup] = await pool.query('SELECT 1 FROM employee WHERE email = ? LIMIT 1', [email]);
    if (dup.length) return fail('Email already exists');

    const id = crypto.randomUUID();
    await pool.query(
      `INSERT INTO employee
         (employee_id, first_name, last_name, email, phone, hire_date,
          department_id, salary, designation, manager_id, is_active)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`,
      [id, a.first_name.trim(), a.last_name.trim(), email, a.phone?.trim() || null,
       a.hire_date, a.department_id, a.salary, a.designation.trim(), a.manager_id || null]);
    return ok({ message: 'Employee onboarded', employee_id: id });
  });

  writeTool(server, 'update_employee', {
    description: 'Update an employee phone, email and/or designation.',
    inputSchema: {
      employee_id: z.string(),
      phone: z.string().optional(),
      email: z.string().email().optional(),
      designation: z.string().min(1).optional()
    }
  }, async ({ employee_id, phone, email, designation }) => {
    if (phone === undefined && email === undefined && designation === undefined)
      return fail('Provide at least one of: phone, email, designation');
    if (!(await employeeExists(employee_id))) return fail('Employee not found');

    const sets = [], params = [];
    if (phone !== undefined)       { sets.push('phone = ?');       params.push(phone.trim() || null); }
    if (designation !== undefined) { sets.push('designation = ?'); params.push(designation.trim()); }
    if (email !== undefined) {
      const clean = email.trim().toLowerCase();
      const [dup] = await pool.query(
        'SELECT 1 FROM employee WHERE email = ? AND employee_id <> ? LIMIT 1', [clean, employee_id]);
      if (dup.length) return fail('Email already exists');
      sets.push('email = ?'); params.push(clean);
    }
    await pool.query(
      `UPDATE employee SET ${sets.join(', ')} WHERE employee_id = ? AND is_active = 1`,
      [...params, employee_id]);
    return ok({ message: 'Employee updated', employee_id });
  });

  writeTool(server, 'transfer_employee', {
    description: 'Move an employee to a different department.',
    inputSchema: { employee_id: z.string(), new_department_id: z.string() }
  }, async ({ employee_id, new_department_id }) => {
    if (!(await employeeExists(employee_id))) return fail('Employee not found');
    if (!(await departmentExists(new_department_id))) return fail('Department does not exist');
    await pool.query(
      'UPDATE employee SET department_id = ? WHERE employee_id = ? AND is_active = 1',
      [new_department_id, employee_id]);
    return ok({ message: 'Employee transferred', employee_id, new_department_id });
  });

  writeTool(server, 'terminate_employee', {
    description: 'Soft-delete an employee (sets is_active = 0). History is kept.',
    inputSchema: { employee_id: z.string() }
  }, async ({ employee_id }) => {
    if (!(await employeeExists(employee_id))) return fail('Employee not found');
    await pool.query('UPDATE employee SET is_active = 0 WHERE employee_id = ?', [employee_id]);
    return ok({ message: 'Employee terminated', employee_id });
  });
}