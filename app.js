const { SUPABASE_URL, SUPABASE_ANON_KEY } = window.APP_CONFIG;
const sb = supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
  auth: { persistSession: true, autoRefreshToken: true },
});

const $ = (id) => document.getElementById(id);
const DOW = ['Chủ nhật', 'Thứ 2', 'Thứ 3', 'Thứ 4', 'Thứ 5', 'Thứ 6', 'Thứ 7'];

// ---------- date helpers (local time) ----------
const ymd = (d) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const parse = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const addDays = (s, n) => { const d = parse(s); d.setDate(d.getDate() + n); return ymd(d); };
const isWeekday = (s) => { const w = parse(s).getDay(); return w >= 1 && w <= 5; };
const todayStr = () => ymd(new Date());
const short = (s) => { const d = parse(s); return `${d.getDate()}/${d.getMonth() + 1}`; };

// ---------- state ----------
let user = null;
let currentDay = todayStr();
let tasks = [];                     // tasks of currentDay
const pendingProjects = {};         // day -> [project names chưa có task]

function toast(msg, ms = 1500) {
  const el = $('status');
  el.textContent = msg; el.style.display = 'block';
  clearTimeout(toast.t);
  if (ms) toast.t = setTimeout(() => (el.style.display = 'none'), ms);
}
function fail(error) { if (error) { console.error(error); toast('Lỗi: ' + error.message, 4000); } return !!error; }

// ---------- auth ----------
async function initAuth() {
  const { data } = await sb.auth.getSession();
  setUser(data.session?.user ?? null);
  sb.auth.onAuthStateChange((_e, session) => setUser(session?.user ?? null));
}

let authReady = false;
function setUser(u) {
  if (authReady && u?.id === user?.id) return;
  authReady = true;
  user = u;
  $('authView').hidden = !!u;
  $('appView').hidden = !u;
  $('tabsNav').hidden = !u;
  $('fab').hidden = !u;
  // setTimeout: tránh deadlock khi gọi Supabase bên trong onAuthStateChange
  if (u) { $('who').textContent = u.email; setTimeout(start, 0); }
}

$('authView').addEventListener('submit', async (e) => {
  e.preventDefault();
  $('authMsg').textContent = 'Đang đăng nhập…';
  const { error } = await sb.auth.signInWithPassword({ email: $('email').value, password: $('password').value });
  $('authMsg').textContent = error ? error.message : '';
});
$('signup').onclick = async () => {
  if (!$('authView').reportValidity()) return;
  $('authMsg').textContent = 'Đang tạo tài khoản…';
  const { data, error } = await sb.auth.signUp({ email: $('email').value, password: $('password').value });
  $('authMsg').textContent = error ? error.message
    : data.session ? '' : 'Đã tạo. Kiểm tra email để xác nhận rồi đăng nhập.';
};
$('logout').onclick = () => sb.auth.signOut();

// ---------- rollover ----------
// Task chưa xong ở các ngày trước được dời sang hôm nay; task đã xong ở lại ngày cũ.
// - Công việc: chỉ T2–T6 (T7/CN không dời → còn lại của T6 sang T2).
// - Cá nhân: mọi ngày.
async function rollover() {
  const today = todayStr();
  const lists = isWeekday(today) ? ['work', 'personal'] : ['personal'];
  const { data, error } = await sb.from('tasks')
    .update({ day: today })
    .in('list', lists).lt('day', today).eq('done', false)
    .select('id');
  if (!fail(error) && data.length) toast(`Đã chuyển ${data.length} việc chưa xong sang hôm nay`, 3000);
}

// ---------- data ----------
// tab: 'work' (theo ngày + project) | 'personal' (theo ngày, không project)
let tab = (() => { try { return localStorage.getItem('tab') || 'work'; } catch { return 'work'; } })();
let knownProjects = [];   // các project đã từng dùng (mới nhất trước)
let deferredRender = false;

