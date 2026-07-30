import fs from 'node:fs';
import { randomUUID } from 'node:crypto';
import 'dotenv/config';
import {
  DEFAULT_CSV_PATH,
  DEFAULT_SQLITE_PATH,
  normalizeLegacyRows,
  readCsvPunches,
  readLegacySqliteRows,
  rollupCsvPunches
} from './shared-data.mjs';

const sqlitePath = process.env.SQLITE_DB_PATH || DEFAULT_SQLITE_PATH;
const csvPath = process.env.DUMMY_CSV_PATH || DEFAULT_CSV_PATH;
const legacyAgentName = process.env.LEGACY_AGENT_NAME || 'Legacy Attendance User';

const legacyRows = readLegacySqliteRows(sqlitePath);

const records = [
  ...normalizeLegacyRows(legacyRows, legacyAgentName),
  ...rollupCsvPunches(readCsvPunches(csvPath))
].sort((a, b) => b.work_date.localeCompare(a.work_date) || a.agent_name.localeCompare(b.agent_name));

const departmentIds = new Map();
const agentIds = new Map();
for (const record of records) {
  if (!departmentIds.has(record.department_slug)) departmentIds.set(record.department_slug, randomUUID());
  const agentKey = `${record.agent_name}::${record.department_slug}`;
  if (!agentIds.has(agentKey)) agentIds.set(agentKey, randomUUID());
  record.department_id = departmentIds.get(record.department_slug);
  record.agent_id = agentIds.get(agentKey);
}

fs.writeFileSync('public/sample-attendance.json', `${JSON.stringify(records, null, 2)}\n`);
console.log(`Generated public/sample-attendance.json with ${records.length} records.`);
