import { deliverFile, generateCalendarICS, generateSingleDayICS } from './ics.js';
import {
  findNextWorkDay,
  getDayInfo,
  getLiveWindowStatus,
  getLogicalTodayYMD
} from './schedule.js';
import { loadState, sanitizeStatePayload, saveState } from './storage.js';
import {
  AR_DAYS,
  AR_MONTHS,
  LIMITS,
  addDaysYMD,
  createLtrSpan,
  createSvgUse,
  diffDaysUTC,
  formatDMY,
  formatDaysUntilAr,
  formatPortalDisplay,
  formatTimeUniform,
  getRealCalendarTodayYMD,
  getWeekdayIndex,
  isValidHM,
  isValidYMD,
  pad2,
  parseYMD,
  validatePortalUrl
} from './utils.js';

const APP_VERSION = 'v5.1.1';

let state = loadState();
let activeView = 'today';
const dirtyViews = new Set(['today', 'calendar', 'log', 'settings']);

let lastLogicalToday = getLogicalTodayYMD(state.settings.dayStartHour);
let viewYear = parseYMD(lastLogicalToday).y;
let viewMonth = parseYMD(lastLogicalToday).m - 1;

let activeModalId = null;
let activeModalDate = null;
let lastFocusedBeforeModal = null;
let pendingImportState = null;

let deferredInstallPrompt = null;
let swRegistration = null;
let toastTimer = null;
let noteDebounceTimer = null;
let noteSaveHideTimer = null;
let pendingNoteValue = null;
let settingsDirty = false;

let altConfirmArmed = false;
let altConfirmTimer = null;

// Environment detection
const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) ||
  (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const isStandalone = window.matchMedia('(display-mode: standalone)').matches ||
  window.navigator.standalone === true;
const isLocalFile = window.location.protocol === 'file:';

// Cached DOM references
const els = {
  updateBar: document.getElementById('updateBar'),
  btnApplyUpdate: document.getElementById('btnApplyUpdate'),
  netDot: document.getElementById('netDot'),
  netText: document.getElementById('netText'),
  localFileBanner: document.getElementById('localFileBanner'),
  onboardingBanner: document.getElementById('onboardingBanner'),
  iosIsoBanner: document.getElementById('iosIsoBanner'),
  installPromptBanner: document.getElementById('installPromptBanner'),
  heroCard: document.getElementById('heroCard'),
  portalStrip: document.getElementById('portalStrip'),
  nightShiftPill: document.getElementById('nightShiftPill'),
  nightShiftText: document.getElementById('nightShiftText'),
  heroDate: document.getElementById('heroDate'),
  heroTitle: document.getElementById('heroTitle'),
  heroSub: document.getElementById('heroSub'),
  meta1Label: document.getElementById('meta1Label'),
  meta1Value: document.getElementById('meta1Value'),
  meta2Label: document.getElementById('meta2Label'),
  meta2Value: document.getElementById('meta2Value'),
  btnOpenPortal: document.getElementById('btnOpenPortal'),
  sliderContainer: document.getElementById('sliderContainer'),
  confirmSlider: document.getElementById('confirmSlider'),
  sliderFill: document.getElementById('sliderFill'),
  sliderLabel: document.getElementById('sliderLabel'),
  sliderThumb: document.getElementById('sliderThumb'),
  btnAltConfirm: document.getElementById('btnAltConfirm'),
  btnUndoToday: document.getElementById('btnUndoToday'),
  noteCollapseWrap: document.getElementById('noteCollapseWrap'),
  noteInputWrap: document.getElementById('noteInputWrap'),
  todayNote: document.getElementById('todayNote'),
  noteSaveState: document.getElementById('noteSaveState'),
  upcomingList: document.getElementById('upcomingList'),
  calMonthLabel: document.getElementById('calMonthLabel'),
  calGrid: document.getElementById('calGrid'),
  logMonthLabel: document.getElementById('logMonthLabel'),
  btnBackCurrentMonth: document.getElementById('btnBackCurrentMonth'),
  statWork: document.getElementById('statWork'),
  statSigned: document.getElementById('statSigned'),
  statRate: document.getElementById('statRate'),
  logCountBadge: document.getElementById('logCountBadge'),
  logList: document.getElementById('logList'),
  importFile: document.getElementById('importFile'),
  settingsForm: document.getElementById('settingsForm'),
  settingsDirtyBadge: document.getElementById('settingsDirtyBadge'),
  settingsError: document.getElementById('settingsError'),
  btnSaveSettings: document.getElementById('btnSaveSettings'),
  cfgAnchor: document.getElementById('cfgAnchor'),
  cfgWorkDays: document.getElementById('cfgWorkDays'),
  cfgOffDays: document.getElementById('cfgOffDays'),
  cfgSignStart: document.getElementById('cfgSignStart'),
  cfgSignEnd: document.getElementById('cfgSignEnd'),
  cfgDayStartHour: document.getElementById('cfgDayStartHour'),
  cfgUrl: document.getElementById('cfgUrl'),
  diagMode: document.getElementById('diagMode'),
  diagSw: document.getElementById('diagSw'),
  dayModal: document.getElementById('dayModal'),
  modalDayTitle: document.getElementById('modalDayTitle'),
  modalType: document.getElementById('modalType'),
  modalSwap: document.getElementById('modalSwap'),
  modalSigned: document.getElementById('modalSigned'),
  importConfirmModal: document.getElementById('importConfirmModal'),
  importConfirmDesc: document.getElementById('importConfirmDesc'),
  installModal: document.getElementById('installModal'),
  btnModalNativeInstall: document.getElementById('btnModalNativeInstall'),
  toast: document.getElementById('toast'),
  toastText: document.getElementById('toastText'),
  toastAction: document.getElementById('toastAction')
};

// --- Persistence Helper ---
function persistState() {
  if (!saveState(state)) {
    showToast('تعذّر الحفظ في ذاكرة المتصفح');
  }
}

// --- Lazy Rendering Engine ---
function markAllViewsDirty() {
  dirtyViews.add('today');
  dirtyViews.add('calendar');
  dirtyViews.add('log');
  dirtyViews.add('settings');
}

function renderActiveViewIfDirty() {
  if (!dirtyViews.has(activeView)) return;
  dirtyViews.delete(activeView);
  if (activeView === 'today') renderToday();
  else if (activeView === 'calendar') renderCalendar();
  else if (activeView === 'log') renderLog();
  else if (activeView === 'settings') renderSettings();
}

function invalidateAndRender(views = ['today', 'calendar', 'log', 'settings']) {
  for (const v of views) dirtyViews.add(v);
  renderActiveViewIfDirty();
}

// --- Toast ---
function showToast(msg, actionLabel = '', onAction = null, duration = 3500) {
  clearTimeout(toastTimer);
  els.toastText.textContent = msg;
  if (actionLabel && typeof onAction === 'function') {
    els.toastAction.textContent = actionLabel;
    els.toastAction.style.display = 'inline-flex';
    els.toastAction.onclick = () => {
      els.toast.classList.remove('show');
      onAction();
    };
  } else {
    els.toastAction.style.display = 'none';
    els.toastAction.onclick = null;
  }
  els.toast.classList.add('show');
  toastTimer = setTimeout(() => els.toast.classList.remove('show'), duration);
}

// --- Environment Banners & Online Status ---
function updateEnvBanners() {
  els.diagMode.textContent = isStandalone ? 'تطبيق مستقل' : 'متصفح عادي';
  els.localFileBanner.classList.toggle('show', isLocalFile);
  els.iosIsoBanner.classList.toggle(
    'show',
    isIOS && !isStandalone && !isLocalFile && !state.dismissedBanners.iosIso
  );
  els.onboardingBanner.classList.toggle(
    'show',
    !state.settings.configured && !isLocalFile
  );
}

function dismissBanner(id) {
  state.dismissedBanners[id] = true;
  persistState();
  const el = document.getElementById(`${id}Banner`);
  if (el) el.classList.remove('show');
}

function updateOnlineStatus() {
  const online = navigator.onLine;
  els.netDot.classList.toggle('offline', !online);
  els.netText.textContent = online ? 'متصل' : 'دون إنترنت';
}

// --- Service Worker Lifecycle (Issue 6) ---
function updateSwDiagnostics(reg) {
  if (!reg) return;
  if (reg.active) {
    els.diagSw.textContent = 'مفعّل — يعمل دون إنترنت';
    els.diagSw.style.color = '#5EEAD4';
  } else if (reg.installing || reg.waiting) {
    els.diagSw.textContent = 'جاري التفعيل...';
    els.diagSw.style.color = '#38BDF8';
  }
}

function showUpdateBar(waitingWorker) {
  els.updateBar.classList.add('show');
  els.btnApplyUpdate.onclick = () => {
    waitingWorker.postMessage({ type: 'SKIP_WAITING' });
  };
}

function initServiceWorker() {
  if (isLocalFile) {
    els.diagSw.textContent = 'غير متاح (ملف محلي)';
    els.diagSw.style.color = '#FDA4AF';
    return;
  }
  if (!('serviceWorker' in navigator)) {
    els.diagSw.textContent = 'غير مدعوم بالمتصفح';
    return;
  }

  navigator.serviceWorker.register('./sw.js', { scope: './' })
    .then((reg) => {
      swRegistration = reg;
      updateSwDiagnostics(reg);

      if (reg.waiting) showUpdateBar(reg.waiting);

      reg.addEventListener('updatefound', () => {
        const newWorker = reg.installing;
        if (!newWorker) return;
        updateSwDiagnostics(reg);
        newWorker.addEventListener('statechange', () => {
          updateSwDiagnostics(reg);
          if (newWorker.state === 'installed' && navigator.serviceWorker.controller) {
            showUpdateBar(newWorker);
          }
        });
      });
    })
    .catch(() => {
      els.diagSw.textContent = 'يحتاج رابط HTTPS';
      els.diagSw.style.color = '#FCD34D';
    });

  let refreshing = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (refreshing) return;
    refreshing = true;
    window.location.reload();
  });
}

