const DEFAULT_API_URL = 'https://script.google.com/macros/s/AKfycbynJM8RO6XncCy3x9TWX1PxGAJ7CFzM9PpqaZWc9cgYvma14dl4f0uo723cKftUDl2z6A/exec';

const STORAGE_KEYS = {
  API_URL: 'COVERFLOW_API_URL',
  PIN: 'COVERFLOW_PIN',
  CACHE_STATE: 'COVERFLOW_STATE_CACHE'
};

let API_URL = '';
let PIN = '';
let STATE = null;
let selectedStuId = '';
let stuFilter = 'all';
let logFilter = 'all';
let deferredInstallPrompt = null;
let selectedRosterMap = {};
let selectedBatchCoursesMap = {};

function esc(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;')
    .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function normAr(s) {
  return String(s == null ? '' : s)
    .replace(/[٠-٩]/g, d => String(d.charCodeAt(0) - 1632))
    .replace(/[۰-۹]/g, d => String(d.charCodeAt(0) - 1776))
    .trim()
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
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

function toast(msg, isOk) {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.className = 'toast show ' + (isOk === false ? 'err' : 'ok');
  setTimeout(() => el.classList.remove('show'), 3200);
}

function setLoading(show, text) {
  const el = document.getElementById('loading');
  document.getElementById('loadingText').textContent = text || 'جاري المزامنة...';
  el.classList.toggle('show', Boolean(show));
}

function updateNetBadge() {
  const b = document.getElementById('netBadge');
  const online = navigator.onLine;
  b.textContent = online ? 'متصل' : 'أوفلاين';
  b.classList.toggle('offline', !online);
}

window.addEventListener('online', () => { updateNetBadge(); if (API_URL && PIN) syncState(true); });
window.addEventListener('offline', updateNetBadge);

window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  deferredInstallPrompt = e;
  document.getElementById('installStrip').classList.add('show');
});

window.addEventListener('appinstalled', () => {
  deferredInstallPrompt = null;
  document.getElementById('installStrip').classList.remove('show');
  closeInstallModal();
  toast('تم تثبيت التطبيق على جهازك بنجاح', true);
});

function openInstallModal() {
  const isIos = /iphone|ipad|ipod/i.test(navigator.userAgent);
  const guide = document.getElementById('installGuideText');
  const btn = document.getElementById('confirmInstallBtn');

  if (deferredInstallPrompt) {
    guide.textContent = 'اضغط "تثبيت الآن" لإضافة CoverFlow كتطبيق مستقل على الشاشة الرئيسية.';
    btn.style.display = 'inline-flex';
  } else if (isIos) {
    guide.textContent = 'على Safari في iPhone: اضغط زر المشاركة (⬆️) في الأسفل ثم اختر "إضافة إلى الصفحة الرئيسية / Add to Home Screen".';
    btn.style.display = 'none';
  } else {
    guide.textContent = 'من قائمة المتصفح (⋮) اختر "تثبيت التطبيق / Install app" أو "الإضافة إلى الشاشة الرئيسية / Add to Home screen".';
    btn.style.display = 'none';
  }
  document.getElementById('installModal').classList.add('open');
}

function closeInstallModal() {
  document.getElementById('installModal').classList.remove('open');
}

async function triggerNativeInstall() {
  if (!deferredInstallPrompt) return;
  deferredInstallPrompt.prompt();
  await deferredInstallPrompt.userChoice;
  deferredInstallPrompt = null;
  closeInstallModal();
}

function goView(v) {
  document.querySelectorAll('.view').forEach((el) => el.classList.remove('active'));
  const target = document.getElementById('view-' + v);
  if (target) target.classList.add('active');
  document.querySelectorAll('.nav-btn').forEach((b) => b.classList.toggle('active', b.dataset.v === v));
  window.scrollTo({ top: 0, behavior: 'instant' });
}

async function callBackend(action, payload = {}) {
  if (!API_URL) throw new Error('لم يتم ضبط رابط Apps Script Web App');
  const res = await fetch(API_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify({
      action: action,
      auth: { pin: PIN },
      payload: payload
    })
  });
  if (!res.ok) throw new Error('تعذر الاتصال بالخادم (' + res.status + ')');
  const json = await res.json();
  if (!json.ok) throw new Error(json.error || 'فشلت العملية');
  return json.data;
}

