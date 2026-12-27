export const AR_DAYS = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
export const AR_MONTHS = [
  'يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو',
  'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'
];

export const LIMITS = Object.freeze({
  WORK_MIN: 1,
  WORK_MAX: 30,
  OFF_MIN: 0,
  OFF_MAX: 60,
  DAY_START_MIN: 0,
  DAY_START_MAX: 12,
  NOTE_MAX_LEN: 300
});

export const ALLOWED_OVERRIDE_TYPES = new Set(['work', 'off', 'leave']);

export function pad2(n) {
  return String(n).padStart(2, '0');
}

export function isValidYMD(ymd) {
  if (typeof ymd !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(ymd)) return false;
  const [y, m, d] = ymd.split('-').map(Number);
  if (y < 1970 || y > 2100 || m < 1 || m > 12 || d < 1 || d > 31) return false;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

export function isValidHM(hm) {
  return typeof hm === 'string' && /^([01]\d|2[0-3]):([0-5]\d)$/.test(hm);
}

export function validatePortalUrl(raw) {
  if (typeof raw !== 'string') {
    return { valid: false, error: 'رابط بوابة التوقيع غير صالح.' };
  }
  let candidate = raw.trim();
  if (!candidate) {
    return { valid: false, error: 'الرجاء إدخال رابط بوابة التوقيع.' };
  }
  // Reject control characters or angle brackets outright
  if (/[\s<>"{}|\\^`]/.test(candidate)) {
    return { valid: false, error: 'الرابط يحتوي على رموز غير مسموح بها.' };
  }
  if (!/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(candidate)) {
    candidate = 'https://' + candidate;
  }
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return { valid: false, error: 'يُسمح فقط بروابط http أو https.' };
    }
    if (!parsed.hostname || !parsed.hostname.includes('.')) {
      return { valid: false, error: 'اسم النطاق في الرابط غير مكتمل.' };
    }
    return { valid: true, url: parsed.href };
  } catch {
    return { valid: false, error: 'صيغة الرابط غير صحيحة.' };
  }
}

export function formatPortalDisplay(urlStr) {
  try {
    const u = new URL(urlStr);
    const path = u.pathname === '/' ? '' : u.pathname.replace(/\/$/, '');
    return `${u.host}${path}`;
  } catch {
    return 'hr.medmsy.org/Attendances/edit';
  }
}

export function clampInt(value, min, max, fallback) {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  const intVal = Math.trunc(num);
  if (intVal < min) return min;
  if (intVal > max) return max;
  return intVal;
}

export function parseYMD(ymd) {
  const safe = isValidYMD(ymd) ? ymd : '2026-12-02';
  const [y, m, d] = safe.split('-').map(Number);
  return { y, m, d };
}

export function toUTCDateMs(ymd) {
  const { y, m, d } = parseYMD(ymd);
  return Date.UTC(y, m - 1, d);
}

export function addDaysYMD(ymd, delta) {
  const ms = toUTCDateMs(ymd) + delta * 86400000;
  const dt = new Date(ms);
  return `${dt.getUTCFullYear()}-${pad2(dt.getUTCMonth() + 1)}-${pad2(dt.getUTCDate())}`;
}

export function diffDaysUTC(ymdA, ymdB) {
  return Math.round((toUTCDateMs(ymdA) - toUTCDateMs(ymdB)) / 86400000);
}

export function formatDMY(ymd) {
  const { y, m, d } = parseYMD(ymd);
  return `${pad2(d)}-${pad2(m)}-${y}`;
}

export function formatTimeUniform(isoStr) {
  if (!isoStr) return '';
  const d = new Date(isoStr);
  if (Number.isNaN(d.getTime())) return '';
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

export function getWeekdayIndex(ymd) {
  return new Date(toUTCDateMs(ymd)).getUTCDay();
}

export function getRealCalendarTodayYMD(now = new Date()) {
  return `${now.getFullYear()}-${pad2(now.getMonth() + 1)}-${pad2(now.getDate())}`;
}

export function parseHM(hm) {
  const safe = isValidHM(hm) ? hm : '09:00';
  const [h, m] = safe.split(':').map(Number);
  return { h, m };
}

export function formatDurationAr(totalMinutes) {
  const mins = Math.max(0, Math.round(totalMinutes));
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  if (h === 0) return `${m} د`;
  if (m === 0) return `${h} س`;
  return `${h} س ${m} د`;
}

export function formatDaysUntilAr(days) {
  if (days <= 0) return 'اليوم';
  if (days === 1) return 'غداً';
  if (days === 2) return 'بعد يومين';
  if (days >= 3 && days <= 10) return `بعد ${days} أيام`;
  return `بعد ${days} يوماً`;
}

export function createSvgUse(iconId, className = 'icon') {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('class', className);
  svg.setAttribute('aria-hidden', 'true');
  const use = document.createElementNS(ns, 'use');
  use.setAttribute('href', `#${iconId}`);
  svg.appendChild(use);
  return svg;
}

export function createLtrSpan(text) {
  const span = document.createElement('span');
  span.className = 'ltr';
  span.textContent = text;
  return span;
}