function checkForAppUpdates() {
  if (!swRegistration) {
    showToast('التحديث التلقائي يعمل فقط عبر رابط HTTPS');
    return;
  }
  swRegistration.update()
    .then(() => {
      if (swRegistration.waiting) {
        showUpdateBar(swRegistration.waiting);
        showToast('تم العثور على تحديث جديد — اضغط «تحديث الآن» بالأعلى');
      } else if (swRegistration.installing) {
        showToast('جاري تنزيل تحديث جديد في الخلفية...');
      } else {
        showToast(`أنت تستخدم أحدث إصدار حالياً (${APP_VERSION})`);
      }
    })
    .catch(() => showToast('تحقق من الاتصال بالإنترنت ثم أعد المحاولة'));
}

// --- Safe DOM Helpers (Zero unsafe innerHTML) ---
function setStripContent(iconId, text, stripClass) {
  els.portalStrip.className = `portal-warning-strip ${stripClass}`;
  els.portalStrip.replaceChildren(createSvgUse(iconId, 'icon-sm'));
  const span = document.createElement('span');
  span.textContent = text;
  els.portalStrip.appendChild(span);
}

function setDayAndDate(container, dayName, ymd, sep = '، ') {
  container.replaceChildren(
    document.createTextNode(`${dayName}${sep}`),
    createLtrSpan(formatDMY(ymd))
  );
}

function updateNightShiftIndicator(logicalToday) {
  const realToday = getRealCalendarTodayYMD();
  const isInShiftedNight = logicalToday !== realToday && Number(state.settings.dayStartHour) > 0;
  els.nightShiftPill.classList.toggle('show', isInShiftedNight);
  if (isInShiftedNight) {
    els.nightShiftText.replaceChildren(
      document.createTextNode('ضمن نوبة الأمس (حتى '),
      createLtrSpan(`${pad2(state.settings.dayStartHour)}:00`),
      document.createTextNode(')')
    );
  }
}

// Lightweight live update (Issue 5: never rebuilds DOM or resets slider!)
function updateLiveWindowOnly() {
  const today = getLogicalTodayYMD(state.settings.dayStartHour);
  updateNightShiftIndicator(today);
  const info = getDayInfo(today, state);
  if (info.type === 'work' && !info.isSigned) {
    const liveWin = getLiveWindowStatus(today, state.settings);
    els.meta2Value.textContent = liveWin.text;
    els.meta2Value.style.color = liveWin.color;
  }
}

