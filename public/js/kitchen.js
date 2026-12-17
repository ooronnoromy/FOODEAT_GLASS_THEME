// Kitchen display: New → Cooking → Ready. Refreshes every 5 s; timers tick every second.
(() => {
  const { api, esc, toast } = FE;
  const $ = (id) => document.getElementById(id);
  const send = (p, body) => Auth.guard(api(p, { method: 'POST', body }));
  let orders = []; let known = null; let clockOffset = 0; let busy = false;
  let soundOn = localStorage.getItem('fe_kds_sound') !== 'off'; let audio = null;
  const COLS = { pending: 'c-new', preparing: 'c-cooking', ready: 'c-ready' };
  const now = () => Date.now() + clockOffset;
  const limits = () => ({ warn: Number(FE.state.settings.kitchen_warn_minutes) || 10, late: Number(FE.state.settings.kitchen_late_minutes) || 20 });

  const mmss = (ms) => { const s = Math.max(0, Math.floor(ms / 1000)); const m = Math.floor(s / 60); return m >= 60 ? `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m` : `${m}:${String(s % 60).padStart(2, '0')}`; };
  const where = (o) => (o.table_label ? o.table_label : { takeaway: 'Takeaway', delivery: 'Delivery', dine_in: 'Dine-in' }[o.order_type]);

  function ticket(o) {
    const unpaidOnline = o.source !== 'pos' && o.payment_method === 'bkash' && o.payment_status !== 'paid';
    const tags = [
      o.source === 'qr' ? '<span class="tag2 qr">📱 QR table</span>' : o.source === 'online' ? '<span class="tag2">🌐 Online</span>' : '<span class="tag2">💳 POS</span>',
      o.order_type === 'delivery' ? '<span class="tag2">🛵 Delivery</span>' : o.order_type === 'takeaway' ? '<span class="tag2">🥡 Pack it</span>' : '',
      unpaidOnline ? '<span class="tag2 pay">⏳ Waiting for bKash payment</span>' : o.payment_status === 'paid' ? '<span class="tag2 paid">Paid</span>' : '',
      o.customer_name ? `<span class="tag2">${esc(o.customer_name)}</span>` : '',
    ].join('');
    const left = o.items.filter((i) => !i.done).length;
    const act = {
      pending: `<button class="kbtn back" data-to="ready" data-id="${o.id}" title="Skip straight to ready">✔</button><button class="kbtn main on" data-to="preparing" data-id="${o.id}">▶ Start cooking</button>`,
      preparing: `<button class="kbtn back" data-to="pending" data-id="${o.id}" title="Back to New">↩</button><button class="kbtn main on" data-to="ready" data-id="${o.id}">✔ Ready${left ? ` (${left} left)` : ''}</button>`,
      ready: `<button class="kbtn back" data-to="preparing" data-id="${o.id}" title="Back to cooking">↩</button><button class="kbtn main" data-to="served" data-id="${o.id}">🍽 Served — clear</button>`,
    }[o.status];
    return `<article class="ticket" id="t-${o.id}" data-created="${o.created_at}" data-ready="${o.ready_at || ''}">
      <div class="th"><div><div class="where">${esc(where(o))}</div><div class="no">${esc(o.order_no)}</div></div><div class="timer"></div></div>
      <div class="tags">${tags}</div>
      <ul class="items">${o.items.map((i) => `<li class="${i.done ? 'done' : ''}"><button data-item="${i.id}" data-done="${i.done ? 1 : 0}" aria-pressed="${i.done}">
        <span class="q">${i.qty}×</span><span class="n">${esc(i.name)}${i.note ? `<small>» ${esc(i.note)}</small>` : ''}</span></button></li>`).join('')}</ul>
      ${o.note ? `<div class="onote">📝 ${esc(o.note)}</div>` : ''}
      <div class="acts">${act}</div></article>`;
  }

  function render() {
    for (const [st, col] of Object.entries(COLS)) {
      const list = orders.filter((o) => o.status === st);
      $(col).innerHTML = list.map(ticket).join('') || `<div class="empty">${{ pending: 'No new orders', preparing: 'Nothing cooking', ready: 'Nothing waiting' }[st]}</div>`;
    }
    $('n-new').textContent = orders.filter((o) => o.status === 'pending').length;
    $('n-cooking').textContent = orders.filter((o) => o.status === 'preparing').length;
    $('n-ready').textContent = orders.filter((o) => o.status === 'ready').length;
    tick();
    renderAllDay();
  }

  // Timers: New/Cooking count from when the order came in; Ready counts how long it has waited for a waiter
  function tick() {
    const { warn, late } = limits();
    document.querySelectorAll('.ticket').forEach((t) => {
      const ready = t.dataset.ready;
      const from = new Date(ready || t.dataset.created).getTime();
      const ms = now() - from;
      t.querySelector('.timer').textContent = (ready ? 'waiting ' : '') + mmss(ms);
      const min = ms / 60000;
      const th = t.querySelector('.th');
      // ready plates go cold fast: warn after 3 min, late after 6
      const [w, l] = ready ? [3, 6] : [warn, late];
      th.classList.toggle('warn', min >= w && min < l);
      th.classList.toggle('late', min >= l);
    });
    $('clock').textContent = new Date(now()).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  }

  function renderAllDay() {
    const sum = {};
    orders.filter((o) => o.status !== 'ready').forEach((o) => o.items.filter((i) => !i.done).forEach((i) => { sum[i.name] = (sum[i.name] || 0) + i.qty; }));
    const rows = Object.entries(sum).sort((a, b) => b[1] - a[1]);
    $('allday-list').innerHTML = rows.map(([n, q]) => `<div><span>${esc(n)}</span><b>${q}</b></div>`).join('') || '<p class="stat">Nothing to cook right now 🎉</p>';
  }

  async function load() {
    if (busy) return;
    try {
      const d = await Auth.guard(api('/api/kitchen'));
      clockOffset = new Date(d.server_time).getTime() - Date.now();
      const fresh = known ? d.orders.filter((o) => !known.has(o.id)) : [];
      known = new Set(d.orders.map((o) => o.id));
      orders = d.orders;
      $('avg').textContent = d.avg_cook_minutes != null ? `${d.avg_cook_minutes} min` : '—';
      $('done-n').textContent = d.done_today;
      render();
      if (fresh.length) {
        fresh.forEach((o) => $('t-' + o.id)?.classList.add('fresh'));
        ding();
        toast(`🔔 New order: ${fresh.map((o) => `${o.order_no} · ${where(o)}`).join(', ')}`);
      }
    } catch (e) { if (e.status !== 401) toast('Connection problem — retrying…', true); }
  }

  async function move(id, to, btn) {
    btn.disabled = true; busy = true;
    try {
      await send(`/api/kitchen/orders/${id}/status`, { status: to });
      const o = orders.find((x) => x.id === id);
      if (to === 'served') orders = orders.filter((x) => x.id !== id);
      else if (o) { o.status = to; if (to === 'ready') { o.ready_at = new Date(now()).toISOString(); o.items.forEach((i) => (i.done = true)); } else o.ready_at = null; }
      render();
    } catch (e) { toast(e.message, true); btn.disabled = false; } finally { busy = false; }
  }

  async function toggleItem(btn) {
    const id = Number(btn.dataset.item); const done = btn.dataset.done !== '1';
    const o = orders.find((x) => x.items.some((i) => i.id === id));
    const it = o.items.find((i) => i.id === id);
    it.done = done; render(); // instant feedback
    try { await send(`/api/kitchen/items/${id}`, { done }); } catch (e) { it.done = !done; render(); toast(e.message, true); }
  }

  // ---------- sold out ----------
  async function loadSoldOut() {
    const items = await Auth.guard(api('/api/kitchen/menu'));
    let cat = '';
    $('soldout-list').innerHTML = items.map((m) => {
      const head = m.category !== cat ? `<h4>${esc((cat = m.category))}</h4>` : '';
      return `${head}<label><span class="${m.available ? '' : 'off'}">${esc(m.name)} <small class="stat">${esc(m.name_bn)}</small>${m.available ? '' : ' — SOLD OUT'}</span>
        <input type="checkbox" data-sold="${m.id}" ${m.available ? '' : 'checked'} aria-label="Sold out: ${esc(m.name)}"></label>`;
    }).join('');
  }

  // ---------- sound ----------
  function ding() {
    if (!soundOn) return;
    try {
      audio = audio || new AudioContext();
      if (audio.state === 'suspended') { $('sound-tip').hidden = false; return; }
      [0, 0.18, 0.36].forEach((t, i) => {
        const o = audio.createOscillator(); const g = audio.createGain();
        o.frequency.value = [880, 1175, 1568][i]; g.gain.setValueAtTime(0.12, audio.currentTime + t); g.gain.exponentialRampToValueAtTime(0.001, audio.currentTime + t + 0.3);
        o.connect(g); g.connect(audio.destination); o.start(audio.currentTime + t); o.stop(audio.currentTime + t + 0.32);
      });
    } catch { /* no audio */ }
  }
  function syncSound() { $('sound-btn').textContent = soundOn ? '🔔 Sound on' : '🔕 Sound off'; $('sound-btn').classList.toggle('on', soundOn); }
  const unlockAudio = () => { try { audio = audio || new AudioContext(); audio.resume(); $('sound-tip').hidden = true; } catch { /* */ } };

  // ---------- events ----------
  const openSide = (id) => { $(id).classList.add('open'); $('overlay').classList.add('open'); };
  const closeSide = () => { document.querySelectorAll('.side').forEach((s) => s.classList.remove('open')); $('overlay').classList.remove('open'); };
  document.body.addEventListener('click', (e) => {
    const mv = e.target.closest('[data-to]'); if (mv) return move(Number(mv.dataset.id), mv.dataset.to, mv);
    const it = e.target.closest('[data-item]'); if (it) return toggleItem(it);
    if (e.target.closest('[data-close-side]') || e.target.id === 'overlay') closeSide();
  });
  document.body.addEventListener('change', async (e) => {
    const s = e.target.closest('[data-sold]');
    if (!s) return;
    try {
      const m = await send(`/api/kitchen/menu/${s.dataset.sold}`, { available: !s.checked });
      toast(m.available ? `${m.name} is back on the menu` : `${m.name} marked SOLD OUT`);
      loadSoldOut();
    } catch (er) { s.checked = !s.checked; toast(er.message, true); }
  });
  document.addEventListener('pointerdown', unlockAudio, { once: true });
  $('sound-tip').onclick = unlockAudio;
  $('sound-btn').onclick = () => { soundOn = !soundOn; localStorage.setItem('fe_kds_sound', soundOn ? 'on' : 'off'); syncSound(); if (soundOn) { unlockAudio(); ding(); } };
  $('allday-btn').onclick = () => openSide('allday');
  $('soldout-btn').onclick = () => { openSide('soldout'); loadSoldOut().catch((er) => toast(er.message, true)); };
  $('full-btn').onclick = () => (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen?.())?.catch?.(() => {});
  $('logout').onclick = Auth.lockNow;
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeSide(); });

  FE.initTheme();
  syncSound();
  Auth.start(['kitchen'], async () => {
    await FE.loadSettings();
    await load();
    setInterval(load, 5000);
    setInterval(tick, 1000);
  });
})();
