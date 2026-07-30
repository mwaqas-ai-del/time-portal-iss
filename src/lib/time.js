export function minutesToLabel(minutes = 0) {
  const sign = minutes < 0 ? '-' : '';
  const value = Math.abs(minutes || 0);
  return `${sign}${Math.floor(value / 60)}h ${value % 60}m`;
}

export function dateToMonth(value) {
  return value ? value.slice(0, 7) : '';
}

export function displayDate(value) {
  if (!value) return '-';
  const [year, month, day] = value.slice(0, 10).split('-');
  return `${day}-${month}-${year}`;
}

export function displayTime(value) {
  if (!value) return 'Missing';
  return new Intl.DateTimeFormat(undefined, {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false
  }).format(new Date(value));
}

export function localDateTimeValue(value) {
  if (!value) return '';
  const date = new Date(value);
  const offset = date.getTimezoneOffset() * 60000;
  return new Date(date.getTime() - offset).toISOString().slice(0, 16);
}

export function datetimeLocalToIso(value) {
  return value ? new Date(value).toISOString() : null;
}

export function calculateMinutes(checkInIso, checkOutIso, adjustmentMinutes = 0) {
  if (!checkInIso || !checkOutIso) return 0;
  const start = new Date(checkInIso);
  let end = new Date(checkOutIso);
  if (end < start) end = new Date(end.getTime() + 24 * 60 * 60000);
  const gross = Math.max(0, Math.round((end - start) / 60000));
  const breakDeducted = gross > 60 ? gross - 60 : gross;
  return Math.max(0, breakDeducted + Number(adjustmentMinutes || 0));
}

export function calculateOvertime(checkOutIso) {
  if (!checkOutIso) return 0;
  const out = new Date(checkOutIso);
  const threshold = new Date(out);
  threshold.setHours(21, 0, 0, 0);
  const minutes = Math.max(0, Math.round((out - threshold) / 60000));
  return minutes <= 15 ? 0 : minutes;
}
