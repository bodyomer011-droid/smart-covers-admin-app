const DEFAULT_API_URL = 'https://script.google.com/macros/s/AKfycbynJM8RO6XncCy3x9TWX1PxGAJ7CFzM9PpqaZWc9cgYvma14dl4f0uo723cKftUDl2z6A/exec';

const STORAGE_KEYS = {
  API_URL: 'COVERFLOW_API_URL',
  PIN: 'COVERFLOW_PIN',
  CACHE_STATE: 'COVERFLOW_STATE_CACHE',
  THEME: 'COVERFLOW_THEME',
  YEAR: 'COVERFLOW_GLOBAL_YEAR'
};

let API_URL = '';
let PIN = '';
let STATE = null;
let GLOBAL_YEAR = 'الفرقة الثالثة';
let activeTab = 'overviewTab';
let stuStatusFilter = 'all';
let logStatusFilter = 'all';
let activeModalStudentId = '';
let selectedRosterMap = {};
let selectedBatchCoursesMap = {};
let deferredInstallPrompt = null;

function esc(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;')
    .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function toEngDigits(s) {
  return String(s == null ? '' : s)
    .replace(/[٠-٩]/g, d => String(d.charCodeAt(0) - 1632))
    .replace(/[۰-۹]/g, d => String(d.charCodeAt(0) - 1776));
}

function normAr(s) {
  return toEngDigits(s)
    .trim().toLowerCase()
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    .replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي')
    .replace(/\s+/g, ' ');
}

function normYearLabel(y) {
  const n = normAr(y);
  if (!n) return '';
  if (n.indexOf('اولي') !== -1 || n.indexOf('اولى') !== -1 || n.indexOf('الاولي') !== -1 || n.indexOf('الاولى') !== -1 || n === '1' || n === 'الفرقة 1') return 'الفرقة الأولى';
  if (n.indexOf('ثانيه') !== -1 || n.indexOf('ثانية') !== -1 || n.indexOf('الثانيه') !== -1 || n.indexOf('الثانية') !== -1 || n === '2' || n === 'الفرقة 2') return 'الفرقة الثانية';
  if (n.indexOf('ثالثه') !== -1 || n.indexOf('ثالثة') !== -1 || n.indexOf('الثالثه') !== -1 || n.indexOf('الثالثة') !== -1 || n === '3' || n === 'الفرقة 3') return 'الفرقة الثالثة';
  if (n.indexOf('رابعه') !== -1 || n.indexOf('رابعة') !== -1 || n.indexOf('الرابعه') !== -1 || n.indexOf('الرابعة') !== -1 || n === '4' || n === 'الفرقة 4') return 'الفرقة الرابعة';
  return String(y || '').trim();
}

function showToast(msg, ok = true) {
  const box = document.getElementById('toastBox');
  box.textContent = msg;
  box.className = 'toast-box ' + (ok ? 'ok' : 'err');
  clearTimeout(window._toastTimer);
  window._toastTimer = setTimeout(() => box.classList.add('hidden'), 3400);
}

function setLoading(show, text = 'جاري المزامنة...') {
  const ov = document.getElementById('loadingOverlay');
  document.getElementById('loadingOverlayText').textContent = text;
  ov.classList.toggle('hidden', !show);
}

function showAuthError(msg) {
  const errBox = document.getElementById('authError');
  errBox.textContent = msg;
  errBox.classList.remove('hidden');
}

function hideAuthError() {
  const errBox = document.getElementById('authError');
  errBox.textContent = '';
  errBox.classList.add('hidden');
}

function applyTheme(theme) {
  document.documentElement.setAttribute('data-theme', theme);
  localStorage.setItem(STORAGE_KEYS.THEME, theme);
}

function switchTab(tabId) {
  activeTab = tabId;
  document.querySelectorAll('.tab-panel').forEach(p => p.classList.add('hidden'));
  const target = document.getElementById(tabId);
  if (target) target.classList.remove('hidden');

  document.querySelectorAll('.nav-item').forEach(btn => {
    const isAct = btn.dataset.tab === tabId;
    btn.classList.toggle('active', isAct);
    if (isAct && btn.dataset.title) {
      document.getElementById('pageHeading').textContent = btn.dataset.title;
    }
  });

  document.querySelectorAll('.mobile-nav-btn[data-mobile-nav]').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.mobileNav === tabId);
  });

  closeMobileSidebar();
  window.scrollTo({ top: 0, behavior: 'instant' });
}

function openMobileSidebar() {
  document.getElementById('portalSidebar').classList.add('mobile-open');
  document.getElementById('mobileSidebarBackdrop').classList.remove('hidden');
}

function closeMobileSidebar() {
  document.getElementById('portalSidebar').classList.remove('mobile-open');
  document.getElementById('mobileSidebarBackdrop').classList.add('hidden');
}

function setGlobalYear(yr) {
  GLOBAL_YEAR = yr;
  localStorage.setItem(STORAGE_KEYS.YEAR, yr);
  document.getElementById('breadcrumbYear').textContent = yr === 'ALL' ? 'كل الفرق الدراسية' : yr;
  document.querySelectorAll('[data-global-year]').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.globalYear === yr);
  });
  if (STATE) renderAll(STATE);
}

