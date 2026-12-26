import mysql from 'mysql2/promise';
import { config } from './config.js';

export const pool = mysql.createPool({
  ...config.db,
  waitForConnections: true,
  connectionLimit: 5,
  dateStrings: true  , // dates come back as plain "2026-11-23", not UTC timestamps
  allowPublicKeyRetrieval: true 
});

export async function employeeExists(id) {
  const [rows] = await pool.query(
    'SELECT 1 FROM employee WHERE employee_id = ? AND is_active = 1 LIMIT 1', [id]);
  return rows.length > 0;
}

export async function departmentExists(id) {
  const [rows] = await pool.query(
    'SELECT 1 FROM department WHERE department_id = ? LIMIT 1', [id]);
  return rows.length > 0;
}