// --- Render Today ---
function renderToday() {
  const today = getLogicalTodayYMD(state.settings.dayStartHour);
  lastLogicalToday = today;
  const info = getDayInfo(today, state);
  const dayName = AR_DAYS[getWeekdayIndex(today)];
  const nextWork = findNextWorkDay(today, state);

  updateNightShiftIndicator(today);

  els.heroCard.className = 'card hero-card';
  setDayAndDate(els.heroDate, dayName, today, '، ');
  els.meta1Value.style.color = 'var(--text)';
  els.meta2Value.style.color = 'var(--text)';

  if (info.type === 'work' && !info.isSigned) {
    const liveWin = getLiveWindowStatus(today, state.settings);
    els.heroCard.classList.add('state-pending');
    setStripContent('ico-clock', 'بانتظار التوقيع على البوابة', 'strip-pending');
    els.heroTitle.textContent = 'يوم عمل — حان موعد التوقيع';
    els.heroSub.replaceChildren(
      document.createTextNode('افتح بوابة '),
      createLtrSpan(formatPortalDisplay(state.settings.portalUrl)),
      document.createTextNode('، سجّل الحضور، ثم اسحب الشريط للتأكيد.')
    );

    els.meta1Label.textContent = 'نافذة التوقيع';
    els.meta1Value.replaceChildren(createLtrSpan(`${state.settings.signStart} - ${state.settings.signEnd}`));
    els.meta2Label.textContent = 'حالة الوقت الآن';
    els.meta2Value.textContent = liveWin.text;
    els.meta2Value.style.color = liveWin.color;

    els.btnOpenPortal.style.display = 'flex';
    els.sliderContainer.style.display = 'block';
    els.btnUndoToday.style.display = 'none';
    if (!dragging) resetSliderUI();
    disarmAltConfirm();
  } else if (info.type === 'work' && info.isSigned) {
    const tStr = formatTimeUniform(info.signedAt);
    els.heroCard.classList.add('state-signed');
    setStripContent('ico-check', 'تم تأكيد توقيعك لليوم', 'strip-signed');
    els.heroTitle.textContent = 'نوبتك موثّقة بنجاح';
    if (tStr) {
      els.heroSub.replaceChildren(
        document.createTextNode('تم تسجيل التأكيد الساعة '),
        createLtrSpan(tStr),
        document.createTextNode('.')
      );
    } else {
      els.heroSub.textContent = 'تم تأكيد حضورك لهذا اليوم.';
    }

    els.meta1Label.textContent = 'نافذة التوقيع';
    els.meta1Value.replaceChildren(createLtrSpan(`${state.settings.signStart} - ${state.settings.signEnd}`));
    els.meta2Label.textContent = 'النوبة القادمة';
    if (nextWork) {
      setDayAndDate(els.meta2Value, AR_DAYS[getWeekdayIndex(nextWork)], nextWork, ' ');
    } else {
      els.meta2Value.textContent = '--';
    }

    els.btnOpenPortal.style.display = 'flex';
    els.sliderContainer.style.display = 'none';
    els.btnUndoToday.style.display = 'flex';
  } else {
    const isLeave = info.type === 'leave';
    els.heroCard.classList.add(isLeave ? 'state-leave' : 'state-off');
    setStripContent(
      isLeave ? 'ico-star' : 'ico-moon',
      isLeave ? 'إجازة مسجّلة' : 'يوم راحة',
      isLeave ? 'strip-leave' : 'strip-off'
    );
    els.heroTitle.textContent = isLeave ? 'اليوم إجازة — لا توقيع اليوم' : 'لا يوجد توقيع اليوم';
    els.heroSub.textContent = isLeave && info.note
      ? `ملاحظة: ${info.note}`
      : (nextWork
        ? `استرح اليوم، سنذكّرك في نوبتك القادمة يوم ${AR_DAYS[getWeekdayIndex(nextWork)]}.`
        : 'لا توجد نوبات قريبة في الجدول.');

    els.meta1Label.textContent = 'النوبة القادمة';
    if (nextWork) {
      setDayAndDate(els.meta1Value, AR_DAYS[getWeekdayIndex(nextWork)], nextWork, ' ');
      const daysLeft = diffDaysUTC(nextWork, today);
      els.meta2Label.textContent = 'المتبقي للنوبة';
      els.meta2Value.textContent = formatDaysUntilAr(daysLeft);
      els.meta2Value.style.color = '#38BDF8';
    } else {
      els.meta1Value.textContent = '--';
      els.meta2Label.textContent = 'المتبقي للنوبة';
      els.meta2Value.textContent = '--';
    }

    els.btnOpenPortal.style.display = 'none';
    els.sliderContainer.style.display = 'none';
    els.btnUndoToday.style.display = 'none';
  }

  // Note field visibility
  if (document.activeElement !== els.todayNote) {
    els.todayNote.value = info.note || '';
  }
  const shouldCollapseNote = info.type !== 'work' && !info.note && document.activeElement !== els.todayNote;
  els.noteCollapseWrap.style.display = shouldCollapseNote ? 'block' : 'none';
  els.noteInputWrap.style.display = shouldCollapseNote ? 'none' : 'block';

  // Upcoming 7 days as accessible <button> elements (Issue 10)
  const frag = document.createDocumentFragment();
  for (let i = 1; i <= 7; i++) {
    const d = addDaysYMD(today, i);
    const di = getDayInfo(d, state);
    const dName = AR_DAYS[getWeekdayIndex(d)];
    const statusLabel = di.type === 'work'
      ? (di.isSigned ? 'تم التوقيع' : 'يوم عمل')
      : (di.type === 'leave' ? 'إجازة' : 'خارج النوبة');
    const badgeClass = di.type === 'work'
      ? (di.isSigned ? 'b-signed' : 'b-work')
      : (di.type === 'leave' ? 'b-leave' : 'b-off');

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'up-item';
    btn.setAttribute('aria-label', `${dName} ${formatDMY(d)} — ${statusLabel}${di.note ? ` — ${di.note}` : ''}`);
    btn.addEventListener('click', () => openDayModal(d, btn));

    const leftDiv = document.createElement('div');
    const strong = document.createElement('strong');
    setDayAndDate(strong, dName, d, ' • ');
    const small = document.createElement('small');
    small.textContent = di.note || (di.isOverride ? 'تعديل يدوي' : 'وفق النمط الدوري');
    leftDiv.append(strong, small);

    const badge = document.createElement('span');
    badge.className = `badge ${badgeClass}`;
    badge.textContent = statusLabel;

    btn.append(leftDiv, badge);
    frag.appendChild(btn);
  }
  els.upcomingList.replaceChildren(frag);
}