async function load() {
  const day = currentDay, t = tab;
  const { data, error } = await sb.from('tasks').select('*')
    .eq('list', t).eq('day', day).order('position').order('created_at');
  if (fail(error) || day !== currentDay || t !== tab) return;
  tasks = data;
  safeRender();
}

// Không vẽ lại khi đang gõ dở (vd realtime từ thiết bị khác) → tránh mất chữ
function safeRender() {
  const a = document.activeElement;
  if (a && $('list').contains(a) && a.tagName === 'INPUT' && a.type !== 'checkbox' && a.value.trim()) {
    deferredRender = true;
    return;
  }
  render();
}
$('list').addEventListener('focusout', () => setTimeout(() => {
  if (deferredRender && !$('list').contains(document.activeElement)) { deferredRender = false; render(); }
}, 0));

async function loadProjects() {
  const { data, error } = await sb.from('tasks').select('project, created_at')
    .eq('list', 'work').order('created_at', { ascending: false }).limit(2000);
  if (error) return;
  knownProjects = [...new Set(data.map((r) => r.project).filter(Boolean))];
  renderProjectPicker();
}

function setTab(t) {
  tab = t;
  try { localStorage.setItem('tab', t); } catch {}
  tasks = [];
  render();
  load();
}

function groups() {
  const map = new Map();
  for (const t of tasks) {
    if (!map.has(t.project)) map.set(t.project, []);
    map.get(t.project).push(t);
  }
  for (const p of pendingProjects[currentDay] || []) if (!map.has(p)) map.set(p, []);
  return map;
}

const nextPos = () => (tasks.length ? Math.max(...tasks.map((t) => t.position)) + 1 : 1);

async function addTask(project, text) {
  const row = { list: tab, day: currentDay, original_day: currentDay, project, text, position: nextPos() };
  const { data, error } = await sb.from('tasks').insert(row).select().single();
  if (fail(error)) return;
  tasks.push(data);
  pendingProjects[currentDay] = (pendingProjects[currentDay] || []).filter((p) => p !== project);
  if (tab === 'work' && !knownProjects.includes(project)) knownProjects.unshift(project);
  render(project);
}

// Nhân bản task: tạo dòng mới ngay bên dưới, chưa tick, rồi focus để sửa
async function duplicateTask(t) {
  const sorted = [...tasks].sort((a, b) => a.position - b.position);
  const next = sorted[sorted.indexOf(t) + 1];
  const position = next ? (t.position + next.position) / 2 : t.position + 1;
  const row = { list: t.list, day: t.day, original_day: currentDay, project: t.project, text: t.text,
                important_at: t.important_at, position };
  const { data, error } = await sb.from('tasks').insert(row).select().single();
  if (fail(error)) return;
  tasks.push(data);
  tasks.sort((a, b) => a.position - b.position);
  render();
  const input = document.querySelector(`li[data-id="${data.id}"] .text`);
  if (input) { input.focus(); input.select(); }
}

async function updateTask(t, patch) {
  Object.assign(t, patch);
  render();
  fail((await sb.from('tasks').update(patch).eq('id', t.id)).error);
}

async function deleteTask(t) {
  tasks = tasks.filter((x) => x !== t);
  render();
  fail((await sb.from('tasks').delete().eq('id', t.id)).error);
}

async function renameProject(oldName, newName) {
  newName = newName.trim();
  if (!newName || newName === oldName) return render();
  const pend = pendingProjects[currentDay] || [];
  if (pend.includes(oldName)) pendingProjects[currentDay] = pend.map((p) => (p === oldName ? newName : p));
  tasks.forEach((t) => t.project === oldName && (t.project = newName));
  render();
  fail((await sb.from('tasks').update({ project: newName }).eq('list', 'work').eq('day', currentDay).eq('project', oldName)).error);
}

