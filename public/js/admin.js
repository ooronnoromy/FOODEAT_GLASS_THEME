// Staff panel: every tab is tied to a permission; the server checks it again on every request.
(() => {
  const { api, money, esc, toast, img } = FE;
  const $ = (id) => document.getElementById(id);
  const g = (p) => Auth.guard(api(p));
  const send = (p, method, body) => Auth.guard(api(p, { method, body }));
  let charts = {}; let orders = []; let menu = []; let cats = []; let staff = []; let tables = []; let permNames = {};
  let seenIds = null; let editing = null; let editingStaff = null; let editingTable = null;
  const flow = ['pending', 'preparing', 'ready', 'served', 'completed'];
  const fmtTime = (d) => new Date(d).toLocaleString('en-GB', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
  const st = (s) => `<span class="st ${s}">${s}</span>`;
  const payName = (o) => (FE.payLabel[o.payment_method] || o.payment_method) + (o.payment_method === 'bkash' && FE.state.settings.bkash_mode === 'demo' && o.source !== 'pos' ? ' (test)' : '');

  // ---------- dashboard ----------
  async function loadDashboard() {
    const s = await g('/api/stats');
    $('k-rev').textContent = money(s.today.revenue);
    $('k-orders').textContent = s.today.orders;
    $('k-active').textContent = s.today.active;
    $('k-avg').textContent = `${money(s.today.avg_ticket)} · ${s.today.reservations}`;
    Chart.defaults.color = getComputedStyle(document.documentElement).getPropertyValue('--muted').trim();
    Chart.defaults.font.family = 'Roboto, sans-serif';
    charts.week?.destroy(); charts.pay?.destroy();
    charts.week = new Chart($('c-week'), {
      type: 'bar',
      data: { labels: s.week.map((w) => w.day), datasets: [{ label: 'Revenue (৳)', data: s.week.map((w) => w.revenue), backgroundColor: '#c8784a', borderRadius: 8, maxBarThickness: 46 }] },
      options: { plugins: { legend: { display: false }, tooltip: { callbacks: { afterLabel: (c) => `${s.week[c.dataIndex].orders} orders` } } },
        scales: { y: { beginAtZero: true, grid: { color: 'rgba(120,80,50,.12)' }, ticks: { callback: (v) => '৳' + v.toLocaleString('en-IN') } }, x: { grid: { display: false } } } },
    });
    charts.pay = new Chart($('c-pay'), {
      type: 'doughnut',
      data: { labels: s.payments.map((p) => FE.payLabel[p.method] || p.method), datasets: [{ data: s.payments.map((p) => p.revenue), backgroundColor: ['#c8784a', '#e2136e', '#f7941d', '#5b7d3a', '#64748b', '#8b5cf6'], borderWidth: 0 }] },
      options: { cutout: '62%', aspectRatio: 1.35, plugins: { legend: { position: 'bottom' } } },
    });
    $('top').innerHTML = '<tr><th>Item</th><th>Qty</th><th>Revenue</th></tr>' + s.top.map((t) => `<tr><td>${esc(t.name)}</td><td>${t.qty}</td><td>${money(t.revenue)}</td></tr>`).join('');
    const live = await g('/api/orders?status=active');
    $('live').innerHTML = '<tr><th>Order</th><th>Type</th><th>Items</th><th>Total</th><th>Status</th><th></th></tr>' + (live.slice(0, 8).map((o) => `
      <tr><td><b>${o.order_no}</b><br><small>${fmtTime(o.created_at)}</small></td><td>${typeCell(o)}</td>
      <td><small>${(o.items || []).map((i) => `${i.qty}× ${esc(i.name)}`).join(', ')}</small></td><td>${money(o.total)}<br>${st(o.payment_status)}</td><td>${st(o.status)}</td>
      <td>${nextBtn(o)}</td></tr>`).join('') || '<tr><td colspan="6" class="empty">Kitchen is clear 🎉</td></tr>');
  }
  const typeCell = (o) => `${FE.typeLabel[o.order_type]}${o.table_label ? ' · ' + esc(o.table_label) : ''}<br>${o.source === 'qr' ? '<span class="st qr">QR table</span>' : `<small>${o.source}${o.served_by ? ' · ' + esc(o.served_by) : ''}</small>`}`;
  const nextBtn = (o) => {
    const i = flow.indexOf(o.status);
    return i >= 0 && i < flow.length - 1 ? `<button class="btn sm" data-advance="${o.id}" data-to="${flow[i + 1]}">→ ${flow[i + 1]}</button>` : '';
  };

  // ---------- orders ----------
  async function loadOrders() {
    const p = new URLSearchParams();
    if ($('o-q').value) p.set('q', $('o-q').value);
    if ($('o-date').value) p.set('date', $('o-date').value);
    if ($('o-status').value) p.set('status', $('o-status').value);
    orders = await g('/api/orders?' + p);
    $('orders').innerHTML = '<tr><th>Order</th><th>Time</th><th>Customer</th><th>Type</th><th>Total</th><th>Payment</th><th>Status</th><th></th></tr>' + (orders.map((o) => `
      <tr><td><b>${o.order_no}</b></td><td>${fmtTime(o.created_at)}</td>
      <td>${esc(o.customer_name || '—')}<br><small>${esc(o.customer_phone)}</small></td><td>${typeCell(o)}</td>
      <td>${money(o.total)}</td><td>${esc(payName(o))}<br>${st(o.payment_status)}</td><td>${st(o.status)}</td>
      <td style="white-space:nowrap">${nextBtn(o)} <button class="btn ghost sm" data-open="${o.id}">View</button></td></tr>`).join('') || '<tr><td colspan="8" class="empty">No orders</td></tr>');
  }

  async function openOrder(id) {
    const o = await g('/api/orders/' + id);
    $('order-detail').innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center"><h3 style="margin:0">${o.order_no}</h3>${st(o.status)}</div>
      <div style="margin:12px 0;max-height:46vh;overflow:auto;border-radius:12px">${FE.receiptHTML(o)}</div>
      <div class="stack">
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          <select class="input" id="d-status" style="flex:1">${[...flow, 'cancelled'].map((s) => `<option ${s === o.status ? 'selected' : ''}>${s}</option>`).join('')}</select>
          <button class="btn sm" data-save-status="${o.id}">Update status</button>
        </div>
        ${o.payment_status !== 'paid' ? `<div style="display:flex;gap:8px"><select class="input" id="d-pay" style="flex:1">${['cash', 'bkash', 'nagad', 'rocket', 'card'].map((p) => `<option value="${p}" ${p === o.payment_method ? 'selected' : ''}>${FE.payLabel[p]}</option>`).join('')}</select>
          <button class="btn green sm" data-mark-paid="${o.id}">Mark paid ${money(o.total)}</button></div>` : ''}
        <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:8px"><button class="btn sm" data-print="bill">🖨 Bill</button><button class="btn ghost sm" data-print="kot">🧾 KOT</button><button class="btn ghost sm" data-close>Close</button></div>
      </div>`;
    $('order-detail').dataset.order = JSON.stringify(o);
    $('order-modal').classList.add('open');
  }
  async function patchOrder(id, body) {
    try { await send('/api/orders/' + id, 'PATCH', body); toast('Order updated'); refresh(); } catch (e) { toast(e.message, true); }
  }
  function exportCSV() {
    const head = ['order_no', 'created_at', 'source', 'order_type', 'table_label', 'served_by', 'customer_name', 'customer_phone', 'subtotal', 'discount', 'vat', 'service_charge', 'delivery_fee', 'total', 'payment_method', 'payment_status', 'status'];
    const rows = orders.map((o) => head.map((h) => `"${String(o[h] ?? '').replace(/"/g, '""')}"`).join(','));
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob(['\ufeff' + [head.join(','), ...rows].join('\n')], { type: 'text/csv' }));
    a.download = `foodeat-orders-${new Date().toISOString().slice(0, 10)}.csv`; a.click();
  }

  // ---------- reservations ----------
  async function loadReservations() {
    const r = await g('/api/reservations');
    $('resv').innerHTML = '<tr><th>Date</th><th>Time</th><th>Name</th><th>Phone</th><th>Guests</th><th>Occasion / note</th><th>Status</th><th></th></tr>' + (r.map((x) => `
      <tr><td>${x.date}</td><td>${x.time}</td><td>${esc(x.name)}</td><td>${esc(x.phone)}</td><td>${x.guests}</td>
      <td><small>${esc([x.occasion, x.note].filter(Boolean).join(' — '))}</small></td><td>${st(x.status)}</td>
      <td style="white-space:nowrap">${['confirmed', 'seated', 'cancelled'].filter((s) => s !== x.status).map((s) => `<button class="btn ${s === 'cancelled' ? 'ghost' : ''} sm" data-resv="${x.id}" data-to="${s}">${s}</button>`).join(' ')}</td></tr>`).join('') || '<tr><td colspan="8" class="empty">No reservations</td></tr>');
  }

  // ---------- menu ----------
  async function loadMenu() {
    [cats, menu] = await Promise.all([api('/api/categories'), api('/api/menu?all=1')]);
    $('item-cat').innerHTML = cats.map((c) => `<option value="${c.id}">${c.icon} ${esc(c.name)}</option>`).join('');
    renderMenu();
  }
  function renderMenu() {
    const qv = $('m-q').value.toLowerCase();
    $('menu').innerHTML = '<tr><th></th><th>Item</th><th>Category</th><th>Price</th><th>Rating</th><th>Available</th><th></th></tr>' + menu
      .filter((m) => !qv || (m.name + m.name_bn).toLowerCase().includes(qv)).map((m) => `
      <tr><td>${img(m.image, m.name)}</td><td><b>${esc(m.name)}</b> ${m.popular ? '⭐' : ''}<br><small>${esc(m.name_bn)}</small></td><td>${esc(m.category_name)}</td>
      <td>${money(m.price)}</td><td>★ ${m.rating}</td>
      <td><label class="switch"><input type="checkbox" data-avail="${m.id}" ${m.available ? 'checked' : ''} aria-label="Available"><span></span></label></td>
      <td style="white-space:nowrap"><button class="btn ghost sm" data-edit="${m.id}">Edit</button> <button class="btn ghost sm" data-del="${m.id}" aria-label="Delete">🗑</button></td></tr>`).join('');
  }
  function setThumb(src) {
    $('thumb').innerHTML = src ? `<img src="${esc(src)}" alt="" onerror="this.parentNode.textContent='📷'">` : '📷';
  }
  function openItem(m) {
    editing = m;
    const f = $('item-form');
    f.reset();
    $('item-title').textContent = m ? `Edit · ${m.name}` : 'New menu item';
    const v = m || { spicy: 0, prep_minutes: 15, category_id: cats[0]?.id, image: '' };
    for (const el of f.elements) {
      if (!el.name) continue;
      if (el.type === 'checkbox') el.checked = !!v[el.name]; else el.value = v[el.name] ?? '';
    }
    setThumb(v.image); $('up-status').textContent = '';
    $('item-modal').classList.add('open');
  }
  // Resize big photos in the browser (max 1200 px) so the menu loads fast; keeps PNG as PNG.
  function resizeImage(file) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const im = new Image();
      im.onload = () => {
        const max = 1200; const k = Math.min(1, max / Math.max(im.width, im.height));
        const c = document.createElement('canvas');
        c.width = Math.round(im.width * k); c.height = Math.round(im.height * k);
        c.getContext('2d').drawImage(im, 0, 0, c.width, c.height);
        URL.revokeObjectURL(url);
        const type = file.type === 'image/png' ? 'image/png' : 'image/jpeg';
        c.toBlob((b) => (b ? resolve(b) : reject(new Error('Could not read this image'))), type, 0.86);
      };
      im.onerror = () => { URL.revokeObjectURL(url); reject(new Error('This file is not a valid image')); };
      im.src = url;
    });
  }
  async function handleFile(file) {
    if (!file) return;
    const okType = /^image\/(jpeg|png)$/.test(file.type) || /\.(jpe?g|png)$/i.test(file.name);
    if (!okType) return toast('Please choose a JPG, JPEG or PNG image', true);
    if (file.size > 15 * 1024 * 1024) return toast('That photo is too large (max 15 MB before resizing)', true);
    $('up-status').textContent = 'Uploading…'; $('item-save').disabled = true;
    try {
      const blob = await resizeImage(file);
      setThumb(URL.createObjectURL(blob));
      const { url } = await Auth.guard(FE.upload('/api/uploads', blob));
      $('f-image').value = url;
      $('up-status').textContent = `✅ Uploaded (${Math.round(blob.size / 1024)} KB)`;
    } catch (e) { $('up-status').textContent = ''; toast(e.message, true); } finally { $('item-save').disabled = false; }
  }
  async function saveItem(e) {
    e.preventDefault();
    const f = e.target; const body = {};
    for (const el of f.elements) if (el.name) body[el.name] = el.type === 'checkbox' ? el.checked : el.type === 'number' || el.name === 'category_id' ? Number(el.value) : el.value;
    try {
      await send(editing ? `/api/menu/${editing.id}` : '/api/menu', editing ? 'PUT' : 'POST', body);
      $('item-modal').classList.remove('open'); toast('Menu saved'); loadMenu();
    } catch (err) { toast(err.message, true); }
  }

  // ---------- tables & QR ----------
  const siteBase = () => (FE.state.settings.public_url || location.origin).replace(/\/+$/, '');
  const tableUrl = (t) => `${siteBase()}/?table=${t.qr_token}`;
  function qrSvg(text) {
    const qr = qrcode(0, 'M'); qr.addData(text); qr.make();
    return qr.createSvgTag({ cellSize: 4, margin: 2, scalable: true });
  }
  async function loadTables() {
    tables = await g('/api/tables');
    $('t-base').textContent = siteBase() + '/?table=…';
    $('tables').innerHTML = tables.map((t) => `<div class="tcard glass">
      <h4>${esc(t.label)}</h4><small>${t.seats} seats · ${esc(t.zone)}${t.occupied ? ' · <b>occupied</b>' : ''}</small>
      <div class="qr">${qrSvg(tableUrl(t))}</div>
      <div class="acts"><button class="btn sm" data-tprint="${t.id}">🖨 Print</button><a class="btn ghost sm" href="${esc(tableUrl(t))}" target="_blank">Open</a></div>
      <div class="acts"><button class="btn ghost sm" data-tedit="${t.id}">Edit</button><button class="btn ghost sm" data-tregen="${t.id}" title="Old QR stickers stop working">New code</button><button class="btn ghost sm" data-tdel="${t.id}" aria-label="Delete">🗑</button></div>
    </div>`).join('') || '<div class="empty">No tables yet</div>';
  }
  function printQR(list) {
    const s = FE.state.settings;
    FE.printSheet(`<div class="qr-sheet">${list.map((t) => `<div class="qr-card">
      <div class="qr-brand">${esc((s.restaurant_name || 'FoodEat').toUpperCase())}</div>
      <div class="qr-table">Table ${esc(t.label)}</div>
      <div class="qr-code">${qrSvg(tableUrl(t))}</div>
      <div class="qr-cta">Scan to see the menu &amp; order</div>
      <div class="qr-sub">মেনু দেখতে ও অর্ডার করতে স্ক্যান করুন · Pay with bKash or at the table</div></div>`).join('')}</div>`);
  }
  function openTable(t) {
    editingTable = t;
    $('table-title').textContent = t ? `Edit table ${t.label}` : 'New table';
    $('tb-label').value = t?.label || ''; $('tb-seats').value = t?.seats || 4; $('tb-zone').value = t?.zone || 'Main Hall';
    $('table-modal').classList.add('open');
  }

  // ---------- staff ----------
  async function loadStaff() {
    const d = await g('/api/staff');
    staff = d.staff; permNames = d.permissions;
    $('staff').innerHTML = '<tr><th>Name</th><th>Role</th><th>Pages they can open</th><th>Last login</th><th>Active</th><th></th></tr>' + staff.map((s) => `
      <tr><td><b>${esc(s.name)}</b>${s.id === Auth.user.id ? ' <small>(you)</small>' : ''}<br><small>${esc(s.phone)}</small></td>
      <td>${st(s.role)}</td>
      <td><small>${s.role === 'admin' ? 'All pages' : s.permissions.map((p) => esc(permNames[p] || p)).join(', ') || '<i>None yet</i>'}</small></td>
      <td><small>${s.last_login ? fmtTime(s.last_login) : 'Never'}</small></td>
      <td><label class="switch"><input type="checkbox" data-sactive="${s.id}" ${s.active ? 'checked' : ''} ${s.id === Auth.user.id ? 'disabled' : ''} aria-label="Active"><span></span></label></td>
      <td style="white-space:nowrap"><button class="btn ghost sm" data-sedit="${s.id}">Edit</button> ${s.id === Auth.user.id ? '' : `<button class="btn ghost sm" data-sdel="${s.id}" aria-label="Delete">🗑</button>`}</td></tr>`).join('');
  }
  function openStaff(s) {
    editingStaff = s;
    $('staff-title').textContent = s ? `Edit · ${s.name}` : 'Add staff';
    $('s-name').value = s?.name || ''; $('s-phone').value = s?.phone || ''; $('s-role').value = s?.role || 'staff';
    $('s-pin').value = ''; $('s-pin').required = !s;
    $('s-pin-label').textContent = s ? 'New PIN (leave empty to keep)' : 'PIN (4–8 digits)';
    $('s-active').checked = s ? s.active : true;
    const perms = s?.permissions || ['pos'];
    $('perm-grid').innerHTML = Object.entries(permNames).map(([k, label]) =>
      `<label><input type="checkbox" value="${k}" ${perms.includes(k) ? 'checked' : ''}> ${label}</label>`).join('');
    syncRole();
    $('staff-modal').classList.add('open');
  }
  const syncRole = () => $('perm-grid').classList.toggle('disabled', $('s-role').value === 'admin');
  async function saveStaff(e) {
    e.preventDefault();
    const body = {
      name: $('s-name').value.trim(), phone: $('s-phone').value.trim(), role: $('s-role').value, active: $('s-active').checked,
      permissions: [...$('perm-grid').querySelectorAll('input:checked')].map((i) => i.value),
    };
    if ($('s-pin').value) body.pin = $('s-pin').value;
    if (body.role === 'staff' && !body.permissions.length) return toast('Tick at least one page for this person', true);
    try {
      await send(editingStaff ? `/api/staff/${editingStaff.id}` : '/api/staff', editingStaff ? 'PUT' : 'POST', body);
      $('staff-modal').classList.remove('open');
      toast(editingStaff ? 'Staff updated' : `${body.name} added — they can log in with their PIN now`);
      loadStaff();
    } catch (err) { toast(err.message, true); }
  }

  // ---------- settings ----------
  const settingFields = [['restaurant_name', 'Restaurant name'], ['tagline', 'Tagline'], ['address', 'Address'], ['phone', 'Phone'], ['email', 'Email'],
    ['bin', 'VAT registration (BIN)'], ['vat_percent', 'VAT %'], ['service_charge_percent', 'Service charge % (dine-in)'], ['delivery_fee', 'Delivery fee (৳)'],
    ['open_hours', 'Opening hours'], ['receipt_footer', 'Receipt footer message'],
    ['kitchen_warn_minutes', 'Kitchen: ticket turns amber after (minutes)'], ['kitchen_late_minutes', 'Kitchen: ticket turns red after (minutes)'], ['public_url', 'Public website address (used in table QR codes)']];
  async function loadSettings() {
    const s = await FE.loadSettings();
    const m = s.bkash_mode;
    $('bkash-status').innerHTML = m === 'live' ? '✅ <b>bKash: live.</b> Customers pay real money with bKash.'
      : m === 'sandbox' ? '🧪 <b>bKash: sandbox.</b> Connected to bKash\'s test system. Switch BKASH_MODE to live when bKash approves your merchant account.'
        : '🧪 <b>bKash: test mode.</b> Online payments use a built-in simulator and no money is taken. Add your bKash merchant keys in <code>.env</code> to accept real payments (see README).';
    $('settings').innerHTML = settingFields.map(([k, l]) => `<div class="field ${k === 'public_url' ? 'full' : ''}"><label for="set-${k}">${l}</label><input id="set-${k}" name="${k}" value="${esc(s[k] || '')}" ${k === 'public_url' ? 'placeholder="https://www.your-restaurant.com.bd"' : ''}></div>`).join('') +
      '<div class="field full"><button class="btn" style="width:fit-content">Save settings</button></div>';
  }

  // ---------- nav, events, polling ----------
  const loaders = { dashboard: loadDashboard, orders: loadOrders, reservations: loadReservations, menu: loadMenu, tables: loadTables, staff: loadStaff, settings: loadSettings };
  let current = null;
  function show(view) {
    if (!Auth.can(view)) view = Object.keys(loaders).find(Auth.can);
    if (!view) return;
    current = view;
    if (location.hash !== '#' + view) history.replaceState(null, '', '#' + view);
    document.querySelectorAll('.tab[data-view]').forEach((t) => t.classList.toggle('active', t.dataset.view === view));
    document.querySelectorAll('.view').forEach((v) => v.classList.toggle('active', v.id === 'v-' + view));
    if (view === 'orders') $('new-n').hidden = true;
    loaders[view]().catch((e) => toast(e.message, true));
    if (window.gsap) gsap.from('#v-' + view + ' > *', { y: 16, opacity: 0, duration: 0.35, stagger: 0.05, clearProps: 'all' });
  }
  const refresh = () => current && loaders[current]().catch((e) => toast(e.message, true));

  // Alert on new customer orders (website or table QR)
  async function poll() {
    if (!Auth.can('orders') && !Auth.can('dashboard')) return;
    try {
      const active = await api('/api/orders?status=active');
      const ids = new Set(active.map((o) => o.id));
      if (seenIds) {
        const fresh = active.filter((o) => !seenIds.has(o.id) && o.source !== 'pos');
        if (fresh.length) {
          toast(`🔔 ${fresh.length} new order(s): ${fresh.map((o) => o.order_no + (o.table_label ? ' · ' + o.table_label : '')).join(', ')}`);
          beep();
          if (current !== 'orders') { $('new-n').hidden = false; $('new-n').textContent = fresh.length; }
          if (current === 'dashboard' || current === 'orders') refresh();
        }
      }
      seenIds = ids;
    } catch { /* ignore */ }
  }
  function beep() {
    try {
      const ctx = new AudioContext(); const o = ctx.createOscillator(); const gn = ctx.createGain();
      o.connect(gn); gn.connect(ctx.destination); o.frequency.value = 880; gn.gain.value = 0.08; o.start(); o.stop(ctx.currentTime + 0.25);
    } catch { /* no audio */ }
  }
  const fail = (er) => toast(er.message, true);

  document.body.addEventListener('click', (e) => {
    const t = e.target.closest('[data-view]'); if (t) return show(t.dataset.view);
    const adv = e.target.closest('[data-advance]'); if (adv) return patchOrder(adv.dataset.advance, { status: adv.dataset.to });
    const op = e.target.closest('[data-open]'); if (op) return openOrder(op.dataset.open).catch(fail);
    const ss = e.target.closest('[data-save-status]'); if (ss) { $('order-modal').classList.remove('open'); return patchOrder(ss.dataset.saveStatus, { status: $('d-status').value }); }
    const mp = e.target.closest('[data-mark-paid]'); if (mp) { $('order-modal').classList.remove('open'); return patchOrder(mp.dataset.markPaid, { payment_status: 'paid', payment_method: $('d-pay').value }); }
    const pr = e.target.closest('[data-print]'); if (pr) return FE.printReceipt(JSON.parse($('order-detail').dataset.order), pr.dataset.print);
    const rv = e.target.closest('[data-resv]'); if (rv) return send('/api/reservations/' + rv.dataset.resv, 'PATCH', { status: rv.dataset.to }).then(loadReservations).catch(fail);
    const ed = e.target.closest('[data-edit]'); if (ed) return openItem(menu.find((m) => m.id === Number(ed.dataset.edit)));
    const dl = e.target.closest('[data-del]');
    if (dl && confirm('Delete this menu item? (Turn off "Available" instead to hide it temporarily.)')) return send('/api/menu/' + dl.dataset.del, 'DELETE').then(loadMenu).catch(fail);
    const tp = e.target.closest('[data-tprint]'); if (tp) return printQR(tables.filter((x) => x.id === Number(tp.dataset.tprint)));
    const te = e.target.closest('[data-tedit]'); if (te) return openTable(tables.find((x) => x.id === Number(te.dataset.tedit)));
    const tr = e.target.closest('[data-tregen]');
    if (tr && confirm('Make a new QR code for this table? The old sticker will stop working, so print and replace it.')) {
      return send('/api/tables/' + tr.dataset.tregen, 'PUT', { regenerate: true }).then(() => { toast('New QR code made — print it'); loadTables(); }).catch(fail);
    }
    const td = e.target.closest('[data-tdel]'); if (td && confirm('Delete this table?')) return send('/api/tables/' + td.dataset.tdel, 'DELETE').then(loadTables).catch(fail);
    const se = e.target.closest('[data-sedit]'); if (se) return openStaff(staff.find((x) => x.id === Number(se.dataset.sedit)));
    const sd = e.target.closest('[data-sdel]');
    if (sd && confirm('Delete this staff account? Their past bills stay saved.')) return send('/api/staff/' + sd.dataset.sdel, 'DELETE').then(loadStaff).catch(fail);
    if (e.target.matches('[data-close]') || e.target.classList.contains('modal')) e.target.closest('.modal').classList.remove('open');
  });
  document.body.addEventListener('change', async (e) => {
    const a = e.target.closest('[data-avail]');
    if (a) { try { await send('/api/menu/' + a.dataset.avail, 'PUT', { available: a.checked }); toast(a.checked ? 'Item is available' : 'Item hidden from menu'); } catch (er) { fail(er); } }
    const sa = e.target.closest('[data-sactive]');
    if (sa) { try { await send('/api/staff/' + sa.dataset.sactive, 'PUT', { active: sa.checked }); toast(sa.checked ? 'Account turned on' : 'Account blocked — this PIN no longer works'); loadStaff(); } catch (er) { fail(er); sa.checked = !sa.checked; } }
  });
  ['o-q', 'o-date', 'o-status'].forEach((id) => $(id).addEventListener('input', loadOrders));
  $('m-q').addEventListener('input', renderMenu);
  $('m-new').onclick = () => openItem(null);
  $('item-form').onsubmit = saveItem;
  $('f-image').addEventListener('input', (e) => setThumb(e.target.value));
  const drop = $('drop');
  drop.onclick = () => $('file').click();
  drop.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); $('file').click(); } };
  $('file').onchange = (e) => { handleFile(e.target.files[0]); e.target.value = ''; };
  drop.ondragover = (e) => { e.preventDefault(); drop.classList.add('over'); };
  drop.ondragleave = () => drop.classList.remove('over');
  drop.ondrop = (e) => { e.preventDefault(); drop.classList.remove('over'); handleFile(e.dataTransfer.files[0]); };
  $('t-new').onclick = () => openTable(null);
  $('t-print-all').onclick = () => printQR(tables);
  $('table-form').onsubmit = async (e) => {
    e.preventDefault();
    const body = { label: $('tb-label').value.trim(), seats: Number($('tb-seats').value), zone: $('tb-zone').value.trim() };
    try { await send(editingTable ? `/api/tables/${editingTable.id}` : '/api/tables', editingTable ? 'PUT' : 'POST', body); $('table-modal').classList.remove('open'); loadTables(); } catch (er) { fail(er); }
  };
  $('s-new').onclick = () => openStaff(null);
  $('s-role').onchange = syncRole;
  $('staff-form').onsubmit = saveStaff;
  $('o-export').onclick = exportCSV;
  $('logout').onclick = Auth.lockNow;
  $('settings').onsubmit = async (e) => {
    e.preventDefault();
    try { await send('/api/settings', 'PUT', Object.fromEntries(new FormData(e.target))); toast('Settings saved'); FE.loadSettings(); } catch (er) { fail(er); }
  };
  addEventListener('hashchange', () => { const v = location.hash.slice(1); if (v && v !== current && loaders[v]) show(v); });

  FE.initTheme();
  // Any page permission lets someone into the panel; each tab is shown only if they have it.
  Auth.start(['dashboard', 'orders', 'reservations', 'menu', 'tables', 'settings', 'staff'], async () => {
    document.querySelectorAll('[data-perm]').forEach((el) => (el.hidden = !Auth.can(el.dataset.perm)));
    await FE.loadSettings();
    const want = location.hash.slice(1);
    show(loaders[want] ? want : 'dashboard');
    poll(); setInterval(poll, 15000);
  });
})();
