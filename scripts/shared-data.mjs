import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
import Papa from 'papaparse';

export const DEFAULT_SQLITE_PATH = 'C:/Users/Ai User/Downloads/logger-project/attendance_records.db';
export const DEFAULT_CSV_PATH = 'C:/Users/Ai User/Downloads/Dummy Data - Sheet1.csv';

export function slugify(value) {
  return String(value || 'general')
    .trim()
    .toLowerCase()
    .replace(/department$/, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '') || 'general';
}

export function canonicalDepartment(value) {
  const text = String(value || 'General').trim();
  return text.toLowerCase() === 'ai' ? 'AI Department' : text;
}

export function parseDmy(dateValue) {
  const [day, month, year] = String(dateValue).trim().split('-');
  if (!day || !month || !year) throw new Error(`Invalid date: ${dateValue}`);
  return `${year.padStart(4, '0')}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`;
}

export function toIso(dateValue, timeValue) {
  if (!dateValue || !timeValue || ['Missing', 'Off-Day', 'Active'].includes(timeValue)) return null;
  const date = dateValue.includes('-') && dateValue.slice(0, 4).length === 4 ? dateValue : parseDmy(dateValue);
  const [hours, minutes] = String(timeValue).trim().split(':');
  if (!hours || !minutes) return null;
  return new Date(`${date}T${hours.padStart(2, '0')}:${minutes.padStart(2, '0')}:00`).toISOString();
}

export function minutesBetween(checkIn, checkOut, adjustmentMinutes = 0) {
  if (!checkIn || !checkOut) return 0;
  const start = new Date(checkIn);
  let end = new Date(checkOut);
  if (end < start) end = new Date(end.getTime() + 24 * 60 * 60000);
  const gross = Math.max(0, Math.round((end - start) / 60000));
  const breakDeducted = gross > 60 ? gross - 60 : gross;
  return Math.max(0, breakDeducted + Number(adjustmentMinutes || 0));
}

export function overtimeMinutes(checkOut) {
  if (!checkOut) return 0;
  const out = new Date(checkOut);
  const threshold = new Date(out);
  threshold.setHours(21, 0, 0, 0);
  const minutes = Math.max(0, Math.round((out - threshold) / 60000));
  return minutes <= 15 ? 0 : minutes;
}

export function dayType(isoDate) {
  const day = new Date(`${isoDate}T12:00:00`).getDay();
  return day === 0 || day === 6 ? 'weekend' : 'weekday';
}

export function parseHourLabel(value) {
  if (!value || !String(value).includes('h')) return 0;
  const match = String(value).match(/(-?\d+)h\s+(\d+)m/);
  return match ? Number(match[1]) * 60 + Number(match[2]) : 0;
}

export function parseAdjustment(value) {
  if (!value || !String(value).includes(':')) return 0;
  const [hours, minutes] = String(value).split(':').map(Number);
  return (hours || 0) * 60 + (minutes || 0);
}

export function readCsvPunches(csvPath) {
  const content = fs.readFileSync(csvPath, 'utf8');
  const parsed = Papa.parse(content, { header: true, skipEmptyLines: true });
  if (parsed.errors.length) {
    throw new Error(parsed.errors.map((error) => error.message).join('; '));
  }
  return parsed.data.map((row) => ({
    agentName: row['First Name']?.trim(),
    departmentName: canonicalDepartment(row.Department),
    workDate: parseDmy(row.Time),
    time: row['Punch State'],
    punchState: String(row['Work Code'] || '').toLowerCase().includes('out') ? 'check_out' : 'check_in',
    source: row[''] || row['Data Sources'] || 'Device',
    raw: row
  })).filter((row) => row.agentName && row.workDate && row.time);
}