async function deleteProject(name, count) {
  if (count && !confirm(`Xoá project "${name}" và ${count} task của ngày này?`)) return;
  pendingProjects[currentDay] = (pendingProjects[currentDay] || []).filter((p) => p !== name);
  tasks = tasks.filter((t) => t.project !== name);
  render();
  if (count) fail((await sb.from('tasks').delete().eq('list', 'work').eq('day', currentDay).eq('project', name)).error);
}

// ---------- render ----------
function el(tag, props = {}, ...children) {
  const e = Object.assign(document.createElement(tag), props);
  e.append(...children.filter(Boolean));
  return e;
}

function taskLi(t) {
  const cb = el('input', { type: 'checkbox', checked: t.done, onchange: (e) => updateTask(t, { done: e.target.checked }) });
  const txt = el('input', { className: 'text', value: t.text });
  txt.onchange = (e) => {
    const v = e.target.value.trim();
    v ? updateTask(t, { text: v }) : deleteTask(t);
  };
  txt.onkeydown = (e) => e.key === 'Enter' && e.target.blur();
  const carried = t.original_day < t.day
    ? el('span', { className: 'carried', title: 'Tạo ngày ' + t.original_day, textContent: '↪ ' + short(t.original_day) })
    : null;
  const imp = el('button', {
    className: t.important_at ? 'imp on' : 'imp',
    textContent: '!',
    title: t.important_at ? '⏰ ' + fmtDateTime(t.important_at) : 'Đánh dấu quan trọng',
    onclick: () => openImportant(t),
  });
  const dup = el('button', { className: 'x dup', textContent: '⧉', title: 'Nhân bản task', onclick: () => duplicateTask(t) });
  const x = el('button', { className: 'x', textContent: '✕', title: 'Xoá', onclick: () => deleteTask(t) });
  const li = el('li', { className: t.done ? 'done' : '' }, imp, cb, txt, carried, dup, x);
  li.dataset.id = t.id;
  return li;
}

// 'change' bắt cả Enter lẫn chạm ra ngoài (blur) → hoạt động trên bàn phím điện thoại
function addInputFor(project) {
  const addInput = el('input', { placeholder: tab === 'work' ? '+ Thêm task' : '+ Thêm việc cần làm', enterKeyHint: 'done' });
  const submit = () => {
    const v = addInput.value.trim();
    addInput.value = '';
    if (v) addTask(project, v);
  };
  addInput.onchange = submit;
  addInput.onkeydown = (e) => { if (e.key === 'Enter' || e.keyCode === 13) { e.preventDefault(); submit(); } };
  addInput.dataset.project = project;
  return addInput;
}

// Gợi ý project đã từng dùng: datalist cho ô nhập + chip bấm nhanh
function renderProjectPicker() {
  const dl = $('projList');
  dl.innerHTML = '';
  knownProjects.forEach((p) => dl.append(el('option', { value: p })));
  const box = $('projChips');
  box.innerHTML = '';
  if (tab !== 'work') return;
  const onPage = groups();
  knownProjects.filter((p) => !onPage.has(p)).slice(0, 12).forEach((p) => {
    const c = el('button', { type: 'button', className: 'pchip', textContent: '+ ' + p, onclick: () => addProject(p) });
    c.style.setProperty('--h', hueOf(p));
    box.append(c);
  });
}

function addProject(name) {
  name = name.trim();
  if (!name) return;
  if (!groups().has(name)) (pendingProjects[currentDay] ||= []).push(name);
  render(name);
}

