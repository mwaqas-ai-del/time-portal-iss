import { createClient } from '@supabase/supabase-js';
import 'dotenv/config';
import {
  DEFAULT_CSV_PATH,
  DEFAULT_SQLITE_PATH,
  canonicalDepartment,
  normalizeLegacyRows,
  readCsvPunches,
  readLegacySqliteRows,
  rollupCsvPunches,
  slugify,
  toIso
} from './shared-data.mjs';

const supabaseUrl = process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL;
const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY && !process.env.SUPABASE_SERVICE_ROLE_KEY.startsWith('PASTE_')
  ? process.env.SUPABASE_SERVICE_ROLE_KEY
  : process.env.VITE_SUPABASE_ANON_KEY;
const sqlitePath = process.env.SQLITE_DB_PATH || DEFAULT_SQLITE_PATH;
const csvPath = process.env.DUMMY_CSV_PATH || DEFAULT_CSV_PATH;
const legacyAgentName = process.env.LEGACY_AGENT_NAME || 'Legacy Attendance User';

if (!supabaseUrl || !supabaseKey) {
  throw new Error('Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY, or SUPABASE_SERVICE_ROLE_KEY for migration.');
}

const supabase = createClient(supabaseUrl, supabaseKey);

const legacyRows = readLegacySqliteRows(sqlitePath);

const csvPunches = readCsvPunches(csvPath);
const dailyRecords = [
  ...normalizeLegacyRows(legacyRows, legacyAgentName),
  ...rollupCsvPunches(csvPunches)
];

const departmentMap = new Map();
const agentMap = new Map();

async function upsertDepartment(name) {
  const departmentName = canonicalDepartment(name);
  const slug = slugify(departmentName);
  const { data, error } = await supabase
    .from('departments')
    .upsert({ name: departmentName, slug }, { onConflict: 'slug' })
    .select()
    .single();
  if (error) throw error;
  departmentMap.set(slug, data);
  return data;
}

async function upsertAgent(agentName, department) {
  const key = `${agentName}::${department.slug}`;
  const { data, error } = await supabase
    .from('agents')
    .upsert({
      full_name: agentName,
      department_id: department.id,
      is_active: true
    }, { onConflict: 'full_name,department_id' })
    .select()
    .single();
  if (error) throw error;
  agentMap.set(key, data);
  return data;
}

for (const record of dailyRecords) {
  const department = departmentMap.get(record.department_slug) || await upsertDepartment(record.department_name);
  const agentKey = `${record.agent_name}::${department.slug}`;
  const agent = agentMap.get(agentKey) || await upsertAgent(record.agent_name, department);

  const { error } = await supabase.from('attendance_records').upsert({
    agent_id: agent.id,
    department_id: department.id,
    work_date: record.work_date,
    check_in: record.check_in,
    check_out: record.check_out,
    total_minutes: record.total_minutes,
    overtime_minutes: record.overtime_minutes,
    adjustment_minutes: record.adjustment_minutes,
    day_type: record.day_type,
    status: record.status,
    source: record.source,
    notes: record.notes,
    is_edited: record.is_edited,
    edited_by: record.edited_by
  }, { onConflict: 'agent_id,work_date' });
  if (error) throw error;
}

for (const punch of csvPunches) {
  const departmentSlug = slugify(punch.departmentName);
  const department = departmentMap.get(departmentSlug) || await upsertDepartment(punch.departmentName);
  const agentKey = `${punch.agentName}::${department.slug}`;
  const agent = agentMap.get(agentKey) || await upsertAgent(punch.agentName, department);

  const { error } = await supabase.from('punch_events').insert({
    agent_id: agent.id,
    department_id: department.id,
    occurred_at: toIso(punch.workDate, punch.time),
    punch_state: punch.punchState,
    source: punch.source,
    raw_payload: punch.raw
  });
  if (error) throw error;
}

console.log(`Migrated ${dailyRecords.length} daily records and ${csvPunches.length} punch events.`);