// --- Quick Note Auto-Save & Flush (Issue 8 & 13) ---
function saveTodayNoteNow(val) {
  const today = getLogicalTodayYMD(state.settings.dayStartHour);
  const trimmed = String(val || '').trim().slice(0, LIMITS.NOTE_MAX_LEN);
  if (!state.overrides[today]) state.overrides[today] = {};
  state.overrides[today].note = trimmed;
  if (state.signed[today]) state.signed[today].note = trimmed;
  if (!state.overrides[today].type && !trimmed) delete state.overrides[today];
  persistState();
  dirtyViews.add('calendar');
  dirtyViews.add('log');

  // Immediately update leave-day subtitle if applicable
  const info = getDayInfo(today, state);
  if (info.type === 'leave') {
    const nextWork = findNextWorkDay(today, state);
    els.heroSub.textContent = trimmed
      ? `ملاحظة: ${trimmed}`
      : (nextWork
        ? `استرح اليوم، سنذكّرك في نوبتك القادمة يوم ${AR_DAYS[getWeekdayIndex(nextWork)]}.`
        : 'لا توجد نوبات قريبة في الجدول.');
  }
}

function flushTodayNote() {
  if (pendingNoteValue === null) return;
  clearTimeout(noteDebounceTimer);
  const val = pendingNoteValue;
  pendingNoteValue = null;
  saveTodayNoteNow(val);
}

function handleTodayNoteInput(val) {
  pendingNoteValue = val;
  clearTimeout(noteDebounceTimer);
  noteDebounceTimer = setTimeout(() => {
    pendingNoteValue = null;
    saveTodayNoteNow(val);
    els.noteSaveState.classList.add('visible');
    clearTimeout(noteSaveHideTimer);
    noteSaveHideTimer = setTimeout(() => els.noteSaveState.classList.remove('visible'), 1800);
  }, 400);
}

// --- Slider & Accessible 2-Tap Confirmation (Issues 5 & 10) ---
let dragging = false;
let startX = 0;
let maxTravel = 0;
let currentOffset = 0;
let wasReady = false;

function resetSliderUI() {
  currentOffset = 0;
  wasReady = false;
  els.sliderThumb.classList.remove('dragging');
  els.confirmSlider.classList.remove('ready');
  els.sliderThumb.style.right = '4px';
  els.sliderFill.style.width = '58px';
  els.sliderLabel.textContent = 'اسحب لليسار بعد التوقيع للتأكيد';
}

function startDrag(clientX) {
  dragging = true;
  startX = clientX;
  maxTravel = els.confirmSlider.clientWidth - els.sliderThumb.clientWidth - 8;
  els.sliderThumb.classList.add('dragging');
}

function moveDrag(clientX) {
  if (!dragging) return;
  const delta = startX - clientX;
  currentOffset = Math.max(0, Math.min(maxTravel, delta));
  els.sliderThumb.style.right = `${4 + currentOffset}px`;
  els.sliderFill.style.width = `${58 + currentOffset}px`;

  const isReady = maxTravel > 0 && currentOffset >= maxTravel * 0.78;
  els.confirmSlider.classList.toggle('ready', isReady);
  els.sliderLabel.textContent = isReady ? 'أفلت الآن للتأكيد' : 'اسحب لليسار بعد التوقيع للتأكيد';
  if (isReady && !wasReady && navigator.vibrate) {
    try { navigator.vibrate(15); } catch {}
  }
  wasReady = isReady;
}

function endDrag() {
  if (!dragging) return;
  dragging = false;
  els.sliderThumb.classList.remove('dragging');
  if (maxTravel > 0 && currentOffset >= maxTravel * 0.78) confirmTodaySigned();
  else resetSliderUI();
}

function disarmAltConfirm() {
  altConfirmArmed = false;
  clearTimeout(altConfirmTimer);
  els.btnAltConfirm.classList.remove('armed');
  els.btnAltConfirm.textContent = 'تأكيد بديل بنقرتين (لتسهيل الوصول)';
}

function handleAltConfirmClick() {
  if (!altConfirmArmed) {
    altConfirmArmed = true;
    els.btnAltConfirm.classList.add('armed');
    els.btnAltConfirm.textContent = 'اضغط مرة ثانية الآن للتأكيد النهائي';
    clearTimeout(altConfirmTimer);
    altConfirmTimer = setTimeout(disarmAltConfirm, 5000);
    return;
  }
  disarmAltConfirm();
  confirmTodaySigned();
}

function confirmTodaySigned() {
  flushTodayNote();
  const today = getLogicalTodayYMD(state.settings.dayStartHour);
  // Double-trigger guard (Issue 10)
  if (state.signed[today]) return;

  const note = els.todayNote.value.trim().slice(0, LIMITS.NOTE_MAX_LEN);
  state.signed[today] = { at: new Date().toISOString(), note };
  persistState();
  invalidateAndRender(['today', 'calendar', 'log']);

  showToast('تم تأكيد توقيعك لليوم', 'تراجع (10ث)', () => {
    delete state.signed[today];
    persistState();
    invalidateAndRender(['today', 'calendar', 'log']);
    showToast('تم التراجع عن التأكيد');
  }, 10000);
}

function unmarkTodaySigned() {
  const today = getLogicalTodayYMD(state.settings.dayStartHour);
  const prev = state.signed[today] ? { ...state.signed[today] } : null;
  if (!prev) return;
  delete state.signed[today];
  persistState();
  invalidateAndRender(['today', 'calendar', 'log']);

  showToast('تم إلغاء تأكيد اليوم', 'تراجع (10ث)', () => {
    state.signed[today] = prev;
    persistState();
    invalidateAndRender(['today', 'calendar', 'log']);
    showToast('تمت استعادة تأكيد اليوم');
  }, 10000);
}

