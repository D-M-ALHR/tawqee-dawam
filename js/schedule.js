import {
  LIMITS,
  addDaysYMD,
  clampInt,
  diffDaysUTC,
  formatDurationAr,
  getRealCalendarTodayYMD,
  isValidYMD,
  parseHM,
  parseYMD
} from './utils.js';

export function getLogicalTodayYMD(dayStartHour, now = new Date()) {
  const realToday = getRealCalendarTodayYMD(now);
  const startH = clampInt(dayStartHour, LIMITS.DAY_START_MIN, LIMITS.DAY_START_MAX, 0);
  // Direct hour comparison avoids millisecond drift on DST transition days
  if (startH > 0 && now.getHours() < startH) {
    return addDaysYMD(realToday, -1);
  }
  return realToday;
}

export function getDefaultType(ymd, settings) {
  const w = clampInt(settings.workDays, LIMITS.WORK_MIN, LIMITS.WORK_MAX, 1);
  const o = clampInt(settings.offDays, LIMITS.OFF_MIN, LIMITS.OFF_MAX, 2);
  const anchor = isValidYMD(settings.anchorDate) ? settings.anchorDate : '2026-12-02';
  const cycle = w + o;
  const diff = diffDaysUTC(ymd, anchor);
  const mod = ((diff % cycle) + cycle) % cycle;
  return mod < w ? 'work' : 'off';
}

export function getDayInfo(ymd, state) {
  const ov = Object.prototype.hasOwnProperty.call(state.overrides, ymd) ? state.overrides[ymd] : null;
  const defaultType = getDefaultType(ymd, state.settings);
  const type = ov && ov.type ? ov.type : defaultType;
  const signRec = Object.prototype.hasOwnProperty.call(state.signed, ymd) ? state.signed[ymd] : null;
  const note = (ov && ov.note) || (signRec && signRec.note) || '';
  return {
    ymd,
    type,
    isOverride: Boolean(ov && ov.type),
    isSigned: Boolean(signRec),
    signedAt: signRec ? signRec.at : null,
    note
  };
}

export function findNextWorkDay(fromYMD, state) {
  const w = clampInt(state.settings.workDays, LIMITS.WORK_MIN, LIMITS.WORK_MAX, 1);
  const o = clampInt(state.settings.offDays, LIMITS.OFF_MIN, LIMITS.OFF_MAX, 2);
  const horizon = Math.max(90, (w + o) * 2 + 7);
  for (let i = 1; i <= horizon; i++) {
    const candidate = addDaysYMD(fromYMD, i);
    if (getDayInfo(candidate, state).type === 'work') return candidate;
  }
  return null;
}

export function resolveWindowDates(logicalYMD, settings) {
  const st = parseHM(settings.signStart);
  const en = parseHM(settings.signEnd);
  const dayStartH = clampInt(settings.dayStartHour, LIMITS.DAY_START_MIN, LIMITS.DAY_START_MAX, 0);

  // If signing starts before dayStartHour (e.g. 01:00 with dayStartHour 06:00),
  // it belongs to the post-midnight morning of the next civil calendar day.
  const startYMD = dayStartH > 0 && st.h < dayStartH ? addDaysYMD(logicalYMD, 1) : logicalYMD;
  const startTotal = st.h * 60 + st.m;
  const endTotal = en.h * 60 + en.m;

  let endYMD = startYMD;
  let endH = en.h;
  let endM = en.m;
  let durationMin = 60;

  if (endTotal > startTotal) {
    durationMin = endTotal - startTotal;
  } else if (endTotal < startTotal) {
    // Overnight window crossing midnight (e.g. 22:00 -> 02:00)
    endYMD = addDaysYMD(startYMD, 1);
    durationMin = (1440 - startTotal) + endTotal;
  } else {
    // Identical start/end fallback: +60 minutes
    const plus60 = startTotal + 60;
    if (plus60 >= 1440) {
      endYMD = addDaysYMD(startYMD, 1);
      endH = Math.floor((plus60 - 1440) / 60);
      endM = plus60 % 60;
    } else {
      endH = Math.floor(plus60 / 60);
      endM = plus60 % 60;
    }
    durationMin = 60;
  }

  return { startYMD, startH: st.h, startM: st.m, endYMD, endH, endM, durationMin };
}

export function getLiveWindowStatus(logicalTodayYMD, settings, now = new Date()) {
  const win = resolveWindowDates(logicalTodayYMD, settings);
  const sp = parseYMD(win.startYMD);
  const ep = parseYMD(win.endYMD);

  const startDt = new Date(sp.y, sp.m - 1, sp.d, win.startH, win.startM, 0);
  const endDt = new Date(ep.y, ep.m - 1, ep.d, win.endH, win.endM, 0);

  if (now < startDt) {
    const diffMin = (startDt - now) / 60000;
    return { status: 'upcoming', text: `تبدأ بعد ${formatDurationAr(diffMin)}`, color: '#CBD5E1' };
  }
  if (now >= startDt && now <= endDt) {
    const leftMin = (endDt - now) / 60000;
    const color = leftMin <= 30 ? '#FDA4AF' : '#FCD34D';
    return { status: 'open', text: `مفتوحة — متبقٍ ${formatDurationAr(leftMin)}`, color };
  }
  return { status: 'closed', text: 'انتهت نافذة التوقيع', color: '#FDA4AF' };
}