function handleAuthSubmit(e) {
  e.preventDefault();
  const url = document.getElementById('apiUrlInput').value.trim();
  const pin = document.getElementById('pinInput').value.trim();
  if (!url || !pin) return;

  API_URL = url;
  PIN = pin;
  document.getElementById('authErr').textContent = '';
  setLoading(true, 'جاري التحقق ومزامنة الشيت...');

  callBackend('verifyAndLoad', { selectedStudentHint: selectedStuId })
    .then((state) => {
      localStorage.setItem(STORAGE_KEYS.API_URL, API_URL);
      localStorage.setItem(STORAGE_KEYS.PIN, PIN);
      document.getElementById('authScreen').classList.add('hidden');
      renderAll(state);
      setLoading(false);
      toast('تم الدخول ومزامنة البيانات', true);
    })
    .catch((err) => {
      setLoading(false);
      document.getElementById('authErr').textContent = err.message;
    });
}

function lockApp() {
  PIN = '';
  localStorage.removeItem(STORAGE_KEYS.PIN);
  document.getElementById('pinInput').value = '';
  document.getElementById('authScreen').classList.remove('hidden');
}

async function syncState(silent = false) {
  if (!API_URL || !PIN) return;
  if (!silent) setLoading(true, 'جاري تحديث البيانات...');
  try {
    const state = await callBackend('verifyAndLoad', { selectedStudentHint: selectedStuId });
    renderAll(state);
    if (!silent) toast('تم تحديث البيانات', true);
  } catch (err) {
    if (!silent) toast(err.message, false);
  } finally {
    if (!silent) setLoading(false);
  }
}

function renderAll(state) {
  if (!state) return;
  STATE = state;
  try { localStorage.setItem(STORAGE_KEYS.CACHE_STATE, JSON.stringify(state)); } catch (e) {}

  const d = state.dashboard;
  document.getElementById('quotaBadge').textContent = '📮 ' + d.quota;
  document.getElementById('stateLabel').textContent = d.stateText;
  document.getElementById('triggerLabel').textContent = d.triggerActive ? '⏱️ التلقائي: مفعّل' : '⛔ التلقائي: متوقف';
  document.getElementById('triggerLabel').className = 'tag ' + (d.triggerActive ? 't-ok' : 't-err');

  document.getElementById('sPending').textContent = d.pending;
  document.getElementById('sToday').textContent = d.sentToday;
  document.getElementById('sQuota').textContent = d.quota;
  document.getElementById('sSent').textContent = d.sentTotal;
  document.getElementById('sCancelled').textContent = d.cancelledTotal;
  document.getElementById('sFailed').textContent = d.failedTotal;

  document.getElementById('btnOverrideRun').textContent = '🚀 إرسال المحدد (' + d.overrideCount + ')';
  const trigBtn = document.getElementById('btnTrigger');
  trigBtn.textContent = d.triggerActive ? '⛔ إيقاف كل 10 د' : '⏱️ تفعيل كل 10 د';
  trigBtn.className = 'btn ' + (d.triggerActive ? 'btn-light' : 'btn-green');

  document.getElementById('sheetHref').href = state.sheetUrl || '#';

  const filteredStu = getFilteredStudentsList_();
  if (!selectedStuId && filteredStu.length && window.innerWidth > 800) {
    selectedStuId = filteredStu[0].id;
  }

  renderHomeCourses();
  renderStudents();
  renderStudentDetail();
  renderRosterPicker();
  renderCoursePicker();
  renderLogs();
  renderPriorityOptions();
  renderSettings();
}

