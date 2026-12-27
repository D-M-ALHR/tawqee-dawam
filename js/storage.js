import {
  ALLOWED_OVERRIDE_TYPES,
  LIMITS,
  clampInt,
  isValidHM,
  isValidYMD,
  validatePortalUrl
} from './utils.js';

export const STORAGE_KEY = 'shift_attendance_v5_state';
const LEGACY_KEYS = ['shift_attendance_v4_state', 'shift_attendance_v3_state'];
const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const ALLOWED_BANNERS = new Set(['iosIso', 'installPrompt']);

export const DEFAULT_STATE = Object.freeze({
  settings: Object.freeze({
    anchorDate: '2026-12-02',
    workDays: 1,
    offDays: 2,
    signStart: '09:00',
    signEnd: '22:00',
    dayStartHour: 6,
    portalUrl: 'https://hr.medmsy.org/Attendances/edit/',
    icsSequence: 1,
    configured: false
  }),
  overrides: Object.freeze({}),
  signed: Object.freeze({}),
  dismissedBanners: Object.freeze({})
});

export function cloneDefaultState() {
  return {
    settings: { ...DEFAULT_STATE.settings },
    overrides: {},
    signed: {},
    dismissedBanners: {}
  };
}

function cleanNote(val) {
  if (typeof val !== 'string') return '';
  return val.trim().slice(0, LIMITS.NOTE_MAX_LEN);
}

export function sanitizeStatePayload(raw, { markConfigured = false } = {}) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { valid: false, error: 'بنية البيانات غير صالحة.' };
  }

  const srcSettings = raw.settings && typeof raw.settings === 'object' && !Array.isArray(raw.settings)
    ? raw.settings
    : null;
  if (!srcSettings) {
    return { valid: false, error: 'ملف البيانات لا يحتوي على إعدادات صالحة.' };
  }

  let skippedEntries = 0;

  const anchorDate = isValidYMD(srcSettings.anchorDate)
    ? srcSettings.anchorDate
    : DEFAULT_STATE.settings.anchorDate;
  const workDays = clampInt(srcSettings.workDays, LIMITS.WORK_MIN, LIMITS.WORK_MAX, DEFAULT_STATE.settings.workDays);
  const offDays = clampInt(srcSettings.offDays, LIMITS.OFF_MIN, LIMITS.OFF_MAX, DEFAULT_STATE.settings.offDays);
  const signStart = isValidHM(srcSettings.signStart) ? srcSettings.signStart : DEFAULT_STATE.settings.signStart;
  const signEnd = isValidHM(srcSettings.signEnd) ? srcSettings.signEnd : DEFAULT_STATE.settings.signEnd;
  const dayStartHour = clampInt(
    srcSettings.dayStartHour,
    LIMITS.DAY_START_MIN,
    LIMITS.DAY_START_MAX,
    DEFAULT_STATE.settings.dayStartHour
  );

  const urlCheck = validatePortalUrl(srcSettings.portalUrl || DEFAULT_STATE.settings.portalUrl);
  let portalUrl = urlCheck.valid ? urlCheck.url : DEFAULT_STATE.settings.portalUrl;
  if (portalUrl === 'https://hr.medmsy.org/' || portalUrl === 'https://hr.medmsy.org') {
    portalUrl = DEFAULT_STATE.settings.portalUrl;
  }
  const icsSequence = clampInt(srcSettings.icsSequence, 1, 999999, 1);
  const configured = markConfigured ? true : Boolean(srcSettings.configured);

  const overrides = {};
  if (raw.overrides && typeof raw.overrides === 'object' && !Array.isArray(raw.overrides)) {
    for (const key of Object.keys(raw.overrides)) {
      if (FORBIDDEN_KEYS.has(key) || !isValidYMD(key)) {
        skippedEntries++;
        continue;
      }
      const entry = raw.overrides[key];
      if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
        skippedEntries++;
        continue;
      }
      const cleanEntry = {};
      if (typeof entry.type === 'string' && ALLOWED_OVERRIDE_TYPES.has(entry.type)) {
        cleanEntry.type = entry.type;
      }
      const note = cleanNote(entry.note);
      if (note) cleanEntry.note = note;
      if (cleanEntry.type || cleanEntry.note) {
        overrides[key] = cleanEntry;
      }
    }
  }

  const signed = {};
  if (raw.signed && typeof raw.signed === 'object' && !Array.isArray(raw.signed)) {
    for (const key of Object.keys(raw.signed)) {
      if (FORBIDDEN_KEYS.has(key) || !isValidYMD(key)) {
        skippedEntries++;
        continue;
      }
      const entry = raw.signed[key];
      if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
        skippedEntries++;
        continue;
      }
      let at = '';
      if (typeof entry.at === 'string') {
        const dt = new Date(entry.at);
        if (!Number.isNaN(dt.getTime())) at = dt.toISOString();
      }
      const note = cleanNote(entry.note);
      signed[key] = { at, note };
    }
  }

  const dismissedBanners = {};
  if (raw.dismissedBanners && typeof raw.dismissedBanners === 'object' && !Array.isArray(raw.dismissedBanners)) {
    for (const key of Object.keys(raw.dismissedBanners)) {
      if (ALLOWED_BANNERS.has(key) && raw.dismissedBanners[key]) {
        dismissedBanners[key] = true;
      }
    }
  }

  return {
    valid: true,
    state: {
      settings: {
        anchorDate,
        workDays,
        offDays,
        signStart,
        signEnd,
        dayStartHour,
        portalUrl,
        icsSequence,
        configured
      },
      overrides,
      signed,
      dismissedBanners
    },
    stats: {
      signedCount: Object.keys(signed).length,
      overridesCount: Object.keys(overrides).length,
      skippedEntries
    }
  };
}

export function loadState() {
  try {
    const rawV5 = localStorage.getItem(STORAGE_KEY);
    if (rawV5) {
      const parsed = JSON.parse(rawV5);
      const res = sanitizeStatePayload(parsed);
      if (res.valid) return res.state;
    }
    for (const legacyKey of LEGACY_KEYS) {
      const rawLegacy = localStorage.getItem(legacyKey);
      if (rawLegacy) {
        const parsed = JSON.parse(rawLegacy);
        const res = sanitizeStatePayload(parsed, { markConfigured: true });
        if (res.valid) {
          try {
            localStorage.setItem(STORAGE_KEY, JSON.stringify(res.state));
          } catch {
            // Ignore quota errors during migration
          }
          return res.state;
        }
      }
    }
    return cloneDefaultState();
  } catch {
    return cloneDefaultState();
  }
}

export function saveState(state) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    return true;
  } catch {
    return false;
  }
}