import { z } from 'zod';
import { config } from './config.js';

export const ok = (data) => ({
  content: [{ type: 'text', text: JSON.stringify(data, null, 2) }]
});

export const fail = (message) => ({
  isError: true,
  content: [{ type: 'text', text: message }]
});

// Wraps a handler so a database error becomes a clean tool error
const safe = (handler) => async (args) => {
  try {
    return await handler(args ?? {});
  } catch (err) {
    console.error('Tool error:', err.message);   // stderr only, never stdout
    return fail(`Error: ${err.message}`);
  }
};

export const readTool = (server, name, cfg, handler) =>
  server.registerTool(name, cfg, safe(handler));

// Write tools are skipped entirely when READ_ONLY=true
export const writeTool = (server, name, cfg, handler) => {
  if (config.readOnly) return;
  server.registerTool(name, cfg, safe(handler));
};

export const DATE = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD');
export const DATETIME = z.string().regex(
  /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(:\d{2})?$/, 'Use YYYY-MM-DD HH:mm:ss');

export const normDateTime = (s) => {
  let v = s.replace('T', ' ');
  if (v.length === 16) v += ':00';
  return v;
};