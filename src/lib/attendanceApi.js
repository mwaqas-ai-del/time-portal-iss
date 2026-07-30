import { supabase, isSupabaseConfigured } from './supabaseClient';
import { calculateMinutes, calculateOvertime } from './time';

const STORAGE_KEY = 'hr-time-portal-demo-records-v1';

async function loadDemoRecords() {
  const cached = localStorage.getItem(STORAGE_KEY);
  if (cached) return JSON.parse(cached);
  const response = await fetch('/sample-attendance.json');
  if (!response.ok) return [];
  const records = await response.json();
  localStorage.setItem(STORAGE_KEY, JSON.stringify(records));
  return records;
}

function saveDemoRecords(records) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(records));
}

export async function listAttendanceRecords() {
  if (!isSupabaseConfigured) return loadDemoRecords();

  const { data, error } = await supabase
    .from('attendance_dashboard')
    .select('*')
    .order('work_date', { ascending: false });

  if (error) throw error;
  return data || [];
}

export async function listDepartments() {
  if (!isSupabaseConfigured) {
    const records = await loadDemoRecords();
    return [...new Map(records.map((row) => [row.department_slug, {
      id: row.department_id,
      name: row.department_name,
      slug: row.department_slug
    }])).values()];
  }

  const { data, error } = await supabase.from('departments').select('*').order('name');
  if (error) throw error;
  return data || [];
}

export async function updateAttendanceRecord(record, form) {
  const checkIn = form.check_in || null;
  const checkOut = form.check_out || null;
  const adjustmentMinutes = Number(form.adjustment_minutes || 0);
  const totalMinutes = calculateMinutes(checkIn, checkOut, adjustmentMinutes);
  const overtimeMinutes = calculateOvertime(checkOut);
  const status = record.day_type === 'weekend'
    ? 'off_day'
    : !checkIn
      ? 'missing_check_in'
      : !checkOut
        ? 'missing_check_out'
        : 'complete';

  if (!isSupabaseConfigured) {
    const records = await loadDemoRecords();
    const department = records.find((row) => row.department_id === form.department_id);
    const next = records.map((row) => {
      if (row.id !== record.id) return row;
      return {
        ...row,
        agent_name: form.agent_name || row.agent_name,
        department_id: form.department_id || row.department_id,
        department_name: department?.department_name || row.department_name,
        department_slug: department?.department_slug || row.department_slug,
        check_in: checkIn,
        check_out: checkOut,
        adjustment_minutes: adjustmentMinutes,
        total_minutes: totalMinutes,
        overtime_minutes: overtimeMinutes,
        status,
        notes: form.notes || null,
        is_edited: true,
        edited_by: form.edited_by || 'HR Admin'
      };
    });
    saveDemoRecords(next);
    return next.find((row) => row.id === record.id);
  }

  const { error: recordError } = await supabase
    .from('attendance_records')
    .update({
      check_in: checkIn,
      check_out: checkOut,
      adjustment_minutes: adjustmentMinutes,
      total_minutes: totalMinutes,
      overtime_minutes: overtimeMinutes,
      status,
      notes: form.notes || null,
      is_edited: true,
      edited_by: form.edited_by || 'HR Admin'
    })
    .eq('id', record.id);

  if (recordError) throw recordError;

  if (form.agent_name && form.agent_name !== record.agent_name) {
    const { error } = await supabase
      .from('agents')
      .update({ full_name: form.agent_name })
      .eq('id', record.agent_id);
    if (error) throw error;
  }

  if (form.department_id && form.department_id !== record.department_id) {
    const { error: agentError } = await supabase
      .from('agents')
      .update({ department_id: form.department_id })
      .eq('id', record.agent_id);
    if (agentError) throw agentError;

    const { error: attendanceError } = await supabase
      .from('attendance_records')
      .update({ department_id: form.department_id })
      .eq('id', record.id);
    if (attendanceError) throw attendanceError;
  }

  return null;
}
