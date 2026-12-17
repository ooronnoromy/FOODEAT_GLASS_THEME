// POS billing screen
(() => {
  const { api, money, esc, toast, img } = FE;
  const emojiFor = { biryani: '🍛', curry: '🍲', fish: '🐟', 'rice-bread': '🍚', street: '🥟', kebab: '🍢', chinese: '🍜', dessert: '🍮', drinks: '🥤' };
  let menu = []; let cats = []; let tables = []; let cat = '';
  let bill = fresh();
  let held = JSON.parse(localStorage.getItem('fe_held') || '[]');
  let lastOrder = null;

  function fresh() { return { order_type: 'dine_in', lines: [], table_id: '', customer_name: '', customer_phone: '', address: '', note: '', discount_type: 'amount', discount_value: 0, payment_method: 'cash', paid_amount: '' }; }
  const $ = (id) => document.getElementById(id);
  const r2 = (n) => Math.round(n * 100) / 100;

  // Same formula as the server (server recomputes on save)
  function totals() {
    const s = FE.state.settings;
    const subtotal = r2(bill.lines.reduce((a, l) => a + l.price * l.qty, 0));
    const dv = Math.max(0, Number(bill.discount_value) || 0);
    const discount = bill.discount_type === 'percent' ? r2(subtotal * Math.min(100, dv) / 100) : r2(Math.min(subtotal, dv));
    const taxable = subtotal - discount;
    const vat = r2(taxable * Number(s.vat_percent || 0) / 100);
    const service = bill.order_type === 'dine_in' ? r2(taxable * Number(s.service_charge_percent || 0) / 100) : 0;
    const fee = bill.order_type === 'delivery' ? Number(s.delivery_fee || 0) : 0;
    return { subtotal, discount, vat, service, fee, total: r2(taxable + vat + service + fee) };
  }

  function renderChips() {
    $('chips').innerHTML = `<button class="chip-btn ${!cat ? 'active' : ''}" data-cat="">All</button>` +
      cats.map((c) => `<button class="chip-btn ${cat === c.slug ? 'active' : ''}" data-cat="${c.slug}">${c.icon} ${esc(c.name)}</button>`).join('');
  }
  function renderTiles() {
    const q = $('search').value.trim().toLowerCase();
    const list = menu.filter((m) => (!cat || m.category === cat) && (!q || `${m.name} ${m.name_bn}`.toLowerCase().includes(q)));
    $('tiles').innerHTML = list.map((m) => {
      const l = bill.lines.find((x) => x.id === m.id);
      return `<div class="tile ${m.available ? '' : 'off'}" data-add="${m.id}" title="${esc(m.description)}">
        ${l ? `<span class="q">${l.qty}</span>` : ''}
        <div class="ph">${img(m.image, m.name, emojiFor[m.category])}</div>
        <div class="nm">${esc(m.name)}<br><small style="color:var(--muted);font-weight:400">${esc(m.name_bn)}</small></div>
        <div class="pr">${money(m.price)}</div></div>`;
    }).join('') || '<div class="empty">No items</div>';
  }
  function renderTables() {
    $('table').innerHTML = '<option value="">— Table —</option>' + tables.map((t) =>
      `<option value="${t.id}" ${String(bill.table_id) === String(t.id) ? 'selected' : ''}>${t.label} · ${t.seats} seats · ${t.zone}${t.occupied ? ' (occupied)' : ''}</option>`).join('');
  }
  function renderBill() {
    document.querySelectorAll('#type button').forEach((b) => b.classList.toggle('active', b.dataset.type === bill.order_type));
    $('table').hidden = bill.order_type !== 'dine_in';
    $('address').hidden = bill.order_type !== 'delivery';
    $('lines').innerHTML = bill.lines.length ? bill.lines.map((l, i) => `
      <div class="bl"><div><b>${esc(l.name)}</b><br><small data-note="${i}">${l.note ? '✎ ' + esc(l.note) : '+ add note'}</small></div>
        <div class="stepper"><button data-step="${i}" data-d="-1">−</button><span>${l.qty}</span><button data-step="${i}" data-d="1">+</button></div>
        <div style="text-align:right;font-weight:700">${money(l.price * l.qty)}</div><button class="x" data-del="${i}" title="Remove">✕</button></div>`).join('')
      : '<div class="empty">Tap a dish picture to start a bill</div>';
    const t = totals();
    const s = FE.state.settings;
    $('totals').innerHTML = `
      <div><span>Subtotal (${bill.lines.reduce((a, l) => a + l.qty, 0)} items)</span><span>${money(t.subtotal)}</span></div>
      ${t.discount ? `<div><span>Discount</span><span>−${money(t.discount)}</span></div>` : ''}
      ${t.service ? `<div><span>Service charge ${s.service_charge_percent}%</span><span>${money(t.service)}</span></div>` : ''}
      <div><span>VAT ${s.vat_percent}%</span><span>${money(t.vat)}</span></div>
      ${t.fee ? `<div><span>Delivery fee</span><span>${money(t.fee)}</span></div>` : ''}
      <div class="grand"><span>Total</span><span>${money(t.total)}</span></div>`;
    const isCash = bill.payment_method === 'cash';
    $('cash-box').hidden = !isCash;
    const paid = Number(bill.paid_amount) || 0;
    $('change').textContent = money(Math.max(0, paid - t.total));
    const opts = [...new Set([Math.ceil(t.total), Math.ceil(t.total / 100) * 100, Math.ceil(t.total / 500) * 500, Math.ceil(t.total / 1000) * 1000])].filter((v) => v > 0).slice(0, 4);
    $('quick').innerHTML = opts.map((v, i) => `<button class="btn ghost sm" data-cash="${v}">${i === 0 ? 'Exact ' : ''}৳${v}</button>`).join('');
    $('charge').disabled = !bill.lines.length;
    $('kot-only').disabled = !bill.lines.length;
    $('held-n').hidden = !held.length; $('held-n').textContent = held.length;
    renderTiles();
  }

  function add(id, el) {
    const m = menu.find((x) => x.id === id);
    if (!m || !m.available) return;
    const l = bill.lines.find((x) => x.id === id);
    if (l) l.qty++; else bill.lines.push({ id: m.id, name: m.name, price: m.price, qty: 1, note: '' });
    renderBill();
    if (window.gsap && el) gsap.fromTo(el, { scale: 0.94 }, { scale: 1, duration: 0.3, ease: 'back.out(3)' });
  }

  async function submit(markPaid) {
    const t = totals();
    if (bill.order_type === 'dine_in' && !bill.table_id && !confirm('No table selected. Continue without a table?')) return;
    if (markPaid && bill.payment_method === 'cash' && bill.paid_amount && Number(bill.paid_amount) < t.total) return toast('Cash received is less than the total', true);
    const body = {
      ...bill, items: bill.lines.map((l) => ({ id: l.id, qty: l.qty, note: l.note })), mark_paid: markPaid,
      paid_amount: bill.payment_method === 'cash' && bill.paid_amount ? Number(bill.paid_amount) : t.total,
    };
    $('charge').disabled = true;
    try {
      const order = await Auth.guard(api('/api/pos/orders', { method: 'POST', body }));
      lastOrder = order;
      $('done-title').textContent = markPaid ? `✅ ${order.order_no} paid — change ${money(order.change_amount)}` : `🧾 ${order.order_no} sent to kitchen (unpaid)`;
      $('done-receipt').innerHTML = `<div style="max-height:50vh;overflow:auto;border-radius:12px">${FE.receiptHTML(order)}</div>`;
      $('done-modal').classList.add('open');
      FE.printReceipt(order, markPaid ? 'bill' : 'kot');
      bill = fresh(); syncInputs(); renderBill();
      tables = await api('/api/tables'); renderTables();
    } catch (e) { toast(e.message, true); } finally { $('charge').disabled = !bill.lines.length; }
  }

  function syncInputs() {
    $('cust-name').value = bill.customer_name; $('cust-phone').value = bill.customer_phone; $('address').value = bill.address;
    $('note').value = bill.note; $('disc').value = bill.discount_value || ''; $('disc-type').value = bill.discount_type;
    $('paid').value = bill.paid_amount; $('table').value = bill.table_id;
    document.querySelector(`#pay input[value=${bill.payment_method}]`).checked = true;
  }

  function bind() {
    document.body.addEventListener('click', (e) => {
      const el = e.target.closest('[data-add]'); if (el) return add(Number(el.dataset.add), el);
      const c = e.target.closest('[data-cat]'); if (c) { cat = c.dataset.cat; renderChips(); renderTiles(); }
      const st = e.target.closest('[data-step]');
      if (st) { const l = bill.lines[st.dataset.step]; l.qty += Number(st.dataset.d); if (l.qty <= 0) bill.lines.splice(st.dataset.step, 1); renderBill(); }
      const del = e.target.closest('[data-del]'); if (del) { bill.lines.splice(del.dataset.del, 1); renderBill(); }
      const nt = e.target.closest('[data-note]');
      if (nt) {
        const l = bill.lines[nt.dataset.note];
        const inp = document.createElement('input');
        inp.className = 'input sm'; inp.placeholder = 'e.g. less spicy'; inp.value = l.note; inp.maxLength = 200;
        const done = () => { l.note = inp.value.trim(); renderBill(); };
        inp.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') done(); if (ev.key === 'Escape') renderBill(); });
        inp.addEventListener('blur', done);
        nt.replaceWith(inp); inp.focus();
      }
      const ty = e.target.closest('[data-type]'); if (ty) { bill.order_type = ty.dataset.type; renderBill(); }
      const cash = e.target.closest('[data-cash]'); if (cash) { bill.paid_amount = cash.dataset.cash; $('paid').value = bill.paid_amount; renderBill(); }
      const rc = e.target.closest('[data-recall]');
      if (rc) { bill = held.splice(Number(rc.dataset.recall), 1)[0]; localStorage.setItem('fe_held', JSON.stringify(held)); syncInputs(); renderBill(); $('held-modal').classList.remove('open'); }
      if (e.target.matches('[data-close]') || e.target.classList.contains('modal')) e.target.closest('.modal').classList.remove('open');
    });
    const field = (id, key, render = true) => $(id).addEventListener('input', (e) => { bill[key] = e.target.value; if (render) renderBill(); });
    field('cust-name', 'customer_name', false); field('cust-phone', 'customer_phone', false); field('address', 'address', false);
    field('note', 'note', false); field('table', 'table_id', false); field('disc', 'discount_value'); field('disc-type', 'discount_type'); field('paid', 'paid_amount');
    $('pay').addEventListener('change', (e) => { bill.payment_method = e.target.value; renderBill(); });
    $('search').addEventListener('input', renderTiles);
    $('clear').onclick = () => { if (!bill.lines.length || confirm('Clear this bill?')) { bill = fresh(); syncInputs(); renderBill(); } };
    $('hold').onclick = () => {
      if (bill.lines.length) { held.push({ ...bill, held_at: Date.now() }); localStorage.setItem('fe_held', JSON.stringify(held)); bill = fresh(); syncInputs(); renderBill(); toast('Bill put on hold'); return; }
      $('held-list').innerHTML = held.length ? held.map((h, i) => `<div class="cart-line" style="grid-template-columns:1fr auto">
        <div><b>${h.customer_name || 'Walk-in'}</b> · ${FE.typeLabel[h.order_type]}${h.table_id ? ' · table ' + (tables.find((t) => String(t.id) === String(h.table_id))?.label || '') : ''}<br>
        <small>${h.lines.map((l) => `${l.qty}× ${esc(l.name)}`).join(', ')} · ${new Date(h.held_at).toLocaleTimeString()}</small></div>
        <button class="btn sm" data-recall="${i}">Recall</button></div>`).join('') : '<div class="empty">No held bills</div>';
      $('held-modal').classList.add('open');
    };
    $('charge').onclick = () => submit(true);
    $('kot-only').onclick = () => submit(false);
    $('re-print').onclick = () => lastOrder && FE.printReceipt(lastOrder, 'bill');
    $('print-kot').onclick = () => lastOrder && FE.printReceipt(lastOrder, 'kot');
    $('logout').onclick = Auth.lockNow;
    document.addEventListener('keydown', (e) => {
      if (!$('lock').hidden) return;
      if (e.key === 'F2') { e.preventDefault(); $('search').focus(); }
      if (e.key === 'F9') { e.preventDefault(); if (bill.lines.length) submit(true); }
      if (e.key === 'Escape') document.querySelectorAll('.modal.open').forEach((m) => m.classList.remove('open'));
    });
    setInterval(() => ($('clock').textContent = new Date().toLocaleString('en-GB', { weekday: 'short', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', second: '2-digit' })), 1000);
  }

  FE.initTheme();
  bind();
  Auth.start(['pos'], async () => {
    $('to-kitchen').hidden = !Auth.can('kitchen');
    $('to-admin').hidden = !['dashboard', 'orders', 'reservations', 'menu', 'tables', 'settings', 'staff'].some(Auth.can);
    try {
      [, cats, menu, tables] = await Promise.all([FE.loadSettings(), api('/api/categories'), api('/api/menu?all=1'), api('/api/tables')]);
      renderChips(); renderTables(); renderBill();
      if (window.gsap) gsap.from('.tile', { opacity: 0, y: 14, stagger: 0.015, duration: 0.3 });
    } catch (e) { toast(e.message, true); }
  });
})();