function render(focusProject) {
  document.querySelectorAll('.tabs button').forEach((b) => b.classList.toggle('active', b.dataset.tab === tab));
  const work = tab === 'work';
  $('newProj').hidden = !work;
  $('importBtn').hidden = !work;

  const list = $('list');
  list.innerHTML = '';

  // header + stats
  const h = new Date().getHours();
  $('hello').textContent = (h < 11 ? 'Chào buổi sáng ☀️' : h < 14 ? 'Chào buổi trưa 🍜' : h < 18 ? 'Chào buổi chiều 🌤️' : 'Chào buổi tối 🌙');
  $('pageTitle').textContent = work ? 'Công việc' : 'Cá nhân';
  const total = tasks.length, done = tasks.filter((t) => t.done).length;
  const pct = total ? Math.round((done / total) * 100) : 0;
  $('statLeft').textContent = total - done;
  $('statDone').textContent = done;
  $('statSub').textContent = total && done === total ? 'Xong hết rồi! 🎉' : `${pct}% hoàn thành`;
  $('statBar').style.width = pct + '%';

  const d = parse(currentDay);
  $('dateLabel').textContent = short(currentDay);
  const sub = $('dateSub');
  sub.textContent = DOW[d.getDay()] + (currentDay === todayStr() ? ' · Hôm nay' : '');
  sub.className = isWeekday(currentDay) ? '' : 'weekend';

  if (!work) {
    const ul = el('ul');
    tasks.forEach((t) => ul.append(taskLi(t)));
    const sec = el('section', { className: 'project' },
      el('div', { className: 'ptitle' }, el('div', { className: 'avatar', textContent: '🏠' }),
        el('b', { style: 'flex:1;font-size:18px', textContent: 'Việc cần làm' }),
        el('span', { className: 'cnt' + (total && done === total ? ' full' : ''), textContent: `${done}/${total}` })),
      el('div', { className: 'bar pbar' }, el('i', { style: `width:${pct}%` })),
      ul,
      el('div', { className: 'add' }, addInputFor('')));
    sec.style.setProperty('--h', 32);
    list.append(sec);
    if (focusProject !== undefined) list.querySelector('.add input').focus();
    renderProjectPicker();
    return;
  }

  const g = groups();
  if (!g.size) list.append(el('div', { className: 'empty' }, el('div', { textContent: '🌱' }),
    el('p', { textContent: 'Chưa có task nào. Bấm + để thêm project!' })));

  for (const [project, items] of g) {
    const doneCount = items.filter((t) => t.done).length;
    const title = el('input', { value: project, onchange: (e) => renameProject(project, e.target.value) });
    title.onkeydown = (e) => e.key === 'Enter' && e.target.blur();

    const ul = el('ul');
    items.forEach((t) => ul.append(taskLi(t)));
    const addInput = addInputFor(project);

    const p = items.length ? Math.round((doneCount / items.length) * 100) : 0;
    const sec = el('section', { className: 'project' },
      el('div', { className: 'ptitle' },
        el('div', { className: 'avatar', textContent: (project[0] || '?').toUpperCase() }),
        title,
        el('span', { className: 'cnt' + (items.length && doneCount === items.length ? ' full' : ''), textContent: `${doneCount}/${items.length}` }),
        el('button', { className: 'x', textContent: '✕', title: 'Xoá project', onclick: () => deleteProject(project, items.length) })),
      el('div', { className: 'bar pbar' }, el('i', { style: `width:${p}%` })),
      ul,
      el('div', { className: 'add' }, addInput));
    sec.style.setProperty('--h', hueOf(project));
    list.append(sec);
  }

  renderProjectPicker();
  if (focusProject) {
    [...list.querySelectorAll('.add input')].find((i) => i.dataset.project === focusProject)?.focus();
  }
}

// màu ổn định theo tên project
function hueOf(s) {
  let h = 0;
  for (const c of s.toLowerCase()) h = (h * 31 + c.codePointAt(0)) >>> 0;
  return h % 360;
}

$('fab').onclick = () => {
  const target = tab === 'work' ? $('newProjName') : document.querySelector('.add input');
  target?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  target?.focus();
};

// ---------- navigation ----------
function go(day) { currentDay = day; tasks = []; render(); load(); }
$('prev').onclick = () => go(addDays(currentDay, -1));
$('next').onclick = () => go(addDays(currentDay, 1));
$('todayBtn').onclick = () => go(todayStr());
document.querySelectorAll('.tabs button').forEach((b) => (b.onclick = () => setTab(b.dataset.tab)));