function renderHomeCourses() {
  const box = document.getElementById('homeCoursesBox');
  const yr = (document.getElementById('stuYear') && document.getElementById('stuYear').value) || '';
  const list = (STATE.dashboard.pendingCourses || []).filter((c) => {
    if (!yr) return true;
    const cYear = normYearLabel(c.year || '');
    return !cYear || cYear === yr;
  });
  if (!list.length) {
    box.innerHTML = '<div style="text-align:center;color:var(--success);font-weight:700;padding:12px;">لا توجد مقررات معلقة حالياً</div>';
    return;
  }
  box.innerHTML = list.map((c) =>
    '<div onclick="selectCoursePriority(\'' + esc(c.name).replace(/'/g, "\\'") + '\')" style="display:flex;justify-content:space-between;align-items:center;padding:8px 6px;border-bottom:1px solid #F1F5F9;cursor:pointer;">' +
      '<span style="font-weight:700;">' + esc(c.name) + '</span>' +
      '<div style="display:flex;gap:5px;">' +
        (c.nearest ? '<span class="tag t-muted">' + esc(c.nearest) + '</span>' : '') +
        '<span class="tag t-warn">' + c.count + ' طلب</span>' +
      '</div>' +
    '</div>'
  ).join('');
}

function selectCoursePriority(name) {
  goView('priority');
  document.getElementById('prioCourse').value = name;
}

async function runQuick(cmd, msg) {
  setLoading(true, msg);
  try {
    const res = await callBackend('quickRun', { cmd: cmd });
    if (res.state) renderAll(res.state);
    toast(res.message || 'تم التنفيذ', true);
  } catch (err) {
    toast(err.message, false);
  } finally {
    setLoading(false);
  }
}

function toggleTrigger() {
  const cmd = STATE && STATE.dashboard.triggerActive ? 'triggerOff' : 'triggerOn';
  runQuick(cmd, 'جاري تحديث المشغّل التلقائي...');
}

// الطلاب + حاسبة الجدولة
function setStuFilter(f, el) {
  stuFilter = f;
  el.parentElement.querySelectorAll('.chip').forEach((c) => c.classList.remove('active'));
  el.classList.add('active');
  renderStudents();
  renderStudentDetail();
}

function onStuYearChange() {
  const list = getFilteredStudentsList_();
  if (list.length) {
    selectedStuId = list[0].id;
  } else {
    selectedStuId = '';
  }
  renderStudents();
  renderStudentDetail();
}

function getFilteredStudentsList_() {
  if (!STATE) return [];
  const yr = (document.getElementById('stuYear') && document.getElementById('stuYear').value) || '';
  const q = ((document.getElementById('stuQuery') && document.getElementById('stuQuery').value) || '').trim().toLowerCase();
  return (STATE.students || []).filter((s) => {
    const sYear = normYearLabel(s.year || '');
    if (yr && sYear !== yr) return false;
    if (stuFilter === 'pending' && s.pendingCount === 0) return false;
    if (stuFilter === 'dup' && s.dupCount === 0) return false;
    if (q) {
      const hay = (s.name + ' ' + s.studentCode + ' ' + s.email + ' ' + s.dept).toLowerCase();
      if (hay.indexOf(q) === -1) return false;
    }
    return true;
  });
}

function renderStudents() {
  if (!STATE) return;
  const yr = document.getElementById('stuYear').value;
  const list = getFilteredStudentsList_();

  document.getElementById('stuCountBar').textContent = (yr ? yr + ' • ' : '') + 'الطلاب: ' + list.length;
  const box = document.getElementById('stuCardsBox');
  if (!list.length) {
    box.innerHTML = '<div class="card" style="text-align:center;color:var(--muted);">لا يوجد طلاب مطابقون للفرقة أو البحث</div>';
    return;
  }

  box.innerHTML = list.map((s) =>
    '<div class="stu-card' + (s.id === selectedStuId ? ' active' : '') + '" onclick="openStudent(\'' + esc(s.id).replace(/'/g, "\\'") + '\')">' +
      '<div style="display:flex;justify-content:space-between;font-weight:800;">' +
        '<span>' + esc(s.name || 'بدون اسم') + '</span>' +
        '<span style="color:var(--muted);font-size:11.5px;">#' + esc(s.studentCode || '—') + '</span>' +
      '</div>' +
      '<div style="font-size:11.5px;color:var(--muted);">' + esc(s.year || '—') + '</div>' +
      '<div class="tags">' +
        '<span class="tag t-info">' + s.totalCount + ' طلب</span>' +
        (s.pendingCount ? '<span class="tag t-warn">⏳ ' + s.pendingCount + ' معلق</span>' : '') +
        (s.sentCount ? '<span class="tag t-ok">✅ ' + s.sentCount + ' منجز</span>' : '') +
        (s.dupCount ? '<span class="tag t-err">🚫 ' + s.dupCount + ' مكرر</span>' : '') +
      '</div>' +
    '</div>'
  ).join('');
}

function openStudent(id) {
  selectedStuId = id;
  document.getElementById('stuLayout').classList.add('open');
  renderStudents();
  renderStudentDetail();
}

function closeStudentMobile() {
  document.getElementById('stuLayout').classList.remove('open');
}

function getCurrentStudent() {
  if (!STATE || !selectedStuId) return null;
  const list = getFilteredStudentsList_();
  return list.find((s) => s.id === selectedStuId) || (STATE.students || []).find((s) => s.id === selectedStuId) || null;
}

function renderStudentDetail() {
  const pane = document.getElementById('stuDetailBox');
  const stu = getCurrentStudent();
  if (!stu) {
    pane.innerHTML = '<div class="card" style="text-align:center;color:var(--muted);padding:24px;">اختر طالباً لعرض مقرراته</div>';
    return;
  }

  const yr = (document.getElementById('stuYear') && document.getElementById('stuYear').value) || '';
  const visibleItems = stu.items.filter((it) => {
    if (stuFilter === 'dup') return Boolean(it.isDupCandidate);
    if (stuFilter === 'pending') return Boolean(it.isPending && !it.isDupCandidate);
    return true;
  });
  const itemsToRender = visibleItems.length ? visibleItems : stu.items;

  const rowsHtml = itemsToRender.map((it) => {
    const checked = !it.isCancelled && !it.isDupCandidate && (stu.pendingCount > 0 ? !it.isSent : true);
    return '<label class="course-item">' +
      '<input type="checkbox" class="scb" value="' + it.rowNum + '" data-course="' + esc(it.course) + '" data-dl="' + it.deadlineMs + '" ' + (checked ? 'checked' : '') + ' onchange="calcSchedule()">' +
      '<div style="flex:1;">' +
        '<div style="display:flex;justify-content:space-between;gap:6px;">' +
          '<span style="font-weight:800;">' + esc(it.course) + ' <small style="color:var(--muted);">#' + it.rowNum + '</small></span>' +
          (it.hasPdf ? '<a href="' + esc(it.pdfLink) + '" target="_blank" class="tag t-ok" style="text-decoration:none;" onclick="event.stopPropagation()">PDF</a>' : '') +
        '</div>' +
        '<div style="font-size:11.5px;color:var(--muted);">' + esc(it.year || yr || '—') + ' • نموذج ' + esc(it.model) + (it.deadline ? ' • تسليم: ' + esc(it.deadline) : '') + '</div>' +
        '<div style="font-size:11.5px;font-weight:700;margin-top:2px;">' + esc(it.status) + '</div>' +
        (it.isDupCandidate ? '<div style="font-size:10.5px;color:#B45309;font-weight:700;margin-top:2px;">⚠️ ' + esc(it.dupReason) + '</div>' : '') +
      '</div>' +
    '</label>';
  }).join('');

  pane.innerHTML =
    '<button class="btn btn-light back-btn" onclick="closeStudentMobile()">➡️ رجوع للقائمة</button>' +
    '<div class="card">' +
      '<div style="font-size:15px;font-weight:800;color:var(--primary);">👤 ' + esc(stu.name) + '</div>' +
      '<div style="font-size:11.5px;color:var(--muted);margin-top:2px;">كود: <b>' + esc(stu.studentCode || '—') + '</b> • ' + esc(stu.year || '—') + '</div>' +
      '<div style="margin-top:8px;">' +
        '<label style="font-size:11.5px;font-weight:700;display:block;margin-bottom:3px;">البريد الإلكتروني للطالب</label>' +
        '<input type="email" class="field" id="stuEmailField" value="' + esc(stu.email) + '" placeholder="student@gmail.com" oninput="calcSchedule()">' +
      '</div>' +
      '<div class="calc-box">' +
        '<div style="font-weight:800;font-size:11.5px;color:var(--primary);">حاسبة الجدولة والإرسال (<span id="calcCount">0</span> محدد)</div>' +
        '<div class="calc-grid">' +
          '<div class="calc-cell"><div class="v" id="calcAuto">—</div><div class="l">جدولة تلقائية (' + STATE.settings.perDay + '/يوم)</div></div>' +
          '<div class="calc-cell"><div class="v" id="calcBundle">—</div><div class="l">إيميل مجمّع فوري</div></div>' +
        '</div>' +
      '</div>' +
    '</div>' +
    '<div class="card">' +
      '<div class="card-title"><span>📚 المقررات (' + itemsToRender.length + ')</span></div>' +
      rowsHtml +
      '<div style="display:flex;flex-direction:column;gap:7px;margin-top:8px;">' +
        '<button class="btn btn-cyan" onclick="runStudentOp(\'prepareLinks\')">🔗 تجهيز روابط PDF</button>' +
        '<button class="btn btn-red" onclick="runStudentOp(\'sendBundle\')">📧 إرسال الكل في إيميل واحد</button>' +
        '<button class="btn btn-blue" onclick="runStudentOp(\'scheduleQueue\')">📅 حفظ الإيميل وجدولة الطابور</button>' +
      '</div>' +
      '<div id="stuOpResult" style="margin-top:8px;"></div>' +
    '</div>';

  calcSchedule();
}

function calcSchedule() {
  const checked = Array.from(document.querySelectorAll('.scb:checked'));
  const n = checked.length;
  const cEl = document.getElementById('calcCount');
  if (!cEl) return;
  cEl.textContent = n;
  if (!n) {
    document.getElementById('calcAuto').textContent = '0';
    document.getElementById('calcBundle').textContent = '0';
    return;
  }
  const perDay = Math.max(1, (STATE && STATE.settings && STATE.settings.perDay) || 1);
  const days = Math.ceil(n / perDay);
  document.getElementById('calcAuto').textContent = n + ' / ' + days + ' يوم';
  document.getElementById('calcBundle').textContent = '1 إيميل الآن';
}

async function runStudentOp(type) {
  const stu = getCurrentStudent();
  if (!stu) return;
  const rowNums = Array.from(document.querySelectorAll('.scb:checked')).map((cb) => Number(cb.value));
  if (!rowNums.length) { toast('حدد مقرراً واحداً على الأقل', false); return; }
  const email = document.getElementById('stuEmailField').value.trim();

  setLoading(true, 'جاري تنفيذ الإجراء للطالب...');
  try {
    const res = await callBackend('studentAction', {
      type: type,
      data: {
        studentId: stu.id,
        rowNums: rowNums,
        email: email,
        updateEmail: Boolean(email),
        markDone: type === 'prepareLinks',
        sendFirstNow: type === 'scheduleQueue'
      }
    });
    if (res.state) renderAll(res.state);
    toast(res.message || 'تم التنفيذ', res.ok !== false);

    if (type === 'prepareLinks' && Array.isArray(res.items)) {
      const linksTxt = res.items.filter((x) => x.success).map((x) => x.course + '\n' + x.pdfUrl).join('\n\n');
      if (linksTxt) {
        document.getElementById('stuOpResult').innerHTML =
          '<textarea class="field" style="height:100px;font-size:11.5px;">' + esc(linksTxt) + '</textarea>';
      }
    }
  } catch (err) {
    toast(err.message, false);
  } finally {
    setLoading(false);
  }
}

// التوليد المجمّع من «كشف الطلاب» مع فلترة الفرقة والمكررات
function getFilteredRoster_() {
  if (!STATE || !Array.isArray(STATE.roster)) return [];
  const yr = (document.getElementById('batchYearFilter') && document.getElementById('batchYearFilter').value) || '';
  const q = ((document.getElementById('batchStuSearch') && document.getElementById('batchStuSearch').value) || '').trim().toLowerCase();
  return STATE.roster.filter((s) => {
    const sYear = normYearLabel(s.year || '');
    if (yr && sYear !== yr) return false;
    if (q) {
      const hay = (s.name + ' ' + s.studentCode + ' ' + s.dept).toLowerCase();
      if (hay.indexOf(q) === -1) return false;
    }
    return true;
  });
}

function getCoursesForSelectedBatchYear_() {
  if (!STATE) return [];
  const yr = (document.getElementById('batchYearFilter') && document.getElementById('batchYearFilter').value) || '';
  if (yr && Array.isArray(STATE.recentLogs)) {
    const seen = {};
    const fromYearLogs = [];
    STATE.recentLogs.forEach((r) => {
      if (normYearLabel(r.year || '') === yr && r.course && !seen[r.course]) {
        seen[r.course] = true;
        fromYearLogs.push(r.course);
      }
    });
    if (fromYearLogs.length) return fromYearLogs;
  }
  return Array.isArray(STATE.allCourses) ? STATE.allCourses : [];
}

function renderRosterPicker() {
  const box = document.getElementById('rosterPickerBox');
  if (!box || !STATE) return;
  const list = getFilteredRoster_();
  renderCoursePicker();
  if (!list.length) {
    box.innerHTML = '<div style="text-align:center;color:var(--muted);padding:12px;">لا توجد بيانات مطابقة في «كشف الطلاب»</div>';
    updateBatchCountLabel_();
    return;
  }

  box.innerHTML = list.map((s) => {
    const chk = Boolean(selectedRosterMap[s.id]);
    return '<label class="pick-row">' +
      '<input type="checkbox" ' + (chk ? 'checked' : '') + ' onchange="toggleRosterOne(\'' + esc(s.id).replace(/'/g, "\\'") + '\', this.checked)">' +
      '<div style="flex:1;min-width:0;">' +
        '<div style="font-weight:800;font-size:12px;">' + esc(s.name || 'بدون اسم') + ' <small style="color:var(--muted);">#' + esc(s.studentCode || '—') + '</small></div>' +
        '<div style="font-size:10.5px;color:var(--muted);">' + esc(s.year || '—') + (s.dept ? ' • ' + esc(s.dept) : '') + (s.listNumber ? ' • كشف: ' + esc(s.listNumber) : '') + '</div>' +
      '</div>' +
    '</label>';
  }).join('');
  updateBatchCountLabel_();
}

function toggleRosterOne(id, isChecked) {
  if (isChecked) selectedRosterMap[id] = true;
  else delete selectedRosterMap[id];
  updateBatchCountLabel_();
}

function toggleRosterAll(selectAll) {
  const list = getFilteredRoster_();
  list.forEach((s) => {
    if (selectAll) selectedRosterMap[s.id] = true;
    else delete selectedRosterMap[s.id];
  });
  renderRosterPicker();
}

function renderCoursePicker() {
  const box = document.getElementById('coursePickerBox');
  if (!box || !STATE) return;
  const q = ((document.getElementById('batchCourseSearch') && document.getElementById('batchCourseSearch').value) || '').trim().toLowerCase();
  const yr = (document.getElementById('batchYearFilter') && document.getElementById('batchYearFilter').value) || '';
  const baseCourses = getCoursesForSelectedBatchYear_();
  const courses = baseCourses.filter((c) => !q || c.toLowerCase().indexOf(q) !== -1);

  if (!courses.length) {
    box.innerHTML = '<div style="text-align:center;color:var(--muted);padding:12px;">لا توجد مقررات مطابقة</div>';
    updateBatchCountLabel_();
    return;
  }

  box.innerHTML = courses.map((c) => {
    const chk = Boolean(selectedBatchCoursesMap[c]);
    const dupCount = (STATE.recentLogs || []).filter((r) => {
      if (r.course !== c) return false;
      if (yr && normYearLabel(r.year || '') !== yr) return false;
      return Boolean(r.isCancelled || r.isDupCandidate);
    }).length;
    return '<label class="pick-row">' +
      '<input type="checkbox" ' + (chk ? 'checked' : '') + ' onchange="toggleCourseOne(\'' + esc(c).replace(/'/g, "\\'") + '\', this.checked)">' +
      '<span style="font-weight:700;font-size:12px;flex:1;">' + esc(c) + '</span>' +
      (dupCount ? '<span class="tag t-warn">مكرر الفرقة: ' + dupCount + '</span>' : '') +
    '</label>';
  }).join('');
  updateBatchCountLabel_();
}

function toggleCourseOne(name, isChecked) {
  if (isChecked) selectedBatchCoursesMap[name] = true;
  else delete selectedBatchCoursesMap[name];
  updateBatchCountLabel_();
}

function toggleCoursesAll(selectAll) {
  const q = ((document.getElementById('batchCourseSearch') && document.getElementById('batchCourseSearch').value) || '').trim().toLowerCase();
  const courses = getCoursesForSelectedBatchYear_().filter((c) => !q || c.toLowerCase().indexOf(q) !== -1);
  courses.forEach((c) => {
    if (selectAll) selectedBatchCoursesMap[c] = true;
    else delete selectedBatchCoursesMap[c];
  });
  renderCoursePicker();
}

function updateBatchCountLabel_() {
  const lbl = document.getElementById('batchSelectedStuInfo');
  if (!lbl) return;
  const sCount = Object.keys(selectedRosterMap).length;
  const cCount = Object.keys(selectedBatchCoursesMap).length;
  lbl.textContent = 'المحدد: ' + sCount + ' طالب × ' + cCount + ' مقرر = ' + (sCount * cCount) + ' غلاف';
}

async function generateBatchNow() {
  if (!STATE) return;
  const roster = STATE.roster || [];
  const chosenStudents = roster.filter((s) => selectedRosterMap[s.id]);
  const chosenCourses = Object.keys(selectedBatchCoursesMap);
  const model = document.getElementById('batchModel').value;
  const saveToLogs = document.getElementById('batchSaveLogs').checked;

  if (!chosenStudents.length) { toast('اختر طالباً واحداً على الأقل من الكشف', false); return; }
  if (!chosenCourses.length) { toast('اختر مقرراً واحداً على الأقل', false); return; }

  setLoading(true, 'جاري إنشاء الأغلفة واستخراج الروابط (' + (chosenStudents.length * chosenCourses.length) + ')...');
  try {
    const res = await callBackend('generateRosterBatch', {
      data: {
        students: chosenStudents,
        courses: chosenCourses,
        model: model,
        saveToLogs: saveToLogs
      }
    });
    if (res.state) renderAll(res.state);
    toast(res.message || 'تم التوليد', res.ok !== false);

    const items = Array.isArray(res.items) ? res.items : [];
    const okItems = items.filter((x) => x.success);
    const lines = [];
    okItems.forEach((it, idx) => {
      lines.push((idx + 1) + ' - ' + it.studentName + ' | ' + it.course);
      lines.push(it.pdfUrl);
      lines.push('');
    });

    const fullText = lines.join('\n').trim();
    document.getElementById('batchLinksText').value = fullText;
    document.getElementById('batchWaBtn').href = 'https://wa.me/?text=' + encodeURIComponent(fullText);
    document.getElementById('batchItemsList').innerHTML = okItems.map((it) =>
      '<div style="display:flex;justify-content:space-between;align-items:center;gap:6px;padding:6px 8px;border-bottom:1px solid #F1F5F9;font-size:11.5px;">' +
        '<div><b>' + esc(it.studentName) + '</b> — <span>' + esc(it.course) + '</span></div>' +
        '<a href="' + esc(it.pdfUrl) + '" target="_blank" class="tag t-ok" style="text-decoration:none;">فتح PDF</a>' +
      '</div>'
    ).join('');
    document.getElementById('batchOutputCard').style.display = 'block';
  } catch (err) {
    toast(err.message, false);
  } finally {
    setLoading(false);
  }
}

function copyBatchLinks() {
  const txt = document.getElementById('batchLinksText').value;
  if (!txt) return;
  navigator.clipboard.writeText(txt).then(() => toast('تم نسخ كل الروابط بالأسماء', true)).catch(() => toast('تعذر النسخ التلقائي', false));
}

// السجلات مع فلتر الفرقة والحالة
function setLogFilter(f, el) {
  logFilter = f;
  el.parentElement.querySelectorAll('.chip').forEach((c) => c.classList.remove('active'));
  el.classList.add('active');
  renderLogs();
}

function renderLogs() {
  if (!STATE) return;
  const q = document.getElementById('logQuery').value.trim().toLowerCase();
  const yr = (document.getElementById('logYearFilter') && document.getElementById('logYearFilter').value) || '';
  const rows = (STATE.recentLogs || []).filter((r) => {
    const rYear = normYearLabel(r.year || '');
    if (yr && rYear !== yr) return false;
    if (logFilter === 'pending' && !r.isPending) return false;
    if (logFilter === 'sent' && !r.isSent) return false;
    if (logFilter === 'failed' && !r.isFailed) return false;
    if (logFilter === 'cancelled' && !r.isCancelled) return false;
    if (q) {
      const hay = (r.rowNum + ' ' + r.name + ' ' + r.course + ' ' + r.rawEmail + ' ' + r.studentCode + ' ' + r.year).toLowerCase();
      if (hay.indexOf(q) === -1) return false;
    }
    return true;
  }).slice(0, 70);

  const box = document.getElementById('logsBox');
  if (!rows.length) {
    box.innerHTML = '<div class="card" style="text-align:center;color:var(--muted);">لا توجد سجلات مطابقة</div>';
    return;
  }

  box.innerHTML = rows.map((r) => {
    const cls = r.isSent ? 't-ok' : r.isFailed ? 't-err' : r.isCancelled ? 't-muted' : 't-warn';
    return '<div class="log-item">' +
      '<div style="display:flex;justify-content:space-between;gap:8px;align-items:flex-start;">' +
        '<div>' +
          '<span class="tag t-info">#' + r.rowNum + '</span> <b>' + esc(r.name || '—') + '</b>' +
          '<div style="font-weight:800;color:var(--primary);margin-top:2px;">' + esc(r.course) + ' <small style="color:var(--muted);font-weight:600;">(' + esc(r.year || '—') + ')</small></div>' +
        '</div>' +
        '<span class="tag ' + cls + '">' + esc(r.status) + '</span>' +
      '</div>' +
      '<div style="font-size:11.5px;color:var(--muted);margin-top:4px;">' + esc(r.rawEmail || '—') + (r.deadline ? ' • ' + esc(r.deadline) : '') + '</div>' +
      '<div class="log-actions">' +
        (r.email ? '<button class="mini-btn" onclick="doRowAction(' + r.rowNum + ', \'sendNow\')">⚡ إرسال الآن</button>' : '') +
        (r.hasPdf ? '<a class="mini-btn" href="' + esc(r.pdfLink) + '" target="_blank">🔗 فتح PDF</a>' : '<button class="mini-btn" onclick="doRowAction(' + r.rowNum + ', \'makePdf\')">🔗 توليد PDF</button>') +
        (!r.isCancelled && !r.isSent ? '<button class="mini-btn" onclick="doRowAction(' + r.rowNum + ', \'cancelRow\')">🚫 إلغاء</button>' : '') +
      '</div>' +
    '</div>';
  }).join('');
}

async function doRowAction(rowNum, type) {
  setLoading(true, 'جاري تنفيذ إجراء الصف #' + rowNum + '...');
  try {
    const res = await callBackend('rowAction', { type: type, data: { rowNum: rowNum } });
    if (res.state) renderAll(res.state);
    toast(res.message || 'تم التنفيذ', true);
  } catch (err) {
    toast(err.message, false);
  } finally {
    setLoading(false);
  }
}

// الأولويات
function renderPriorityOptions() {
  const sel = document.getElementById('prioCourse');
  const list = STATE.dashboard.pendingCourses || [];
  if (!list.length) {
    sel.innerHTML = '<option value="">لا توجد مقررات معلقة</option>';
    return;
  }
  sel.innerHTML = list.map((c) => '<option value="' + esc(c.name) + '">' + esc(c.name) + ' (' + c.count + ')</option>').join('');
}

async function submitPriority() {
  const course = document.getElementById('prioCourse').value;
  const dateStr = document.getElementById('prioDate').value;
  const sendNow = document.getElementById('prioOverride').checked;
  const executeNow = document.getElementById('prioExec').checked;
  if (!course) { toast('اختر مقرراً', false); return; }

  setLoading(true, 'جاري تحديث الأولوية...');
  try {
    const res = await callBackend('applyPriority', { data: { course, dateStr, sendNow, executeNow } });
    if (res.state) renderAll(res.state);
    toast(res.message || 'تم التطبيق', true);
  } catch (err) {
    toast(err.message, false);
  } finally {
    setLoading(false);
  }
}

// الإعدادات والرمز السري
function renderSettings() {
  const s = STATE.settings;
  const m = STATE.optionsMeta;
  const items = [
    { k: 'mode', l: '🚦 وضع النظام', opts: m.modes },
    { k: 'intake', l: '📥 استقبال الطلبات', opts: m.intakes },
    { k: 'dup', l: '🔁 معالجة المكرر', opts: m.dups },
    { k: 'perDay', l: '📬 الحد اليومي لكل طالب', num: true },
    { k: 'reserve', l: '🛟 احتياطي الحصة', num: true },
    { k: 'urgentDays', l: '🚨 الموعد العاجل (أيام)', num: true },
    { k: 'maxPerRun', l: '🔢 أقصى إرسال في المرة', num: true }
  ];

  document.getElementById('settingsBox').innerHTML = items.map((it) => {
    if (it.opts) {
      return '<div><label style="font-size:11.5px;font-weight:700;display:block;margin-bottom:3px;">' + it.l + '</label>' +
        '<select id="set_' + it.k + '">' + it.opts.map((o) => '<option value="' + esc(o) + '"' + (s[it.k] === o ? ' selected' : '') + '>' + esc(o) + '</option>').join('') + '</select></div>';
    }
    return '<div><label style="font-size:11.5px;font-weight:700;display:block;margin-bottom:3px;">' + it.l + '</label>' +
      '<input type="number" class="field" id="set_' + it.k + '" value="' + esc(s[it.k]) + '"></div>';
  }).join('');
}

async function saveSettings() {
  const keys = ['mode', 'intake', 'dup', 'perDay', 'reserve', 'urgentDays', 'maxPerRun'];
  const settings = {};
  keys.forEach((k) => {
    const el = document.getElementById('set_' + k);
    if (el) settings[k] = el.value;
  });

  setLoading(true, 'جاري حفظ الإعدادات...');
  try {
    const res = await callBackend('saveSettings', { settings: settings });
    if (res.state) renderAll(res.state);
    toast(res.message || 'تم الحفظ', true);
  } catch (err) {
    toast(err.message, false);
  } finally {
    setLoading(false);
  }
}

async function changePin() {
  const newPin = document.getElementById('newPinField').value.trim();
  if (newPin.length < 4) { toast('الرمز يجب أن يكون 4 خانات على الأقل', false); return; }
  setLoading(true, 'جاري تغيير الرمز السري...');
  try {
    const res = await callBackend('changePin', { newPin: newPin });
    PIN = res.newPin || newPin;
    localStorage.setItem(STORAGE_KEYS.PIN, PIN);
    document.getElementById('newPinField').value = '';
    toast(res.message || 'تم تحديث الرمز', true);
  } catch (err) {
    toast(err.message, false);
  } finally {
    setLoading(false);
  }
}

(function boot() {
  updateNetBadge();
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  }

  const savedUrl = localStorage.getItem(STORAGE_KEYS.API_URL) || DEFAULT_API_URL;
  const savedPin = localStorage.getItem(STORAGE_KEYS.PIN) || '';
  if (savedUrl) document.getElementById('apiUrlInput').value = savedUrl;

  try {
    const cached = localStorage.getItem(STORAGE_KEYS.CACHE_STATE);
    if (cached) renderAll(JSON.parse(cached));
  } catch (e) {}

  if (savedUrl && savedPin) {
    API_URL = savedUrl;
    PIN = savedPin;
    document.getElementById('authScreen').classList.add('hidden');
    syncState(true);
  }
})();