// --- Render Calendar (Issues 10 & 13: <button> cells + note/override indicator dot) ---
function renderCalendar() {
  els.calMonthLabel.textContent = `${AR_MONTHS[viewMonth]} ${viewYear}`;
  const today = getLogicalTodayYMD(state.settings.dayStartHour);
  const firstYMD = `${viewYear}-${pad2(viewMonth + 1)}-01`;
  const offset = (getWeekdayIndex(firstYMD) + 1) % 7;
  const daysInMonth = new Date(Date.UTC(viewYear, viewMonth + 1, 0)).getUTCDate();

  const frag = document.createDocumentFragment();
  for (let i = 0; i < offset; i++) {
    const empty = document.createElement('div');
    empty.className = 'cal-cell empty';
    empty.setAttribute('aria-hidden', 'true');
    frag.appendChild(empty);
  }

  for (let day = 1; day <= daysInMonth; day++) {
    const ymd = `${viewYear}-${pad2(viewMonth + 1)}-${pad2(day)}`;
    const info = getDayInfo(ymd, state);
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'cal-cell';
    if (ymd === today) btn.classList.add('is-today');

    let icon = '·';
    let statusText = 'خارج النوبة';
    if (info.type === 'work') {
      btn.classList.add(info.isSigned ? 'type-signed' : 'type-work');
      icon = info.isSigned ? '✓' : '●';
      statusText = info.isSigned ? 'يوم عمل، تم التوقيع' : 'يوم عمل';
    } else if (info.type === 'leave') {
      btn.classList.add('type-leave');
      icon = '★';
      statusText = 'إجازة';
    }

    const dName = AR_DAYS[getWeekdayIndex(ymd)];
    btn.setAttribute('aria-label', `${dName} ${formatDMY(ymd)} — ${statusText}${info.note ? ` — ${info.note}` : ''}`);
    btn.append(createLtrSpan(String(day)));

    const dotSpan = document.createElement('span');
    dotSpan.className = 'cal-dot';
    dotSpan.setAttribute('aria-hidden', 'true');
    dotSpan.textContent = icon;
    btn.appendChild(dotSpan);

    if (info.note || info.isOverride) {
      const noteDot = document.createElement('span');
      noteDot.className = 'cal-note-dot';
      noteDot.setAttribute('aria-hidden', 'true');
      btn.appendChild(noteDot);
    }

    btn.addEventListener('click', () => openDayModal(ymd, btn));
    frag.appendChild(btn);
  }
  els.calGrid.replaceChildren(frag);
}

function changeMonth(delta) {
  viewMonth += delta;
  if (viewMonth < 0) { viewMonth = 11; viewYear--; }
  if (viewMonth > 11) { viewMonth = 0; viewYear++; }
  invalidateAndRender(['calendar', 'log']);
}

function jumpToCurrentMonth() {
  const cur = parseYMD(getLogicalTodayYMD(state.settings.dayStartHour));
  viewYear = cur.y;
  viewMonth = cur.m - 1;
  invalidateAndRender(['calendar', 'log']);
}

// --- Render Log ---
function renderLog() {
  const cur = parseYMD(getLogicalTodayYMD(state.settings.dayStartHour));
  const isCurrentMonth = viewYear === cur.y && viewMonth === cur.m - 1;
  els.logMonthLabel.textContent = `إحصائيات ${AR_MONTHS[viewMonth]} ${viewYear}`;
  els.btnBackCurrentMonth.style.display = isCurrentMonth ? 'none' : 'inline-flex';

  const daysInMonth = new Date(Date.UTC(viewYear, viewMonth + 1, 0)).getUTCDate();
  let workTotal = 0;
  let signedTotal = 0;

  for (let day = 1; day <= daysInMonth; day++) {
    const ymd = `${viewYear}-${pad2(viewMonth + 1)}-${pad2(day)}`;
    const info = getDayInfo(ymd, state);
    if (info.type === 'work') {
      workTotal++;
      if (info.isSigned) signedTotal++;
    }
  }

  els.statWork.textContent = String(workTotal);
  els.statSigned.textContent = String(signedTotal);
  els.statRate.textContent = workTotal ? `${Math.round((signedTotal / workTotal) * 100)}%` : '0%';

  const monthPrefix = `${viewYear}-${pad2(viewMonth + 1)}-`;
  const monthKeys = Object.keys(state.signed).filter((k) => k.startsWith(monthPrefix)).sort().reverse();
  els.logCountBadge.textContent = `${monthKeys.length} سجل`;

  if (!monthKeys.length) {
    const empty = document.createElement('div');
    empty.className = 'empty-state';
    const icon = createSvgUse('ico-check-box', 'icon-lg');
    icon.style.width = '34px';
    icon.style.height = '34px';
    icon.style.color = '#64748B';
    const p = document.createElement('p');
    p.textContent = `لا توجد توقيعات مسجّلة في ${AR_MONTHS[viewMonth]} ${viewYear} بعد.`;
    const goBtn = document.createElement('button');
    goBtn.type = 'button';
    goBtn.className = 'btn-mini accent';
    goBtn.textContent = 'الانتقال إلى اليوم';
    goBtn.addEventListener('click', () => switchView('today'));
    empty.append(icon, p, goBtn);
    els.logList.replaceChildren(empty);
    return;
  }

  const frag = document.createDocumentFragment();
  for (const ymd of monthKeys) {
    const rec = state.signed[ymd];
    const note = rec.note || (state.overrides[ymd] && state.overrides[ymd].note) || '';
    const timeStr = formatTimeUniform(rec.at);
    const dName = AR_DAYS[getWeekdayIndex(ymd)];

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'up-item';
    btn.setAttribute('aria-label', `${dName} ${formatDMY(ymd)} — تم التوقيع${timeStr ? ` الساعة ${timeStr}` : ''}`);
    btn.addEventListener('click', () => openDayModal(ymd, btn));

    const leftDiv = document.createElement('div');
    const strong = document.createElement('strong');
    setDayAndDate(strong, dName, ymd, ' • ');
    const small = document.createElement('small');
    small.appendChild(document.createTextNode(note || 'توقيع مؤكد'));
    if (timeStr) {
      small.append(document.createTextNode(' • '), createLtrSpan(timeStr));
    }
    leftDiv.append(strong, small);

    const badge = document.createElement('span');
    badge.className = 'badge b-signed';
    badge.textContent = 'تم التوقيع';

    btn.append(leftDiv, badge);
    frag.appendChild(btn);
  }
  els.logList.replaceChildren(frag);
}

// --- Settings & Dirty Form Guard (Issues 2, 7, 13) ---
function setSettingsDirty(dirty) {
  settingsDirty = dirty;
  els.settingsDirtyBadge.classList.toggle('show', dirty);
  els.btnSaveSettings.classList.toggle('has-dirty', dirty);
}

function clearSettingsError() {
  els.settingsError.textContent = '';
  els.settingsError.classList.remove('show');
  for (const inp of [els.cfgAnchor, els.cfgWorkDays, els.cfgOffDays, els.cfgSignStart, els.cfgSignEnd, els.cfgUrl]) {
    inp.classList.remove('input-invalid');
  }
}

function showSettingsError(msg, inputEl) {
  els.settingsError.textContent = msg;
  els.settingsError.classList.add('show');
  if (inputEl) {
    inputEl.classList.add('input-invalid');
    inputEl.focus();
  }
}