$('newProj').addEventListener('submit', (e) => {
  e.preventDefault();
  const name = $('newProjName').value;
  $('newProjName').value = '';
  addProject(name);
});

// ---------- important ----------
const pad = (n) => String(n).padStart(2, '0');
function fmtDateTime(iso) {
  const d = new Date(iso);
  return `${pad(d.getHours())}:${pad(d.getMinutes())} ${DOW[d.getDay()]} ${d.getDate()}/${d.getMonth() + 1}/${d.getFullYear()}`;
}
const toLocalInput = (d) => `${ymd(d)}T${pad(d.getHours())}:${pad(d.getMinutes())}`;

let impTask = null;
function openImportant(t) {
  impTask = t;
  let d;
  if (t.important_at) d = new Date(t.important_at);
  else { d = new Date(); d.setDate(d.getDate() + 1); d.setHours(14, 0, 0, 0); } // mặc định 14:00 ngày mai
  $('impWhen').value = toLocalInput(d);
  $('impTitle').textContent = t.text;
  $('impClear').hidden = !t.important_at;
  $('impDlg').showModal();
}
$('impSave').onclick = (e) => {
  e.preventDefault();
  const v = $('impWhen').value;
  if (!v) return;
  $('impDlg').close();
  updateTask(impTask, { important_at: new Date(v).toISOString() });
};
$('impClear').onclick = (e) => {
  e.preventDefault();
  $('impDlg').close();
  updateTask(impTask, { important_at: null });
};

// ---------- import text ----------
function parseImport(text, defaultDay) {
  const rows = [];
  let day = defaultDay, project = null, pos = Date.now() / 1000;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) { project = null; continue; }
    const m = line.match(/^(\d{1,2})\/(\d{1,2})(?:\/(\d{4}))?$/);
    if (m) {
      const year = m[3] ? +m[3] : parse(defaultDay).getFullYear();
      day = ymd(new Date(year, +m[2] - 1, +m[1]));
      project = null;
      continue;
    }
    if (project === null) { project = line.replace(/:$/, '').trim(); continue; }
    const done = /^\[x\]\s*/i.test(line);
    rows.push({ day, original_day: day, project, text: line.replace(/^\[[ x]\]\s*/i, ''), done, position: pos++ });
  }
  return rows;
}

$('importBtn').onclick = () => { $('importText').value = ''; $('importDlg').showModal(); };
$('importDo').onclick = async (e) => {
  e.preventDefault();
  const rows = parseImport($('importText').value, currentDay);
  if (!rows.length) return toast('Không tìm thấy task nào', 2500);
  $('importDlg').close();
  const { error } = await sb.from('tasks').insert(rows);
  if (fail(error)) return;
  toast(`Đã import ${rows.length} task`, 2500);
  go(rows[0].day);
};

// ---------- lifecycle ----------
let channel = null;
let started = false;
async function start() {
  currentDay = todayStr();
  render();
  await rollover();
  await load();
  loadProjects();
  if (channel) sb.removeChannel(channel);
  let t;
  channel = sb.channel('tasks-' + user.id)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'tasks', filter: `user_id=eq.${user.id}` },
      () => { clearTimeout(t); t = setTimeout(load, 300); })
    .subscribe();
  if (!started) {
    started = true;
    // Mở lại app (PWA trên điện thoại thường để nền qua đêm) → kiểm tra sang ngày mới
    let lastToday = todayStr();
    document.addEventListener('visibilitychange', async () => {
      if (document.hidden || !user) return;
      const now = todayStr();
      if (now !== lastToday) {
        if (currentDay === lastToday) currentDay = now;
        lastToday = now;
        await rollover();
      }
      load();
    });
  }
}

if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js');
initAuth();
