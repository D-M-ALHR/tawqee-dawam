import { getDayInfo, resolveWindowDates } from './schedule.js';
import { addDaysYMD, pad2, parseYMD } from './utils.js';

const utf8Encoder = new TextEncoder();

export function escapeICS(value) {
  return String(value ?? '')
    .replace(/\\/g, '\\\\')
    .replace(/\r\n|\r|\n/g, '\\n')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,');
}

export function foldICSLine(line) {
  if (utf8Encoder.encode(line).length <= 75) return line;
  const out = [];
  let chunk = '';
  let chunkBytes = 0;
  let limit = 75;

  for (const ch of line) {
    const chBytes = utf8Encoder.encode(ch).length;
    if (chunkBytes + chBytes > limit && chunk.length > 0) {
      out.push(chunk);
      chunk = ' ' + ch;
      chunkBytes = 1 + chBytes;
      limit = 75;
    } else {
      chunk += ch;
      chunkBytes += chBytes;
    }
  }
  if (chunk.length > 0) out.push(chunk);
  return out.join('\r\n');
}

function icsDateTimeLocal(ymd, h, m) {
  const { y, m: mo, d } = parseYMD(ymd);
  return `${y}${pad2(mo)}${pad2(d)}T${pad2(h)}${pad2(m)}00`;
}

function buildDynamicAlarms(durationMin) {
  const alarms = [
    {
      offsetMin: 0,
      trigger: 'TRIGGER:PT0M',
      desc: 'بداية وقت التوقيع — افتح بوابة الدوام الآن'
    }
  ];

  // Determine end-of-window warning offset (strictly inside [5, durationMin))
  let endWarnOffset = null;
  let endWarnTrigger = null;
  let endWarnDesc = null;

  if (durationMin >= 30) {
    endWarnOffset = durationMin - 15;
    endWarnTrigger = 'TRIGGER;RELATED=END:-PT15M';
    endWarnDesc = 'تنبيه أخير قبل انتهاء نافذة التوقيع بربع ساعة!';
  } else if (durationMin >= 12) {
    endWarnOffset = durationMin - 5;
    endWarnTrigger = 'TRIGGER;RELATED=END:-PT5M';
    endWarnDesc = 'تنبيه أخير قبل انتهاء نافذة التوقيع بـ 5 دقائق!';
  }

  // Add intermediate follow-up reminders only if strictly inside window and well separated from end warning
  const upperLimit = endWarnOffset !== null ? endWarnOffset - 5 : durationMin - 5;
  if (15 <= upperLimit) {
    alarms.push({
      offsetMin: 15,
      trigger: 'TRIGGER:PT15M',
      desc: 'تذكير ثانٍ (+15 دقيقة): هل وقّعت الحضور؟'
    });
  }
  if (30 <= upperLimit) {
    alarms.push({
      offsetMin: 30,
      trigger: 'TRIGGER:PT30M',
      desc: 'تذكير ثالث (+30 دقيقة): لا تنسَ التوقيع!'
    });
  }

  if (endWarnOffset !== null && endWarnOffset > 0) {
    alarms.push({
      offsetMin: endWarnOffset,
      trigger: endWarnTrigger,
      desc: endWarnDesc
    });
  }

  const lines = [];
  for (const a of alarms) {
    lines.push(
      'BEGIN:VALARM',
      'ACTION:DISPLAY',
      foldICSLine(`DESCRIPTION:${escapeICS(a.desc)}`),
      a.trigger,
      'END:VALARM'
    );
  }
  return lines;
}

export function buildEventBlock(ymd, seq, isCancel, state) {
  const win = resolveWindowDates(ymd, state.settings);
  const dtStart = icsDateTimeLocal(win.startYMD, win.startH, win.startM);
  const dtEnd = icsDateTimeLocal(win.endYMD, win.endH, win.endM);
  const stamp = new Date().toISOString().replace(/[-:]/g, '').split('.')[0] + 'Z';
  const uid = `shift-${ymd}@medmsy-shift-pwa`;
  const info = getDayInfo(ymd, state);

  if (isCancel) {
    return [
      'BEGIN:VEVENT',
      foldICSLine(`UID:${uid}`),
      `DTSTAMP:${stamp}`,
      `SEQUENCE:${seq}`,
      'STATUS:CANCELLED',
      `DTSTART:${dtStart}`,
      `DTEND:${dtEnd}`,
      foldICSLine(`SUMMARY:${escapeICS('إلغاء نوبة عمل — توقيع الدوام')}`),
      'END:VEVENT'
    ].join('\r\n');
  }

  const descRaw = info.note
    ? `موعد توقيع الدوام على البوابة: ${state.settings.portalUrl}\nملاحظة: ${info.note}`
    : `موعد توقيع الدوام على البوابة: ${state.settings.portalUrl}`;

  return [
    'BEGIN:VEVENT',
    foldICSLine(`UID:${uid}`),
    `DTSTAMP:${stamp}`,
    `SEQUENCE:${seq}`,
    'STATUS:CONFIRMED',
    `DTSTART:${dtStart}`,
    `DTEND:${dtEnd}`,
    foldICSLine(`SUMMARY:${escapeICS('يوم عمل — توقيع الحضور')}`),
    foldICSLine(`URL:${state.settings.portalUrl}`),
    foldICSLine(`DESCRIPTION:${escapeICS(descRaw)}`),
    ...buildDynamicAlarms(win.durationMin),
    'END:VEVENT'
  ].join('\r\n');
}

export function generateCalendarICS(daysCount, startYMD, seq, state) {
  const events = [];
  for (let i = 0; i < daysCount; i++) {
    const ymd = addDaysYMD(startYMD, i);
    if (getDayInfo(ymd, state).type === 'work') {
      events.push(buildEventBlock(ymd, seq, false, state));
    }
  }
  const ics = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Shift Attendance PWA v5//AR',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    foldICSLine(`X-WR-CALNAME:${escapeICS('مناوبات وتوقيع الدوام')}`),
    ...events,
    'END:VCALENDAR',
    ''
  ].join('\r\n');

  return { ics, count: events.length };
}

export function generateSingleDayICS(ymd, seq, isCancel, state) {
  const ev = buildEventBlock(ymd, seq, isCancel, state);
  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Shift Attendance PWA v5//AR',
    'CALSCALE:GREGORIAN',
    `METHOD:${isCancel ? 'CANCEL' : 'PUBLISH'}`,
    ev,
    'END:VCALENDAR',
    ''
  ].join('\r\n');
}

export async function deliverFile(filename, content, mime, { preferShare = false, title = '' } = {}) {
  const blob = new Blob([content], { type: mime });

  if (preferShare && typeof navigator.share === 'function' && typeof File === 'function') {
    try {
      const file = new File([blob], filename, { type: mime });
      if (!navigator.canShare || navigator.canShare({ files: [file] })) {
        await navigator.share({ files: [file], title: title || filename });
        return 'shared';
      }
    } catch (err) {
      if (err && err.name === 'AbortError') return 'cancelled';
      // Fall through to anchor download
    }
  }

  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  a.remove();
  // Extended 60s lifetime avoids premature revocation in iOS WebKit / Standalone PWA
  setTimeout(() => URL.revokeObjectURL(url), 60000);
  return 'downloaded';
}