function renderSettings() {
  const s = state.settings;
  els.cfgAnchor.value = s.anchorDate;
  els.cfgWorkDays.value = String(s.workDays);
  els.cfgOffDays.value = String(s.offDays);
  els.cfgSignStart.value = s.signStart;
  els.cfgSignEnd.value = s.signEnd;
  els.cfgDayStartHour.value = String(s.dayStartHour);
  els.cfgUrl.value = s.portalUrl;
  clearSettingsError();
  setSettingsDirty(false);
}

function saveSettings(evt) {
  if (evt) evt.preventDefault();
  clearSettingsError();

  const anchor = els.cfgAnchor.value.trim();
  if (!isValidYMD(anchor)) {
    showSettingsError('الرجاء إدخال تاريخ مرجعي صحيح.', els.cfgAnchor);
    return false;
  }

  const workRaw = Number(els.cfgWorkDays.value);
  if (!Number.isInteger(workRaw) || workRaw < LIMITS.WORK_MIN || workRaw > LIMITS.WORK_MAX) {
    showSettingsError(`عدد أيام العمل يجب أن يكون رقماً صحيحاً بين ${LIMITS.WORK_MIN} و${LIMITS.WORK_MAX}.`, els.cfgWorkDays);
    return false;
  }

  const offRaw = Number(els.cfgOffDays.value);
  if (!Number.isInteger(offRaw) || offRaw < LIMITS.OFF_MIN || offRaw > LIMITS.OFF_MAX) {
    showSettingsError(`عدد أيام الراحة يجب أن يكون رقماً صحيحاً بين ${LIMITS.OFF_MIN} و${LIMITS.OFF_MAX}.`, els.cfgOffDays);
    return false;
  }

  const signStart = els.cfgSignStart.value.trim();
  if (!isValidHM(signStart)) {
    showSettingsError('وقت بداية التوقيع غير صالح.', els.cfgSignStart);
    return false;
  }

  const signEnd = els.cfgSignEnd.value.trim();
  if (!isValidHM(signEnd)) {
    showSettingsError('وقت نهاية التوقيع غير صالح.', els.cfgSignEnd);
    return false;
  }

  const dayStartHour = Number(els.cfgDayStartHour.value);
  if (!Number.isInteger(dayStartHour) || dayStartHour < LIMITS.DAY_START_MIN || dayStartHour > LIMITS.DAY_START_MAX) {
    showSettingsError('ساعة بداية اليوم الوظيفي غير صالحة.', els.cfgDayStartHour);
    return false;
  }

  const urlCheck = validatePortalUrl(els.cfgUrl.value);
  if (!urlCheck.valid) {
    showSettingsError(urlCheck.error, els.cfgUrl);
    return false;
  }

  const prev = state.settings;
  const scheduleChanged =
    prev.anchorDate !== anchor ||
    prev.workDays !== workRaw ||
    prev.offDays !== offRaw ||
    prev.signStart !== signStart ||
    prev.signEnd !== signEnd ||
    prev.dayStartHour !== dayStartHour;

  state.settings = {
    ...state.settings,
    anchorDate: anchor,
    workDays: workRaw,
    offDays: offRaw,
    signStart,
    signEnd,
    dayStartHour,
    portalUrl: urlCheck.url,
    configured: true
  };
  els.cfgUrl.value = urlCheck.url;
  setSettingsDirty(false);
  persistState();
  updateEnvBanners();
  invalidateAndRender(['today', 'calendar', 'log']);

  if (scheduleChanged) {
    showToast('تم حفظ الجدول — هل تريد تحديث منبّهات التقويم؟', 'تصدير .ics', () => {
      exportCalendar90();
    }, 8000);
  } else {
    showToast('تم حفظ الإعدادات بنجاح');
  }
  return true;
}

// --- Modal Focus Trap & Scroll Lock (Issue 10) ---
const FOCUSABLE_SEL = 'button:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';

function openModal(modalId, triggerEl = null) {
  const modal = document.getElementById(modalId);
  if (!modal) return;
  lastFocusedBeforeModal = triggerEl || document.activeElement;
  activeModalId = modalId;
  modal.classList.add('open');
  document.body.classList.add('modal-open');

  const focusables = modal.querySelectorAll(FOCUSABLE_SEL);
  if (focusables.length) focusables[0].focus();
}

function closeModal(modalId) {
  const targetId = modalId || activeModalId;
  if (!targetId) return;
  const modal = document.getElementById(targetId);
  if (modal) modal.classList.remove('open');
  if (targetId === 'dayModal') activeModalDate = null;
  if (targetId === 'importConfirmModal') pendingImportState = null;

  activeModalId = null;
  document.body.classList.remove('modal-open');
  if (lastFocusedBeforeModal && typeof lastFocusedBeforeModal.focus === 'function') {
    lastFocusedBeforeModal.focus();
  }
  lastFocusedBeforeModal = null;
}

function handleModalKeydown(e) {
  if (!activeModalId) return;
  if (e.key === 'Escape') {
    e.preventDefault();
    closeModal(activeModalId);
    return;
  }
  if (e.key === 'Tab') {
    const modal = document.getElementById(activeModalId);
    const focusables = Array.from(modal.querySelectorAll(FOCUSABLE_SEL))
      .filter((el) => el.offsetParent !== null);
    if (!focusables.length) return;
    const first = focusables[0];
    const last = focusables[focusables.length - 1];
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  }
}

function openDayModal(ymd, triggerEl) {
  activeModalDate = ymd;
  const info = getDayInfo(ymd, state);
  const ov = state.overrides[ymd] || {};
  setDayAndDate(els.modalDayTitle, AR_DAYS[getWeekdayIndex(ymd)], ymd, ' — ');
  els.modalType.value = ov.type || 'default';
  els.modalSwap.value = info.note || '';
  els.modalSigned.checked = info.isSigned;
  openModal('dayModal', triggerEl);
}