export function readLegacySqliteRows(sqlitePath) {
  const script = `
import json, sqlite3, sys
conn = sqlite3.connect(sys.argv[1])
conn.row_factory = sqlite3.Row
rows = [dict(row) for row in conn.execute("select * from logs")]
conn.close()
print(json.dumps(rows))
`;
  const result = spawnSync('python', ['-c', script, sqlitePath], {
    encoding: 'utf8',
    maxBuffer: 10 * 1024 * 1024
  });
  if (result.status !== 0) {
    throw new Error(result.stderr || 'Could not read legacy SQLite database with Python.');
  }
  return JSON.parse(result.stdout);
}

export function rollupCsvPunches(punches) {
  const grouped = new Map();
  for (const punch of punches) {
    const key = `${punch.agentName}::${punch.departmentName}::${punch.workDate}`;
    if (!grouped.has(key)) grouped.set(key, []);
    grouped.get(key).push(punch);
  }

  return [...grouped.entries()].map(([key, rows]) => {
    rows.sort((a, b) => a.time.localeCompare(b.time));
    const [agentName, departmentName, workDate] = key.split('::');
    const ins = rows.filter((row) => row.punchState === 'check_in');
    const outs = rows.filter((row) => row.punchState === 'check_out');
    const checkInRow = ins[0] || rows[0];
    const checkOutRow = outs[outs.length - 1] || (rows.length > 1 ? rows[rows.length - 1] : null);
    const checkIn = checkInRow ? toIso(workDate, checkInRow.time) : null;
    const checkOut = checkOutRow && checkOutRow !== checkInRow ? toIso(workDate, checkOutRow.time) : null;
    const type = dayType(workDate);
    const status = type === 'weekend'
      ? 'off_day'
      : !checkIn
        ? 'missing_check_in'
        : !checkOut
          ? 'missing_check_out'
          : 'complete';

    return {
      id: randomUUID(),
      agent_name: agentName,
      department_name: departmentName,
      department_slug: slugify(departmentName),
      work_date: workDate,
      check_in: type === 'weekend' ? null : checkIn,
      check_out: type === 'weekend' ? null : checkOut,
      total_minutes: type === 'weekend' ? 0 : minutesBetween(checkIn, checkOut),
      overtime_minutes: type === 'weekend' ? 0 : overtimeMinutes(checkOut),
      adjustment_minutes: 0,
      day_type: type,
      status,
      source: outs.length ? 'csv' : 'csv-inferred',
      notes: outs.length ? null : 'Checkout inferred from final same-day punch because CSV punch state was incomplete.',
      is_edited: false,
      edited_by: null
    };
  });
}

export function normalizeLegacyRows(rows, legacyAgentName = 'Legacy Attendance User') {
  return rows
    .filter((row) => String(row.month_year || '').startsWith('2026-07'))
    .map((row) => {
      const workDate = parseDmy(row.date);
      const type = row.day_type === 'Weekend' ? 'weekend' : 'weekday';
      const checkIn = type === 'weekend' ? null : toIso(workDate, row.check_in);
      const checkOut = type === 'weekend' ? null : toIso(workDate, row.check_out);
      const adjustmentMinutes = parseAdjustment(row.adjustment);
      const status = type === 'weekend'
        ? 'off_day'
        : !checkIn
          ? 'missing_check_in'
          : !checkOut
            ? 'missing_check_out'
            : 'complete';

      return {
        id: randomUUID(),
        agent_name: legacyAgentName,
        department_name: 'AI Department',
        department_slug: 'ai',
        work_date: workDate,
        check_in: checkIn,
        check_out: checkOut,
        total_minutes: type === 'weekend' ? 0 : minutesBetween(checkIn, checkOut, adjustmentMinutes),
        overtime_minutes: parseHourLabel(row.extra_hours) || overtimeMinutes(checkOut),
        adjustment_minutes: adjustmentMinutes,
        day_type: type,
        status,
        source: 'legacy-sqlite',
        notes: row.is_edited ? 'Imported from edited local SQLite record.' : null,
        is_edited: Boolean(row.is_edited),
        edited_by: row.is_edited ? 'Legacy portal' : null
      };
    });
}
