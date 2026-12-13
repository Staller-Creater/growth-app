// Daybreak reminders: bell buttons, settings dialog and push subscription.
const Notify = (() => {
  const TZ = (Intl.DateTimeFormat().resolvedOptions().timeZone) || 'UTC';
  const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const standalone = () => navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;
  const supported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
  const DEFAULTS = {
    journal: {mode: 'time', every: 3, times: ['21:00'], label: 'Journal reminder', hint: 'A nudge in the evening, only if you have not written today.'},
    tasks:   {mode: 'interval', every: 3, times: ['09:00'], label: 'Tasks reminder', hint: 'Only if you still have tasks left today.'},
    psycho:  {mode: 'interval', every: 6, times: ['09:00'], label: 'Psycho-Cybernetics reminder', hint: 'Only until you tick a practice today.'},
    task:    {mode: 'interval', every: 3, times: ['09:00'], label: 'Task reminder', hint: 'Only while this task is still not done today.'}
  };
  let db, user = null, vapid = null, tableOk = true, reminders = [], initDone, dlg, ui, current;
  const bells = [];

  // ---------- tiny DOM helpers ----------
  const h = (t, p = {}, ...c) => { const e = document.createElement(t);
    for (const k in p) k.includes('-') ? e.setAttribute(k, p[k]) : (e[k] = p[k]); e.append(...c); return e; };
  const svgBell = () => { const ns = 'http://www.w3.org/2000/svg', s = document.createElementNS(ns, 'svg');
    s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('width', '20'); s.setAttribute('height', '20'); s.setAttribute('fill', 'none');
    s.setAttribute('stroke', 'currentColor'); s.setAttribute('stroke-width', '1.8'); s.setAttribute('stroke-linecap', 'round'); s.setAttribute('stroke-linejoin', 'round');
    const p = document.createElementNS(ns, 'path'); p.setAttribute('d', 'M18 9a6 6 0 1 0-12 0c0 5-2 6.5-2 6.5h16S18 14 18 9zM10.2 19a2 2 0 0 0 3.6 0');
    s.append(p); return s; };

  const style = document.createElement('style');
  style.textContent = `
.nbell{position:relative;width:40px;height:40px;border-radius:50%;border:1px solid var(--line);background:var(--card);color:var(--muted);cursor:pointer;display:inline-grid;place-items:center;padding:0;transition:.25s}
.nbell:hover{border-color:var(--accent);color:var(--ink)}
.nbell.on{color:var(--accent);border-color:var(--accent);background:var(--glow)}
.nbell.on::after{content:"";position:absolute;top:7px;right:8px;width:8px;height:8px;border-radius:50%;background:var(--sun);box-shadow:0 0 0 2px var(--bg)}
.nbell.small{width:32px;height:32px}.nbell.small svg{width:16px;height:16px}
.nbdlg{border:1px solid var(--line);border-radius:26px;background:var(--bg);color:var(--ink);padding:26px;width:min(440px,92vw);font-family:Figtree,system-ui,sans-serif}
.nbdlg::backdrop{background:#0009;backdrop-filter:blur(4px)}
.nbdlg h2{font-family:Fraunces,serif;font-size:1.35rem;margin:0 0 6px;overflow-wrap:anywhere}
.nbdlg .nbbody{display:grid;gap:14px}
.nbmeta{font-size:.88rem;color:var(--muted);line-height:1.5;margin:0}
.nbmsg{font-size:.9rem;min-height:1.2em;margin:0;color:var(--muted)}.nbmsg.err{color:#D2574B}.nbmsg.ok{color:var(--accent)}
.nbrow{display:flex;align-items:center;gap:10px;font-weight:600}
.nbopt{border:1.5px solid var(--line);border-radius:16px;padding:12px 14px;display:grid;gap:10px}
.nbopt.sel{border-color:var(--accent);background:var(--glow)}
.nbdlg select,.nbdlg input[type=time]{padding:10px 12px;border-radius:12px;border:1.5px solid var(--line);background:var(--bg);color:var(--ink);font:1rem Figtree,system-ui,sans-serif}
.nbtimes{display:grid;gap:8px}.nbtimes div{display:flex;gap:8px;align-items:center}
.nbbtns{display:flex;gap:10px;flex-wrap:wrap}
.nbbtn{padding:11px 20px;border:0;border-radius:12px;background:var(--accent);color:var(--accent-ink);font:600 .95rem Figtree,system-ui,sans-serif;cursor:pointer}
.nbbtn.ghost{background:none;border:1.5px solid var(--line);color:var(--ink)}.nbbtn:disabled{opacity:.5}
.nbdlg input[type=checkbox],.nbdlg input[type=radio]{width:20px;height:20px;accent-color:var(--accent)}`;
  document.head.append(style);

  // ---------- reminder data ----------
  const find = (kind, taskId) => reminders.find(r => r.kind === kind && (kind === 'task' ? r.task_id === taskId : !r.task_id));
  const isOn = (kind, taskId) => { const r = find(kind, taskId); return !!(r && r.enabled); };
  function paint(){
    for (let i = bells.length - 1; i >= 0; i--) {
      if (bells[i].el.isConnected) bells[i].seen = true;
      else if (bells[i].seen) bells.splice(i, 1);   // forget bells that were removed from the page
    }
    bells.forEach(({el, o}) => { const on = isOn(o.kind, o.taskId); el.classList.toggle('on', on);
      el.setAttribute('aria-pressed', on); el.title = on ? 'Reminders are on' : 'Reminders are off'; });
  }
  function describe(r){
    return r.mode === 'time' ? 'Daily at ' + r.times.join(' and ') : 'Every ' + r.every_hours + (r.every_hours === 1 ? ' hour' : ' hours') + ' (quiet from 23:00 to 07:00)';
  }
  const explain = e => (e && (e.code === '42P01' || e.code === '42501' || e.code === 'PGRST205'))
    ? 'Reminders are not set up in the database yet. Run the reminders SQL step first.' : ((e && e.message) || 'Something went wrong.');

  // ---------- push subscription ----------
  const toBytes = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
  async function saveSub(sub){
    const j = sub.toJSON();
    const {error} = await db.from('push_subscriptions').upsert({user_id: user.id, endpoint: j.endpoint, p256dh: j.keys.p256dh, auth_key: j.keys.auth}, {onConflict: 'user_id,endpoint'});
    if (error) throw error;
  }
  async function ensureSub(){
    if (!supported()) throw new Error(isIOS && !standalone()
      ? 'On iPhone, open Daybreak from its Home Screen icon first (Share, then Add to Home Screen), then turn the bell on.' : 'This browser cannot show reminders.');
    if (!vapid) throw new Error('Reminders are not switched on at the server yet. Finish the setup guide first.');
    let perm = Notification.permission;
    if (perm === 'default') perm = await Notification.requestPermission();
    if (perm !== 'granted') throw new Error('Notifications are blocked. Allow them for Daybreak in your phone or browser settings, then try again.');
    const reg = await navigator.serviceWorker.ready;
    let sub = await reg.pushManager.getSubscription();
    if (!sub) sub = await reg.pushManager.subscribe({userVisibleOnly: true, applicationServerKey: toBytes(vapid)});
    await saveSub(sub);
    return reg;
  }

  // ---------- settings dialog ----------
  function build(){
    const title = h('h2'), hint = h('p', {className: 'nbmeta'}), msg = h('p', {className: 'nbmsg'}), note = h('p', {className: 'nbmeta'});
    const on = h('input', {type: 'checkbox'});
    const rI = h('input', {type: 'radio', name: 'nbmode', value: 'interval'}), rT = h('input', {type: 'radio', name: 'nbmode', value: 'time'});
    const sel = h('select'); [1, 2, 3, 4, 6, 8, 12, 24].forEach(n => sel.append(h('option', {value: n, textContent: 'Every ' + n + (n === 1 ? ' hour' : ' hours')})));
    const timesBox = h('div', {className: 'nbtimes'}), add = h('button', {type: 'button', className: 'nbbtn ghost', textContent: 'Add another time'});
    const oI = h('div', {className: 'nbopt'}, h('label', {className: 'nbrow'}, rI, ' Every few hours'), sel,
      h('p', {className: 'nbmeta'}, 'No reminders from 23:00 to 07:00.'));
    const oT = h('div', {className: 'nbopt'}, h('label', {className: 'nbrow'}, rT, ' At a time I choose'), timesBox, add);
    const save = h('button', {type: 'button', className: 'nbbtn', textContent: 'Save'}), close = h('button', {type: 'button', className: 'nbbtn ghost', textContent: 'Close'});
    dlg = h('dialog', {className: 'nbdlg'}, h('div', {className: 'nbbody'}, title, hint, h('label', {className: 'nbrow'}, on, ' Reminders on'), oI, oT, note, msg, h('div', {className: 'nbbtns'}, save, close)));
    document.body.append(dlg);
    ui = {title, hint, msg, note, on, rI, rT, sel, timesBox, add, oI, oT, save, close};
    const setTimes = arr => { timesBox.textContent = '';
      arr.forEach(t => { const row = h('div', {}, h('input', {type: 'time', value: t, 'aria-label': 'Reminder time'}));
        if (arr.length > 1) row.append(h('button', {type: 'button', className: 'nbbtn ghost', textContent: 'Remove', onclick: () => setTimes(getTimes().filter((_, i) => i !== [...timesBox.children].indexOf(row)))}));
        timesBox.append(row); }); add.style.display = arr.length >= 3 ? 'none' : ''; };
    const getTimes = () => [...timesBox.querySelectorAll('input')].map(i => i.value).filter(Boolean);
    ui.setTimes = setTimes; ui.getTimes = getTimes;
    const mode = () => rT.checked ? 'time' : 'interval';
    const sync = () => { oI.classList.toggle('sel', !rT.checked); oT.classList.toggle('sel', rT.checked); };
    rI.onchange = rT.onchange = sync; ui.sync = sync;
    add.onclick = () => setTimes([...getTimes(), '12:00']);
    close.onclick = () => dlg.close();
    save.onclick = onSave; ui.mode = mode;
  }
  const say = (t, k) => { ui.msg.className = 'nbmsg ' + (k || ''); ui.msg.textContent = t; };
  async function open(o){
    await initDone;
    if (!dlg) build();
    current = o; const d = DEFAULTS[o.kind], r = find(o.kind, o.taskId);
    ui.title.textContent = o.kind === 'task' ? 'Reminder: ' + (o.label || 'task') : d.label;
    ui.hint.textContent = d.hint + ' Times use your phone\'s time zone (' + TZ + ').'; say('');
    const mode = r ? r.mode : d.mode;
    ui.rT.checked = mode === 'time'; ui.rI.checked = mode !== 'time'; ui.sync();
    ui.sel.value = String(r && r.every_hours ? r.every_hours : d.every);
    ui.setTimes(r && r.times && r.times.length ? r.times : d.times);
    ui.on.checked = r ? r.enabled : true;
    ui.note.textContent = !user ? 'Please log in first.' : (!supported() && isIOS && !standalone()) ? 'On iPhone, reminders work from the Home Screen icon. Open Daybreak from the icon, then turn the bell on.' : '';
    ui.save.disabled = !user; dlg.showModal();
  }
  async function onSave(){
    const o = current, wantOn = ui.on.checked, mode = ui.mode();
    let times = [...new Set(ui.getTimes())].sort();
    if (wantOn && mode === 'time' && !times.length) return say('Choose at least one time.', 'err');
    ui.save.disabled = true; say(wantOn ? 'Turning on...' : 'Saving...');
    try {
      let reg = null; if (wantOn) reg = await ensureSub();
      const ex = find(o.kind, o.taskId);
      const row = {mode, every_hours: mode === 'interval' ? Number(ui.sel.value) : null, times: mode === 'time' ? times : [], tz: TZ, enabled: wantOn, last_sent_at: wantOn ? new Date().toISOString() : (ex ? ex.last_sent_at : null)};
      let res;
      if (ex) res = await db.from('reminders').update(row).eq('id', ex.id).select().single();
      else res = await db.from('reminders').insert({...row, user_id: user.id, kind: o.kind, task_id: o.kind === 'task' ? o.taskId : null}).select().single();
      if (res.error) throw res.error;
      reminders = reminders.filter(x => x.id !== res.data.id).concat(res.data); paint();
      if (wantOn && reg) reg.showNotification('Reminders are on', {body: 'Just a confirmation. ' + (res.data.mode === 'time'
        ? 'Your reminder comes daily at ' + res.data.times.join(' and ') + '.'
        : 'Your first reminder comes in ' + res.data.every_hours + (res.data.every_hours === 1 ? ' hour.' : ' hours.')), icon: 'icon-192.png', badge: 'icon-192.png', tag: 'confirm'});
      say(wantOn ? 'Reminders are on. A confirmation is on its way.' : 'Reminders are off.', 'ok');
      setTimeout(() => dlg.open && dlg.close(), 1100);
    } catch (e) { say(explain(e), 'err'); }
    ui.save.disabled = false;
  }

  // ---------- public API ----------
  function bell(o){
    const el = h('button', {type: 'button', className: 'nbell' + (o.compact ? ' small' : ''), 'aria-label': 'Reminders', onclick: e => { e.preventDefault(); e.stopPropagation(); open(o); }});
    el.append(svgBell()); bells.push({el, o}); paint(); return el;
  }
  function mount(){ document.querySelectorAll('[data-bell]').forEach(el => { if (!el.dataset.mounted){ el.dataset.mounted = '1'; el.append(bell({kind: el.dataset.bell})); } }); }
  async function dropDevice(){
    if (!db || !('serviceWorker' in navigator)) return;
    const reg = await navigator.serviceWorker.getRegistration(); const sub = reg && await reg.pushManager.getSubscription();
    if (sub) await db.from('push_subscriptions').delete().eq('endpoint', sub.endpoint);
  }
  async function resync(){
    if (!supported() || Notification.permission !== 'granted' || !reminders.some(r => r.enabled)) return;
    try { await ensureSub(); } catch (e) {}
  }
  function init(client){
    db = client;
    initDone = (async () => {
      mount();
      if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
      const {data} = await db.auth.getSession(); user = data.session ? data.session.user : null;
      if (!user) return;
      const [rm, cfg] = await Promise.all([db.from('reminders').select('*'), db.from('app_config').select('value').eq('key', 'vapid_public').maybeSingle()]);
      if (rm.error) tableOk = false; else reminders = rm.data || [];
      vapid = cfg.data ? cfg.data.value : null;
      paint(); resync();
    })();
    return initDone;
  }
  return {init, bell, mount, dropDevice, paint};
})();