function saveDayModal() {
  if (!activeModalDate) return;
  const targetYmd = activeModalDate;
  const prevType = getDayInfo(targetYmd, state).type;
  const typeVal = els.modalType.value;
  const noteVal = els.modalSwap.value.trim().slice(0, LIMITS.NOTE_MAX_LEN);
  const isSigned = els.modalSigned.checked;

  if (typeVal === 'default' && !noteVal) {
    delete state.overrides[targetYmd];
  } else {
    state.overrides[targetYmd] = {};
    if (typeVal !== 'default') state.overrides[targetYmd].type = typeVal;
    if (noteVal) state.overrides[targetYmd].note = noteVal;
  }

  if (isSigned) {
    state.signed[targetYmd] = {
      at: (state.signed[targetYmd] && state.signed[targetYmd].at) || new Date().toISOString(),
      note: noteVal
    };
  } else {
    delete state.signed[targetYmd];
  }

  const newType = getDayInfo(targetYmd, state).type;
  persistState();
  closeModal('dayModal');
  invalidateAndRender(['today', 'calendar', 'log']);

  if (prevType === 'work' && newType !== 'work') {
    showToast('تم حفظ التعديل — هل تريد توليد ملف إلغاء للتقويم؟', 'إلغاء .ics', () => {
      exportSingleDay(targetYmd, true);
    }, 8000);
  } else if (prevType !== 'work' && newType === 'work') {
    showToast('تمت إضافة نوبة عمل — هل تريد إضافتها للتقويم؟', 'إضافة .ics', () => {
      exportSingleDay(targetYmd, false);
    }, 8000);
  } else {
    showToast('تم حفظ تعديل اليوم بنجاح');
  }
}

// --- ICS & JSON Delivery (Issues 1, 3, 9) ---
async function exportCalendar90() {
  const today = getLogicalTodayYMD(state.settings.dayStartHour);
  state.settings.icsSequence = (Number(state.settings.icsSequence) || 0) + 1;
  persistState();
  const seq = state.settings.icsSequence;
  const { ics, count } = generateCalendarICS(90, today, seq, state);
  const res = await deliverFile(`shifts_90d_seq${seq}.ics`, ics, 'text/calendar;charset=utf-8', {
    preferShare: isIOS && isStandalone,
    title: 'مناوبات وتوقيع الدوام'
  });
  if (res !== 'cancelled') {
    showToast(`تم تصدير ${count} يوم عمل للتقويم`);
  }
}

async function exportSingleDay(ymd, isCancel) {
  const target = ymd || activeModalDate;
  if (!target) return;
  state.settings.icsSequence = (Number(state.settings.icsSequence) || 0) + 1;
  persistState();
  const seq = state.settings.icsSequence;
  const ics = generateSingleDayICS(target, seq, isCancel, state);
  const res = await deliverFile(`${isCancel ? 'cancel' : 'shift'}_${target}.ics`, ics, 'text/calendar;charset=utf-8', {
    preferShare: isIOS && isStandalone,
    title: isCancel ? 'إلغاء نوبة عمل' : 'إضافة نوبة عمل'
  });
  if (res !== 'cancelled') {
    showToast(
      isCancel
        ? 'تم توليد ملف الإلغاء (إن لم يُحذف تلقائياً في تقويم iOS، احذفه يدوياً من التقويم)'
        : 'تم توليد ملف إضافة اليوم للتقويم'
    );
  }
}

async function exportBackupJSON() {
  flushTodayNote();
  const payload = JSON.stringify({ version: '5.0.0', exportedAt: new Date().toISOString(), data: state }, null, 2);
  const res = await deliverFile(
    `shift_backup_${getLogicalTodayYMD(state.settings.dayStartHour)}.json`,
    payload,
    'application/json;charset=utf-8',
    { preferShare: isIOS && isStandalone, title: 'نسخة احتياطية — مُنبّه النوبة' }
  );
  if (res !== 'cancelled') showToast('تم حفظ النسخة الاحتياطية');
}

function handleImportFileSelect(evt) {
  const file = evt.target.files && evt.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    try {
      const parsed = JSON.parse(String(reader.result || ''));
      const rawData = parsed && parsed.data ? parsed.data : parsed;
      const result = sanitizeStatePayload(rawData, { markConfigured: true });
      if (!result.valid) {
        showToast(result.error || 'ملف النسخة الاحتياطية غير صالح');
        return;
      }
      pendingImportState = result.state;
      const { signedCount, overridesCount, skippedEntries } = result.stats;
      const extra = skippedEntries > 0 ? ` (تم تجاهل ${skippedEntries} مدخل غير صالح)` : '';
      els.importConfirmDesc.textContent =
        `سيتم استبدال إعداداتك وجدولك الحالي ببيانات الملف (${signedCount} سجل توقيع و${overridesCount} تعديل يوم)${extra}. هل أنت متأكد من المتابعة؟`;
      openModal('importConfirmModal');
    } catch {
      showToast('ملف النسخة الاحتياطية تالف أو غير صالح');
    }
    evt.target.value = '';
  };
  reader.readAsText(file);
}

function confirmImportBackup() {
  if (!pendingImportState) return;
  state = pendingImportState;
  pendingImportState = null;
  persistState();
  closeModal('importConfirmModal');
  updateEnvBanners();
  invalidateAndRender(['today', 'calendar', 'log', 'settings']);
  showToast('تم استيراد بياناتك وجدولك بنجاح');
}

// --- Navigation (with Dirty Settings Check & Lazy Render) ---
function switchView(name) {
  if (activeView === 'today') flushTodayNote();

  const leavingUnsavedSettings = activeView === 'settings' && name !== 'settings' && settingsDirty;
  activeView = name;

  document.querySelectorAll('.view').forEach((v) => v.classList.toggle('active', v.id === `view-${name}`));
  document.querySelectorAll('.nav-btn').forEach((b) => b.classList.toggle('active', b.dataset.view === name));
  renderActiveViewIfDirty();

  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  window.scrollTo({ top: 0, behavior: reduceMotion ? 'auto' : 'smooth' });

  if (leavingUnsavedSettings) {
    showToast('لديك تعديلات غير محفوظة في الإعدادات', 'حفظ الآن', () => {
      if (!saveSettings()) switchView('settings');
    }, 6500);
  }
}

// --- Live Clock & Midnight Rollover Handler (Issues 5 & 8) ---
function tickLiveUpdates() {
  if (document.hidden) return;
  const currentToday = getLogicalTodayYMD(state.settings.dayStartHour);
  if (currentToday !== lastLogicalToday) {
    const prevParsed = parseYMD(lastLogicalToday);
    const curParsed = parseYMD(currentToday);
    const wasOnCurrentMonth = viewYear === prevParsed.y && viewMonth === prevParsed.m - 1;
    lastLogicalToday = currentToday;
    if (wasOnCurrentMonth) {
      viewYear = curParsed.y;
      viewMonth = curParsed.m - 1;
    }
    invalidateAndRender(['today', 'calendar', 'log']);
    return;
  }
  if (activeView === 'today') {
    updateLiveWindowOnly();
  }
}