async function callBackend(action, payload = {}) {
  if (!API_URL) throw new Error('يرجى إدخال رابط السيرفر (/exec)');
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 25000);
  try {
    const res = await fetch(API_URL, {
      method: 'POST',
      redirect: 'follow',
      signal: controller.signal,
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({
        action: action,
        auth: { pin: PIN },
        payload: payload
      })
    });
    const rawText = await res.text();
    let json;
    try {
      json = JSON.parse(rawText);
    } catch (parseErr) {
      throw new Error('استجابة السيرفر غير صالحة (تأكد أن النشر Anyone و doPost مفعّلة).');
    }
    if (!res.ok || !json.ok) {
      throw new Error(json.error || 'فشل التحقق من السيرفر');
    }
    return json.data;
  } catch (err) {
    if (err.name === 'AbortError') {
      throw new Error('انتهت مهلة الاتصال بالسيرفر، أعد المحاولة.');
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

async function syncState(silent = false) {
  if (!API_URL || !PIN) return;
  if (!silent) setLoading(true, 'جاري مزامنة بيانات الشيت...');
  try {
    const state = await callBackend('verifyAndLoad', {});
    renderAll(state);
    if (!silent) showToast('تم تحديث البيانات بنجاح', true);
  } catch (err) {
    if (!silent) showToast(err.message, false);
  } finally {
    if (!silent) setLoading(false);
  }
}

function matchGlobalYear(rowYear) {
  if (GLOBAL_YEAR === 'ALL') return true;
  return normYearLabel(rowYear) === GLOBAL_YEAR;
}

function getYearFilteredLogs() {
  if (!STATE || !Array.isArray(STATE.recentLogs)) return [];
  return STATE.recentLogs.filter(r => matchGlobalYear(r.year));
}

function getYearFilteredStudents() {
  if (!STATE || !Array.isArray(STATE.students)) return [];
  return STATE.students.filter(s => matchGlobalYear(s.year));
}

function getYearFilteredRoster() {
  if (!STATE || !Array.isArray(STATE.roster)) return [];
  return STATE.roster.filter(s => matchGlobalYear(s.year));
}

function renderAll(state) {
  if (!state || !state.dashboard) return;
  STATE = state;
  try { localStorage.setItem(STORAGE_KEYS.CACHE_STATE, JSON.stringify(state)); } catch (e) {}

  const d = state.dashboard;
  const yrLogs = getYearFilteredLogs();
  const yrStudents = getYearFilteredStudents();

  const pendingCount = GLOBAL_YEAR === 'ALL' ? d.pending : yrLogs.filter(r => r.isPending).length;
  const sentCount = GLOBAL_YEAR === 'ALL' ? d.sentTotal : yrLogs.filter(r => r.isSent).length;
  const dupCount = GLOBAL_YEAR === 'ALL' ? d.cancelledTotal : yrLogs.filter(r => r.isCancelled || r.isDupCandidate).length;
  const failCount = GLOBAL_YEAR === 'ALL' ? d.failedTotal : yrLogs.filter(r => r.isFailed).length;

  document.getElementById('kpiPending').textContent = pendingCount;
  document.getElementById('kpiOverrideSub').textContent = 'تخطي محدد: ' + d.overrideCount;
  document.getElementById('kpiSentTotal').textContent = sentCount;
  document.getElementById('kpiSentTodaySub').textContent = 'أُرسل اليوم: ' + d.sentToday;
  document.getElementById('kpiQuota').textContent = d.quota;
  document.getElementById('quotaPill').textContent = '📮 ' + d.quota;
  document.getElementById('kpiTriggerSub').textContent = d.triggerActive ? 'التلقائي: مفعّل' : 'التلقائي: متوقف';
  document.getElementById('kpiDupFailed').textContent = dupCount + ' / ' + failCount;

  document.getElementById('activeYearCountTag').textContent =
    (GLOBAL_YEAR === 'ALL' ? 'الكل' : GLOBAL_YEAR) + ': ' + yrStudents.length + ' طالب';
  document.getElementById('navStudentsBadge').textContent = yrStudents.length;
  document.getElementById('navPendingBadge').textContent = pendingCount;

  const mobBadge = document.getElementById('mobileLogsBadge');
  if (pendingCount > 0) {
    mobBadge.textContent = pendingCount;
    mobBadge.classList.remove('hidden');
  } else {
    mobBadge.classList.add('hidden');
  }

  document.getElementById('systemStateBanner').textContent = d.stateText;
  const trigPill = document.getElementById('triggerStatusPill');
  trigPill.textContent = d.triggerActive ? '⏱️ التلقائي: مفعّل' : '⛔ التلقائي: متوقف';
  trigPill.className = 'pct-pill ' + (d.triggerActive ? 'pct-high' : 'pct-low');

  document.getElementById('btnOverrideRun').textContent = '🚀 إرسال المحدد (' + d.overrideCount + ')';
  const trigBtn = document.getElementById('btnTriggerToggle');
  trigBtn.textContent = d.triggerActive ? '⛔ إيقاف التشغيل كل 10 د' : '⏱️ تفعيل التشغيل كل 10 د';
  document.getElementById('sheetExternalLink').href = state.sheetUrl || '#';

  renderOverviewCourses();
  renderStudentsGrid();
  renderRosterPicker();
  renderCoursePicker();
  renderLogsTable();
  renderPrioritySelect();
  renderSettingsFields();

  if (activeModalStudentId) {
    openStudentModal(activeModalStudentId, true);
  }
}

function renderOverviewCourses() {
  const box = document.getElementById('overviewCoursesList');
  const yrLogs = getYearFilteredLogs();
  const map = {};
  yrLogs.forEach(r => {
    if (!r.isPending || !r.course) return;
    if (!map[r.course]) map[r.course] = { name: r.course, count: 0, nearest: '' };
    map[r.course].count++;
    if (r.deadline && (!map[r.course].nearest || r.deadline < map[r.course].nearest)) {
      map[r.course].nearest = r.deadline;
    }
  });

  const list = Object.values(map).sort((a, b) => b.count - a.count);
  document.getElementById('pendingCoursesCountBadge').textContent = list.length + ' مقرر';

  if (!list.length) {
    box.innerHTML = '<div class="py-6 text-center text-xs font-bold" style="color: #34d399;">لا توجد مقررات معلقة لهذه الفرقة 🎉</div>';
    return;
  }

  box.innerHTML = list.map(c =>
    '<div onclick="jumpPriority(\'' + esc(c.name).replace(/'/g, "\\'") + '\')" class="py-2.5 px-2 flex items-center justify-between gap-2 cursor-pointer rounded-lg transition-colors hover:bg-[var(--bg-hover)]">' +
      '<span class="text-xs font-bold">' + esc(c.name) + '</span>' +
      '<div class="flex items-center gap-1.5 shrink-0">' +
        (c.nearest ? '<span class="pct-pill" style="background:var(--bg-surface-2);color:var(--text-secondary);">📅 ' + esc(c.nearest) + '</span>' : '') +
        '<span class="pct-pill pct-mid num">' + c.count + ' طلب</span>' +
      '</div>' +
    '</div>'
  ).join('');
}

function jumpPriority(courseName) {
  switchTab('priorityTab');
  document.getElementById('prioCourseSelect').value = courseName;
}

async function runQuick(cmd, msg) {
  setLoading(true, msg);
  try {
    const res = await callBackend('quickRun', { cmd });
    if (res.state) renderAll(res.state);
    showToast(res.message || 'تم التنفيذ', true);
  } catch (err) {
    showToast(err.message, false);
  } finally {
    setLoading(false);
  }
}

function toggleTrigger() {
  const cmd = STATE && STATE.dashboard.triggerActive ? 'triggerOff' : 'triggerOn';
  runQuick(cmd, 'جاري تحديث المشغّل التلقائي...');
}

function renderStudentsGrid() {
  const grid = document.getElementById('studentsCardsGrid');
  if (!STATE) return;
  const q = document.getElementById('stuSearchInput').value.trim().toLowerCase();

  const list = getYearFilteredStudents().filter(s => {
    if (stuStatusFilter === 'pending' && s.pendingCount === 0) return false;
    if (stuStatusFilter === 'dup' && s.dupCount === 0) return false;
    if (stuStatusFilter === 'sent' && s.sentCount === 0) return false;
    if (q) {
      const hay = (s.name + ' ' + s.studentCode + ' ' + s.email + ' ' + s.dept).toLowerCase();
      if (hay.indexOf(q) === -1) return false;
    }
    return true;
  });

  if (!list.length) {
    grid.innerHTML = '<div class="portal-card p-8 text-center text-xs col-span-full" style="color: var(--text-muted);">لا يوجد طلاب مطابقون للفرقة أو الفلتر المحدد</div>';
    return;
  }

  grid.innerHTML = list.map(s =>
    '<div onclick="openStudentModal(\'' + esc(s.id).replace(/'/g, "\\'") + '\')" class="portal-card p-3.5 cursor-pointer transition-all hover:border-sky-500/50 space-y-2">' +
      '<div class="flex items-start justify-between gap-2">' +
        '<div class="min-w-0">' +
          '<h4 class="text-sm font-extrabold truncate">' + esc(s.name || 'بدون اسم') + '</h4>' +
          '<p class="text-[11px] mt-0.5 num" style="color: var(--text-secondary);">كود: <strong>' + esc(s.studentCode || '—') + '</strong> • ' + esc(s.year || '—') + '</p>' +
        '</div>' +
        '<span class="pct-pill num" style="background:rgba(56,189,248,0.14);color:#38bdf8;">' + s.totalCount + ' طلب</span>' +
      '</div>' +
      '<div class="flex flex-wrap gap-1.5">' +
        (s.pendingCount ? '<span class="pct-pill pct-mid num">⏳ ' + s.pendingCount + ' معلق</span>' : '') +
        (s.sentCount ? '<span class="pct-pill pct-high num">✅ ' + s.sentCount + ' منجز</span>' : '') +
        (s.dupCount ? '<span class="pct-pill pct-low num">🚫 ' + s.dupCount + ' مكرر</span>' : '') +
      '</div>' +
    '</div>'
  ).join('');
}

function openStudentModal(stuId, silentRefresh = false) {
  if (!STATE) return;
  const stu = (STATE.students || []).find(s => s.id === stuId);
  if (!stu) return;
  activeModalStudentId = stuId;

  document.getElementById('modalStuName').textContent = stu.name || 'بدون اسم';
  document.getElementById('modalStuMeta').textContent =
    'كود: ' + (stu.studentCode || '—') + ' • كشف: ' + (stu.listNumber || '—') + ' • ' + (stu.year || '—');
  if (!silentRefresh) {
    document.getElementById('modalStuEmail').value = stu.email || '';
    document.getElementById('modalStuLinksResult').classList.add('hidden');
  }

  document.getElementById('modalStuCoursesList').innerHTML = (stu.items || []).map(it => {
    const chk = !it.isCancelled && !it.isDupCandidate && (stu.pendingCount > 0 ? !it.isSent : true);
    return '<label class="flex items-start gap-2.5 p-2.5 rounded-xl cursor-pointer" style="background:var(--bg-surface-2);border:1px solid var(--border-subtle);">' +
      '<input type="checkbox" class="modal-stu-cb mt-0.5 accent-sky-500" value="' + it.rowNum + '" ' + (chk ? 'checked' : '') + ' onchange="updateModalStuPlan()" />' +
      '<div class="flex-1 min-w-0">' +
        '<div class="flex items-center justify-between gap-2">' +
          '<span class="text-xs font-extrabold truncate">' + esc(it.course) + ' <small style="color:var(--text-muted);">#' + it.rowNum + '</small></span>' +
          (it.hasPdf ? '<a href="' + esc(it.pdfLink) + '" target="_blank" class="pct-pill pct-high" onclick="event.stopPropagation()">PDF</a>' : '') +
        '</div>' +
        '<div class="text-[11px] mt-0.5" style="color:var(--text-secondary);">' + esc(it.status) + '</div>' +
        (it.isDupCandidate ? '<div class="text-[10.5px] font-bold mt-0.5" style="color:#fbbf24;">⚠️ ' + esc(it.dupReason) + '</div>' : '') +
      '</div>' +
    '</label>';
  }).join('');

  updateModalStuPlan();
  document.getElementById('studentDetailModal').classList.remove('hidden');
}

function closeStudentModal() {
  activeModalStudentId = '';
  document.getElementById('studentDetailModal').classList.add('hidden');
}

function modalSelectCourses(mode) {
  document.querySelectorAll('.modal-stu-cb').forEach(cb => {
    if (mode === 'all') cb.checked = true;
    else if (mode === 'none') cb.checked = false;
    else if (mode === 'pending') {
      cb.checked = cb.closest('label').textContent.indexOf('في الانتظار') !== -1;
    }
  });
  updateModalStuPlan();
}

function updateModalStuPlan() {
  const n = document.querySelectorAll('.modal-stu-cb:checked').length;
  document.getElementById('modalStuSelCount').textContent = n + ' مقرر';
  const perDay = Math.max(1, (STATE && STATE.settings && STATE.settings.perDay) || 1);
  const days = n ? Math.ceil(n / perDay) : 0;
  document.getElementById('modalStuPlanText').textContent = n ? ('1 إيميل مجمّع أو ' + days + ' يوم') : '—';
}

async function execStudentModalAction(type) {
  if (!activeModalStudentId) return;
  const rowNums = Array.from(document.querySelectorAll('.modal-stu-cb:checked')).map(cb => Number(cb.value));
  if (!rowNums.length) { showToast('حدد مقرراً واحداً على الأقل', false); return; }
  const email = document.getElementById('modalStuEmail').value.trim();

  setLoading(true, 'جاري تنفيذ الإجراء...');
  try {
    const res = await callBackend('studentAction', {
      type,
      data: {
        studentId: activeModalStudentId,
        rowNums,
        email,
        updateEmail: Boolean(email),
        markDone: type === 'prepareLinks',
        sendFirstNow: type === 'scheduleQueue'
      }
    });
    if (res.state) renderAll(res.state);
    showToast(res.message || 'تم التنفيذ', res.ok !== false);

    if (type === 'prepareLinks' && Array.isArray(res.items)) {
      const links = res.items.filter(x => x.success).map(x => x.course + '\n' + x.pdfUrl).join('\n\n');
      if (links) {
        document.getElementById('modalStuLinksArea').value = links;
        document.getElementById('modalStuLinksResult').classList.remove('hidden');
      }
    }
  } catch (err) {
    showToast(err.message, false);
  } finally {
    setLoading(false);
  }
}

function copyModalStuLinks() {
  const val = document.getElementById('modalStuLinksArea').value;
  if (!val) return;
  navigator.clipboard.writeText(val).then(() => showToast('تم نسخ الروابط', true));
}

function getFilteredRosterForPicker() {
  const q = document.getElementById('batchStuSearch').value.trim().toLowerCase();
  return getYearFilteredRoster().filter(s => {
    if (!q) return true;
    const hay = (s.name + ' ' + s.studentCode + ' ' + s.listNumber + ' ' + s.dept).toLowerCase();
    return hay.indexOf(q) !== -1;
  });
}

function renderRosterPicker() {
  const box = document.getElementById('rosterPickerList');
  if (!STATE) return;
  const list = getFilteredRosterForPicker();
  if (!list.length) {
    box.innerHTML = '<div class="py-6 text-center text-xs" style="color:var(--text-muted);">لا توجد أسماء مطابقة في «كشف الطلاب» لهذه الفرقة</div>';
    updateBatchCounter();
    return;
  }

  box.innerHTML = list.map(s => {
    const chk = Boolean(selectedRosterMap[s.id]);
    return '<label class="flex items-center gap-2.5 p-2.5 rounded-xl cursor-pointer" style="background:var(--bg-surface-2);border:1px solid var(--border-subtle);">' +
      '<input type="checkbox" class="accent-sky-500" ' + (chk ? 'checked' : '') + ' onchange="toggleRosterOne(\'' + esc(s.id).replace(/'/g, "\\'") + '\', this.checked)" />' +
      '<div class="flex-1 min-w-0">' +
        '<div class="text-xs font-extrabold truncate">' + esc(s.name || 'بدون اسم') + ' <span class="num" style="color:var(--text-muted);">#' + esc(s.studentCode || '—') + '</span></div>' +
        '<div class="text-[11px]" style="color:var(--text-secondary);">' + esc(s.year || '—') + (s.listNumber ? ' • كشف: ' + esc(s.listNumber) : '') + '</div>' +
      '</div>' +
    '</label>';
  }).join('');
  updateBatchCounter();
}

function toggleRosterOne(id, checked) {
  if (checked) selectedRosterMap[id] = true;
  else delete selectedRosterMap[id];
  updateBatchCounter();
}

function toggleRosterAll(all) {
  getFilteredRosterForPicker().forEach(s => {
    if (all) selectedRosterMap[s.id] = true;
    else delete selectedRosterMap[s.id];
  });
  renderRosterPicker();
}

function getCoursesForActiveYear() {
  if (!STATE) return [];
  if (GLOBAL_YEAR !== 'ALL') {
    const seen = {};
    const list = [];
    getYearFilteredLogs().forEach(r => {
      if (r.course && !seen[r.course]) { seen[r.course] = true; list.push(r.course); }
    });
    if (list.length) return list;
  }
  return Array.isArray(STATE.allCourses) ? STATE.allCourses : [];
}

function renderCoursePicker() {
  const box = document.getElementById('coursePickerList');
  if (!STATE) return;
  const q = document.getElementById('batchCourseSearch').value.trim().toLowerCase();
  const courses = getCoursesForActiveYear().filter(c => !q || c.toLowerCase().indexOf(q) !== -1);

  if (!courses.length) {
    box.innerHTML = '<div class="py-6 text-center text-xs" style="color:var(--text-muted);">لا توجد مقررات مطابقة</div>';
    updateBatchCounter();
    return;
  }

  box.innerHTML = courses.map(c => {
    const chk = Boolean(selectedBatchCoursesMap[c]);
    return '<label class="flex items-center gap-2.5 p-2.5 rounded-xl cursor-pointer" style="background:var(--bg-surface-2);border:1px solid var(--border-subtle);">' +
      '<input type="checkbox" class="accent-sky-500" ' + (chk ? 'checked' : '') + ' onchange="toggleCourseOne(\'' + esc(c).replace(/'/g, "\\'") + '\', this.checked)" />' +
      '<span class="text-xs font-bold flex-1">' + esc(c) + '</span>' +
    '</label>';
  }).join('');
  updateBatchCounter();
}

function toggleCourseOne(c, checked) {
  if (checked) selectedBatchCoursesMap[c] = true;
  else delete selectedBatchCoursesMap[c];
  updateBatchCounter();
}

function toggleCoursesAll(all) {
  const q = document.getElementById('batchCourseSearch').value.trim().toLowerCase();
  getCoursesForActiveYear().filter(c => !q || c.toLowerCase().indexOf(q) !== -1).forEach(c => {
    if (all) selectedBatchCoursesMap[c] = true;
    else delete selectedBatchCoursesMap[c];
  });
  renderCoursePicker();
}

function updateBatchCounter() {
  const sN = Object.keys(selectedRosterMap).length;
  const cN = Object.keys(selectedBatchCoursesMap).length;
  document.getElementById('batchSummaryCounter').textContent =
    'المحدد: ' + sN + ' طالب × ' + cN + ' مقرر = ' + (sN * cN) + ' غلاف';
}

async function generateBatchNow() {
  if (!STATE) return;
  const chosenStudents = (STATE.roster || []).filter(s => selectedRosterMap[s.id]);
  const chosenCourses = Object.keys(selectedBatchCoursesMap);
  const model = document.getElementById('batchModelSelect').value;
  const saveToLogs = document.getElementById('batchSaveLogsCheck').checked;

  if (!chosenStudents.length) { showToast('اختر طالباً واحداً على الأقل من الكشف', false); return; }
  if (!chosenCourses.length) { showToast('اختر مقرراً واحداً على الأقل', false); return; }

  setLoading(true, 'جاري إنشاء الأغلفة واستخراج الروابط (' + (chosenStudents.length * chosenCourses.length) + ')...');
  try {
    const res = await callBackend('generateRosterBatch', {
      data: { students: chosenStudents, courses: chosenCourses, model, saveToLogs }
    });
    if (res.state) renderAll(res.state);
    showToast(res.message || 'تم التوليد بنجاح', res.ok !== false);

    const okItems = (res.items || []).filter(x => x.success);
    const lines = [];
    okItems.forEach((it, idx) => {
      lines.push((idx + 1) + ' - ' + it.studentName + ' | ' + it.course);
      lines.push(it.pdfUrl);
      lines.push('');
    });
    const fullText = lines.join('\n').trim();
    document.getElementById('batchOutputTextarea').value = fullText;
    document.getElementById('batchWhatsappLink').href = 'https://wa.me/?text=' + encodeURIComponent(fullText);
    document.getElementById('batchOutputItems').innerHTML = okItems.map(it =>
      '<div class="flex items-center justify-between gap-2 p-2 rounded-lg text-xs" style="background:var(--bg-surface-2);">' +
        '<div><strong>' + esc(it.studentName) + '</strong> — <span>' + esc(it.course) + '</span></div>' +
        '<a href="' + esc(it.pdfUrl) + '" target="_blank" class="pct-pill pct-high">فتح PDF</a>' +
      '</div>'
    ).join('');
    document.getElementById('batchResultCard').classList.remove('hidden');
  } catch (err) {
    showToast(err.message, false);
  } finally {
    setLoading(false);
  }
}

function copyBatchLinks() {
  const val = document.getElementById('batchOutputTextarea').value;
  if (!val) return;
  navigator.clipboard.writeText(val).then(() => showToast('تم نسخ الروابط بالأسماء', true));
}

function renderLogsTable() {
  const tbody = document.getElementById('logsTableBody');
  if (!STATE) return;
  const q = document.getElementById('logSearchInput').value.trim().toLowerCase();

  const rows = getYearFilteredLogs().filter(r => {
    if (logStatusFilter === 'pending' && !r.isPending) return false;
    if (logStatusFilter === 'sent' && !r.isSent) return false;
    if (logStatusFilter === 'failed' && !r.isFailed) return false;
    if (logStatusFilter === 'cancelled' && !r.isCancelled) return false;
    if (q) {
      const hay = (r.rowNum + ' ' + r.name + ' ' + r.course + ' ' + r.rawEmail + ' ' + r.studentCode).toLowerCase();
      if (hay.indexOf(q) === -1) return false;
    }
    return true;
  }).slice(0, 80);

  if (!rows.length) {
    tbody.innerHTML = '<tr><td colspan="5" class="text-center py-8 text-xs" style="color:var(--text-muted);">لا توجد سجلات مطابقة</td></tr>';
    return;
  }

  tbody.innerHTML = rows.map(r => {
    const pillCls = r.isSent ? 'pct-high' : r.isFailed ? 'pct-low' : r.isCancelled ? '' : 'pct-mid';
    return '<tr>' +
      '<td class="font-bold num">#' + r.rowNum + '</td>' +
      '<td><div class="font-bold">' + esc(r.name || '—') + '</div><div class="text-[11px]" style="color:var(--text-muted);">' + esc(r.year || '') + '</div></td>' +
      '<td class="font-bold">' + esc(r.course) + '</td>' +
      '<td><span class="pct-pill ' + pillCls + '">' + esc(r.status) + '</span></td>' +
      '<td><div class="flex items-center gap-1.5">' +
        (r.email ? '<button type="button" class="btn-surface btn-compact" onclick="doRowAction(' + r.rowNum + ',\'sendNow\')">⚡ إرسال</button>' : '') +
        (r.hasPdf ? '<a href="' + esc(r.pdfLink) + '" target="_blank" class="btn-success-subtle btn-compact">PDF</a>' : '<button type="button" class="btn-surface btn-compact" onclick="doRowAction(' + r.rowNum + ',\'makePdf\')">🔗 PDF</button>') +
        (!r.isCancelled && !r.isSent ? '<button type="button" class="btn-danger-subtle btn-compact" onclick="doRowAction(' + r.rowNum + ',\'cancelRow\')">🚫</button>' : '') +
      '</div></td>' +
    '</tr>';
  }).join('');
}

async function doRowAction(rowNum, type) {
  setLoading(true, 'جاري تنفيذ إجراء الصف #' + rowNum + '...');
  try {
    const res = await callBackend('rowAction', { type, data: { rowNum } });
    if (res.state) renderAll(res.state);
    showToast(res.message || 'تم التنفيذ', true);
  } catch (err) {
    showToast(err.message, false);
  } finally {
    setLoading(false);
  }
}

function renderPrioritySelect() {
  const sel = document.getElementById('prioCourseSelect');
  const map = {};
  getYearFilteredLogs().forEach(r => {
    if (r.isPending && r.course) map[r.course] = (map[r.course] || 0) + 1;
  });
  const list = Object.keys(map);
  if (!list.length) {
    sel.innerHTML = '<option value="">لا توجد مقررات معلقة</option>';
    return;
  }
  sel.innerHTML = list.map(c => '<option value="' + esc(c) + '">' + esc(c) + ' (' + map[c] + ' طلب)</option>').join('');
}

async function submitPriority() {
  const course = document.getElementById('prioCourseSelect').value;
  const dateStr = document.getElementById('prioDateInput').value;
  const sendNow = document.getElementById('prioOverrideCheck').checked;
  const executeNow = document.getElementById('prioExecNowCheck').checked;
  if (!course) { showToast('اختر مقرراً أولاً', false); return; }

  setLoading(true, 'جاري تحديث الأولوية...');
  try {
    const res = await callBackend('applyPriority', { data: { course, dateStr, sendNow, executeNow } });
    if (res.state) renderAll(res.state);
    showToast(res.message || 'تم التطبيق', true);
  } catch (err) {
    showToast(err.message, false);
  } finally {
    setLoading(false);
  }
}

function renderSettingsFields() {
  const s = STATE.settings;
  const m = STATE.optionsMeta;
  const fields = [
    { k: 'mode', l: '🚦 وضع النظام', opts: m.modes },
    { k: 'intake', l: '📥 استقبال الطلبات', opts: m.intakes },
    { k: 'dup', l: '🔁 معالجة المكرر', opts: m.dups },
    { k: 'perDay', l: '📬 الحد اليومي لكل طالب', num: true },
    { k: 'reserve', l: '🛟 احتياطي الحصة', num: true },
    { k: 'urgentDays', l: '🚨 الموعد العاجل (أيام)', num: true }
  ];

  document.getElementById('settingsFieldsGrid').innerHTML = fields.map(f => {
    if (f.opts) {
      return '<div><label class="block section-kicker mb-1">' + f.l + '</label>' +
        '<select id="set_' + f.k + '" class="w-full px-3 py-2 text-xs font-bold portal-input">' +
        f.opts.map(o => '<option value="' + esc(o) + '"' + (s[f.k] === o ? ' selected' : '') + '>' + esc(o) + '</option>').join('') +
        '</select></div>';
    }
    return '<div><label class="block section-kicker mb-1">' + f.l + '</label>' +
      '<input id="set_' + f.k + '" type="number" value="' + esc(s[f.k]) + '" class="w-full px-3 py-2 text-xs font-bold portal-input num" /></div>';
  }).join('');
}

async function saveSettings() {
  const keys = ['mode', 'intake', 'dup', 'perDay', 'reserve', 'urgentDays'];
  const settings = {};
  keys.forEach(k => {
    const el = document.getElementById('set_' + k);
    if (el) settings[k] = el.value;
  });

  setLoading(true, 'جاري حفظ الإعدادات...');
  try {
    const res = await callBackend('saveSettings', { settings });
    if (res.state) renderAll(res.state);
    showToast(res.message || 'تم الحفظ', true);
  } catch (err) {
    showToast(err.message, false);
  } finally {
    setLoading(false);
  }
}

async function changePin() {
  const newPin = toEngDigits(document.getElementById('newPinInput').value).trim();
  if (newPin.length < 4) { showToast('الرمز يجب أن يكون 4 خانات على الأقل', false); return; }
  setLoading(true, 'جاري تحديث الرمز...');
  try {
    const res = await callBackend('changePin', { newPin });
    PIN = res.newPin || newPin;
    localStorage.setItem(STORAGE_KEYS.PIN, PIN);
    document.getElementById('newPinInput').value = '';
    showToast(res.message || 'تم تحديث الرمز', true);
  } catch (err) {
    showToast(err.message, false);
  } finally {
    setLoading(false);
  }
}

function openInstallModal() {
  document.getElementById('nativeInstallTriggerBtn').classList.toggle('hidden', !deferredInstallPrompt);
  document.getElementById('installAppModal').classList.remove('hidden');
}

window.addEventListener('beforeinstallprompt', e => {
  e.preventDefault();
  deferredInstallPrompt = e;
  document.getElementById('installStrip').classList.remove('hidden');
});

document.addEventListener('DOMContentLoaded', () => {
  applyTheme(localStorage.getItem(STORAGE_KEYS.THEME) || 'dark');
  document.getElementById('themeToggleBtn').addEventListener('click', () => {
    applyTheme(document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark');
  });

  setGlobalYear(localStorage.getItem(STORAGE_KEYS.YEAR) || 'الفرقة الثالثة');
  document.querySelectorAll('[data-global-year]').forEach(btn => {
    btn.addEventListener('click', () => setGlobalYear(btn.dataset.globalYear));
  });

  document.querySelectorAll('.nav-item').forEach(btn => {
    btn.addEventListener('click', () => switchTab(btn.dataset.tab));
  });
  document.querySelectorAll('.mobile-nav-btn[data-mobile-nav]').forEach(btn => {
    btn.addEventListener('click', () => switchTab(btn.dataset.mobileNav));
  });

  document.getElementById('openMobileSidebarBtn').addEventListener('click', openMobileSidebar);
  document.getElementById('mobileNavMoreBtn').addEventListener('click', openMobileSidebar);
  document.getElementById('closeMobileSidebarBtn').addEventListener('click', closeMobileSidebar);
  document.getElementById('mobileSidebarBackdrop').addEventListener('click', closeMobileSidebar);

  document.getElementById('kpiDupCard').addEventListener('click', () => {
    stuStatusFilter = 'dup';
    document.querySelectorAll('#stuStatusChips .shift-btn').forEach(b => b.classList.toggle('active', b.dataset.stuFilter === 'dup'));
    switchTab('studentsTab');
    renderStudentsGrid();
  });

  document.querySelectorAll('#stuStatusChips .shift-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      stuStatusFilter = btn.dataset.stuFilter;
      document.querySelectorAll('#stuStatusChips .shift-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      renderStudentsGrid();
    });
  });
  document.getElementById('stuSearchInput').addEventListener('input', renderStudentsGrid);

  document.querySelectorAll('#logStatusChips .shift-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      logStatusFilter = btn.dataset.logFilter;
      document.querySelectorAll('#logStatusChips .shift-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      renderLogsTable();
    });
  });
  document.getElementById('logSearchInput').addEventListener('input', renderLogsTable);

  document.getElementById('batchStuSearch').addEventListener('input', renderRosterPicker);
  document.getElementById('batchCourseSearch').addEventListener('input', renderCoursePicker);

  document.getElementById('closeStuModalBtn').addEventListener('click', closeStudentModal);
  document.getElementById('studentDetailModal').addEventListener('click', e => {
    if (e.target.id === 'studentDetailModal') closeStudentModal();
  });

  document.getElementById('installAppBtn').addEventListener('click', openInstallModal);
  document.getElementById('installStripBtn').addEventListener('click', openInstallModal);
  document.getElementById('closeInstallModalBtn').addEventListener('click', () => document.getElementById('installAppModal').classList.add('hidden'));
  document.getElementById('doneInstallModalBtn').addEventListener('click', () => document.getElementById('installAppModal').classList.add('hidden'));
  document.getElementById('nativeInstallTriggerBtn').addEventListener('click', async () => {
    if (!deferredInstallPrompt) return;
    deferredInstallPrompt.prompt();
    await deferredInstallPrompt.userChoice;
    deferredInstallPrompt = null;
    document.getElementById('installAppModal').classList.add('hidden');
  });

  document.getElementById('refreshBtn').addEventListener('click', () => syncState(false));
  document.getElementById('lockAppBtn').addEventListener('click', () => {
    PIN = '';
    localStorage.removeItem(STORAGE_KEYS.PIN);
    document.getElementById('pinInput').value = '';
    document.getElementById('appView').classList.add('hidden');
    document.getElementById('authView').classList.remove('hidden');
  });

  const savedUrl = localStorage.getItem(STORAGE_KEYS.API_URL) || DEFAULT_API_URL;
  const savedPin = toEngDigits(localStorage.getItem(STORAGE_KEYS.PIN) || '').trim();
  document.getElementById('apiUrlInput').value = savedUrl;

  document.getElementById('authForm').addEventListener('submit', async e => {
    e.preventDefault();
    hideAuthError();

    const url = document.getElementById('apiUrlInput').value.trim();
    const pin = toEngDigits(document.getElementById('pinInput').value).trim();

    if (!url || url.indexOf('http') !== 0) {
      showAuthError('يرجى إدخال رابط Apps Script صحيح ينتهي بـ /exec.');
      return;
    }
    if (!pin) {
      showAuthError('يرجى إدخال رمز الدخول السري (PIN).');
      return;
    }

    API_URL = url;
    PIN = pin;
    setLoading(true, 'جاري التحقق ومزامنة الشيت...');

    try {
      const state = await callBackend('verifyAndLoad', {});
      localStorage.setItem(STORAGE_KEYS.API_URL, API_URL);
      localStorage.setItem(STORAGE_KEYS.PIN, PIN);
      document.getElementById('authView').classList.add('hidden');
      document.getElementById('appView').classList.remove('hidden');
      renderAll(state);
      showToast('تم الدخول ومزامنة البيانات', true);
    } catch (err) {
      showAuthError('❌ ' + (err.message || 'تعذر تسجيل الدخول'));
    } finally {
      setLoading(false);
    }
  });

  if (savedUrl && savedPin) {
    API_URL = savedUrl;
    PIN = savedPin;
    document.getElementById('authView').classList.add('hidden');
    document.getElementById('appView').classList.remove('hidden');
    try {
      const cached = localStorage.getItem(STORAGE_KEYS.CACHE_STATE);
      if (cached) renderAll(JSON.parse(cached));
    } catch (e) {}
    syncState(true);
  }

  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  }
});