// --- Bind All Events (Zero inline onclick) ---
function bindEvents() {
  // Navigation
  document.querySelectorAll('.nav-btn').forEach((btn) => {
    btn.addEventListener('click', () => switchView(btn.dataset.view));
  });
  document.getElementById('btnOpenFullCalendar').addEventListener('click', () => switchView('calendar'));

  // Banners
  document.getElementById('btnCloseLocalBanner').addEventListener('click', () => {
    els.localFileBanner.classList.remove('show');
  });
  document.getElementById('btnStartSetup').addEventListener('click', () => {
    switchView('settings');
    els.cfgAnchor.focus();
  });
  document.getElementById('btnMarkConfigured').addEventListener('click', () => {
    state.settings.configured = true;
    persistState();
    updateEnvBanners();
    showToast('تم اعتماد الجدول الحالي');
  });
  document.getElementById('btnDismissIosIso').addEventListener('click', () => dismissBanner('iosIso'));
  document.getElementById('btnBannerInstallGuide').addEventListener('click', (e) => openModal('installModal', e.currentTarget));
  document.getElementById('btnBannerExportJson').addEventListener('click', exportBackupJSON);
  document.getElementById('btnDismissInstallPrompt').addEventListener('click', () => dismissBanner('installPrompt'));

  // Native PWA Install
  async function triggerNativeInstall() {
    if (!deferredInstallPrompt) return;
    deferredInstallPrompt.prompt();
    const { outcome } = await deferredInstallPrompt.userChoice;
    deferredInstallPrompt = null;
    els.installPromptBanner.classList.remove('show');
    els.btnModalNativeInstall.style.display = 'none';
    closeModal('installModal');
    if (outcome === 'accepted') showToast('تم تثبيت التطبيق بنجاح');
  }
  document.getElementById('btnTriggerInstall').addEventListener('click', triggerNativeInstall);
  els.btnModalNativeInstall.addEventListener('click', triggerNativeInstall);
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredInstallPrompt = e;
    if (!isStandalone && !state.dismissedBanners.installPrompt) {
      els.installPromptBanner.classList.add('show');
    }
    els.btnModalNativeInstall.style.display = 'flex';
  });

  // Today Actions
  els.btnOpenPortal.addEventListener('click', () => {
    const check = validatePortalUrl(state.settings.portalUrl);
    if (!check.valid) {
      showToast('رابط البوابة غير صالح — يرجى تصحيحه من الإعدادات');
      return;
    }
    window.open(check.url, '_blank', 'noopener,noreferrer');
  });
  els.btnUndoToday.addEventListener('click', unmarkTodaySigned);
  document.getElementById('btnExpandNote').addEventListener('click', () => {
    els.noteCollapseWrap.style.display = 'none';
    els.noteInputWrap.style.display = 'block';
    els.todayNote.focus();
  });
  els.todayNote.addEventListener('input', (e) => handleTodayNoteInput(e.target.value));
  els.todayNote.addEventListener('blur', flushTodayNote);

  // Slider & Accessible Alternative
  els.sliderThumb.addEventListener('pointerdown', (e) => {
    els.sliderThumb.setPointerCapture(e.pointerId);
    startDrag(e.clientX);
  });
  els.sliderThumb.addEventListener('pointermove', (e) => moveDrag(e.clientX));
  els.sliderThumb.addEventListener('pointerup', endDrag);
  els.sliderThumb.addEventListener('pointercancel', endDrag);
  els.confirmSlider.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      confirmTodaySigned();
    }
  });
  els.btnAltConfirm.addEventListener('click', handleAltConfirmClick);

  // Calendar & Log Month Nav
  document.getElementById('btnCalPrev').addEventListener('click', () => changeMonth(-1));
  document.getElementById('btnCalNext').addEventListener('click', () => changeMonth(1));
  document.getElementById('btnLogPrev').addEventListener('click', () => changeMonth(-1));
  document.getElementById('btnLogNext').addEventListener('click', () => changeMonth(1));
  els.btnBackCurrentMonth.addEventListener('click', jumpToCurrentMonth);

  // Backup Import/Export
  document.getElementById('btnExportJson').addEventListener('click', exportBackupJSON);
  document.getElementById('btnImportJson').addEventListener('click', () => els.importFile.click());
  els.importFile.addEventListener('change', handleImportFileSelect);
  document.getElementById('btnConfirmImport').addEventListener('click', confirmImportBackup);

  // Settings
  els.settingsForm.addEventListener('submit', saveSettings);
  els.settingsForm.addEventListener('input', () => setSettingsDirty(true));
  els.settingsForm.addEventListener('change', () => setSettingsDirty(true));
  document.getElementById('btnExport90Ics').addEventListener('click', exportCalendar90);
  document.getElementById('btnCheckUpdates').addEventListener('click', checkForAppUpdates);
  document.getElementById('btnOpenInstallGuide').addEventListener('click', (e) => openModal('installModal', e.currentTarget));

  // Day Modal Actions (Issue 1 fixed: bound cleanly inside module scope!)
  document.getElementById('btnSaveDayModal').addEventListener('click', saveDayModal);
  document.getElementById('btnDayAddIcs').addEventListener('click', () => exportSingleDay(activeModalDate, false));
  document.getElementById('btnDayCancelIcs').addEventListener('click', () => exportSingleDay(activeModalDate, true));

  // Modal Close Handlers (Backdrop, Close Buttons, Escape/Tab)
  document.querySelectorAll('[data-close-modal]').forEach((btn) => {
    btn.addEventListener('click', () => closeModal(btn.dataset.closeModal));
  });
  [els.dayModal, els.importConfirmModal, els.installModal].forEach((modal) => {
    modal.addEventListener('click', (e) => {
      if (e.target === modal) closeModal(modal.id);
    });
  });
  document.addEventListener('keydown', handleModalKeydown);

  // Lifecycle & Connectivity
  window.addEventListener('online', updateOnlineStatus);
  window.addEventListener('offline', updateOnlineStatus);
  window.addEventListener('pagehide', flushTodayNote);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) flushTodayNote();
    else tickLiveUpdates();
  });
  setInterval(tickLiveUpdates, 30000);
}

// --- Bootstrap ---
bindEvents();
updateOnlineStatus();
updateEnvBanners();
initServiceWorker();
markAllViewsDirty();
renderActiveViewIfDirty();