// Public website: menu browsing, click-to-add cart, online checkout, reservation, order tracking.
const Site = (() => {
  const { api, money, esc, toast, img, t } = FE;
  const emojiFor = { biryani: '🍛', curry: '🍲', fish: '🐟', 'rice-bread': '🍚', street: '🥟', kebab: '🍢', chinese: '🍜', dessert: '🍮', drinks: '🥤' };
  let menu = [];
  let cats = [];
  let activeCat = '';
  let cart = JSON.parse(localStorage.getItem('fe_cart') || '[]'); // [{id, qty}]
  let checkout = { order_type: 'delivery', payment_method: 'cod' };
  let lastOrder = null;
  let table = null; // set when the guest scanned a table QR code
  let statusTimer = null;
  const store = { get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } }, set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* */ } } };

  const byId = (id) => menu.find((m) => m.id === id);
  const name = (m) => (FE.state.lang === 'bn' ? m.name_bn : m.name);
  const saveCart = () => { localStorage.setItem('fe_cart', JSON.stringify(cart)); renderCartBadge(); };

  // ---------- render: top list ----------
  function renderTop() {
    const pop = menu.filter((m) => m.popular).sort((a, b) => b.rating - a.rating).slice(0, 3);
    if (pop.length === 3) [pop[0], pop[1]] = [pop[1], pop[0]]; // highest rated in the middle
    document.getElementById('top-list').innerHTML = pop.map((m, i) => `
      <article class="top-card glass ${i === 1 ? 'featured' : ''}" data-add="${m.id}">
        <img class="dish" src="${esc(m.image)}" alt="${esc(m.name)}" onerror="this.style.visibility='hidden'">
        <div class="rating">★ ${m.rating} <span>(${120 + m.id * 7})</span></div>
        <h3>${esc(name(m))}</h3>
        <p>${esc(m.description)}</p>
        <div class="price-row"><span class="price">${money(m.price)}</span><button class="add-dot" data-add="${m.id}" aria-label="Add">+</button></div>
      </article>`).join('');
  }

  // ---------- render: categories + menu ----------
  function renderChips() {
    document.getElementById('cat-chips').innerHTML =
      `<button class="chip-btn ${!activeCat ? 'active' : ''}" data-cat="">🍽️ ${t('all', 'All')}</button>` +
      cats.map((c) => `<button class="chip-btn ${activeCat === c.slug ? 'active' : ''}" data-cat="${c.slug}">${c.icon} ${esc(FE.state.lang === 'bn' ? c.name_bn : c.name)}</button>`).join('');
  }

  function renderMenu() {
    const qs = document.getElementById('search').value.trim().toLowerCase();
    const veg = document.getElementById('f-veg').checked;
    const mild = document.getElementById('f-mild').checked;
    const sort = document.getElementById('sort').value;
    let list = menu.filter((m) => (!activeCat || m.category === activeCat)
      && (!veg || m.is_veg) && (!mild || m.spicy === 0)
      && (!qs || `${m.name} ${m.name_bn} ${m.description}`.toLowerCase().includes(qs)));
    if (sort === 'price-asc') list.sort((a, b) => a.price - b.price);
    if (sort === 'price-desc') list.sort((a, b) => b.price - a.price);
    if (sort === 'rating') list.sort((a, b) => b.rating - a.rating);
    const grid = document.getElementById('menu-grid');
    if (!list.length) { grid.innerHTML = '<div class="empty">No dishes match your search 🍽️</div>'; return; }
    grid.innerHTML = list.map((m) => {
      const inCart = cart.find((c) => c.id === m.id);
      return `<article class="menu-card glass">
        <div class="pic" data-add="${m.id}" title="Click to add">
          <div class="tags">${m.popular ? '<span class="tag">⭐ Bestseller</span>' : ''}${m.spicy >= 2 ? '<span class="tag hot">🌶 Spicy</span>' : ''}${m.is_veg ? '<span class="tag veg">Veg</span>' : ''}</div>
          ${inCart ? `<span class="qty-pill">× ${inCart.qty}</span>` : ''}
          ${img(m.image, m.name, emojiFor[m.category])}
        </div>
        <div class="body">
          <h3>${esc(FE.state.lang === 'bn' ? m.name_bn : m.name)}</h3>
          <div class="bn">${esc(FE.state.lang === 'bn' ? m.name : m.name_bn)}</div>
          <p>${esc(m.description)}</p>
          <div class="meta"><span>★ ${m.rating}</span><span>⏱ ${m.prep_minutes} min</span>${m.spicy ? `<span>${'🌶'.repeat(m.spicy)}</span>` : ''}</div>
          <div class="price-row"><span class="price">${money(m.price)}</span><button class="add-dot" data-add="${m.id}" aria-label="Add ${esc(m.name)}">+</button></div>
        </div>
      </article>`;
    }).join('');
    if (window.gsap) gsap.from('#menu-grid .menu-card', { y: 18, opacity: 0, duration: 0.35, stagger: 0.03, ease: 'power2.out', clearProps: 'all' });
  }

  // ---------- cart ----------
  function add(id, sourceEl) {
    const m = byId(id);
    if (!m) return;
    const line = cart.find((c) => c.id === id);
    if (line) line.qty = Math.min(99, line.qty + 1); else cart.push({ id, qty: 1 });
    saveCart();
    flyToCart(sourceEl, m.image);
    toast(`${name(m)} added to your order`);
    renderMenu();
    if (document.getElementById('drawer').classList.contains('open')) renderCart();
  }
  function setQty(id, qty) {
    if (qty <= 0) cart = cart.filter((c) => c.id !== id);
    else cart.find((c) => c.id === id).qty = Math.min(99, qty);
    saveCart(); renderCart(); renderMenu();
  }
  function renderCartBadge() {
    const n = cart.reduce((a, c) => a + c.qty, 0);
    const b = document.getElementById('cart-count');
    b.textContent = FE.num(n); b.hidden = !n;
    if (window.gsap && n) gsap.fromTo('#cart-btn', { scale: 1.25 }, { scale: 1, duration: 0.4, ease: 'back.out(3)' });
  }
  function flyToCart(el, src) {
    if (!el || !window.gsap) return;
    const from = el.getBoundingClientRect();
    const to = document.getElementById('cart-btn').getBoundingClientRect();
    const f = document.createElement('img');
    f.src = src; f.className = 'fly';
    f.style.left = from.left + from.width / 2 - 30 + 'px'; f.style.top = from.top + from.height / 2 - 30 + 'px';
    document.body.append(f);
    gsap.to(f, { x: to.left - from.left - from.width / 2 + 40, y: to.top - from.top - from.height / 2 + 40, scale: 0.2, opacity: 0.6, duration: 0.7, ease: 'power2.in', onComplete: () => f.remove() });
  }

  async function renderCart() {
    const content = document.getElementById('cart-content');
    const foot = document.getElementById('cart-footer');
    cart = cart.filter((c) => byId(c.id));
    if (!cart.length) {
      content.innerHTML = `<div class="empty">🛒<br><br>${t('empty_cart', 'Your cart is empty. Tap any dish picture to add it!')}</div>`;
      foot.innerHTML = '<a href="#menu" class="btn block" id="browse">Browse menu</a>';
      foot.querySelector('#browse').onclick = closeCart;
      return;
    }
    content.innerHTML = cart.map((c) => {
      const m = byId(c.id);
      return `<div class="cart-line">${img(m.image, m.name, emojiFor[m.category])}
        <div><h4>${esc(name(m))}</h4><small>${money(m.price)} each</small></div>
        <div style="text-align:right"><div class="stepper"><button data-q="${m.id}" data-d="-1">−</button><span>${c.qty}</span><button data-q="${m.id}" data-d="1">+</button></div>
        <div style="font-weight:700;margin-top:4px">${money(m.price * c.qty)}</div></div></div>`;
    }).join('') + `
      <div class="stack" style="margin-top:18px">
        ${table ? `<div class="table-pill">🍽 Table <b>${esc(table.label)}</b> · ${esc(table.zone)} — we'll bring it to your table</div>` : `
        <div class="seg" id="type-seg">
          ${['delivery', 'takeaway', 'dine_in'].map((k) => `<button data-type="${k}" class="${checkout.order_type === k ? 'active' : ''}">${{ delivery: '🛵 Delivery', takeaway: '🥡 Pickup', dine_in: '🍽 Dine-in' }[k]}</button>`).join('')}
        </div>`}
        <div class="field"><label for="c-name">Your name${table ? ' (optional)' : ' *'}</label><input id="c-name" autocomplete="name" value="${esc(checkout.customer_name || '')}"></div>
        <div class="field"><label for="c-phone">Mobile${table ? ' (optional)' : ' *'}</label><input id="c-phone" inputmode="tel" autocomplete="tel" placeholder="01XXXXXXXXX" value="${esc(checkout.customer_phone || '')}"></div>
        ${!table && checkout.order_type === 'delivery' ? `<div class="field"><label for="c-address">Delivery address *</label><textarea id="c-address" rows="2" placeholder="House, Road, Area">${esc(checkout.address || '')}</textarea></div>` : ''}
        <div class="field"><label for="c-note">Note for kitchen</label><input id="c-note" placeholder="Less spicy, extra borhani…" value="${esc(checkout.note || '')}"></div>
        <div class="field"><label>Payment</label><div class="pay-opts pay-2">
          <label><input type="radio" name="pay" value="cod" ${checkout.payment_method !== 'bkash' ? 'checked' : ''}><span>💵 ${table ? 'Pay at table' : checkout.order_type === 'delivery' ? 'Cash on delivery' : 'Pay at counter'}<br><small>Cash, card, bKash or Nagad</small></span></label>
          <label><input type="radio" name="pay" value="bkash" ${checkout.payment_method === 'bkash' ? 'checked' : ''}><span><b class="bk">bKash</b> — pay now<br><small>${FE.state.settings.bkash_mode === 'demo' ? 'Test mode, no real money' : 'Secure bKash checkout'}</small></span></label>
        </div></div>
      </div>`;
    foot.innerHTML = '<div class="totals" id="totals">Calculating…</div><button class="btn block" id="place" style="margin-top:12px">Place order</button>';
    try {
      const q = await api('/api/orders/quote', { method: 'POST', body: { items: cart, order_type: checkout.order_type, table_token: table?.token } });
      document.getElementById('totals').innerHTML = `
        <div><span>${t('subtotal', 'Subtotal')}</span><span>${money(q.subtotal)}</span></div>
        ${q.service_charge ? `<div><span>${t('service', 'Service charge')} (${FE.state.settings.service_charge_percent}%)</span><span>${money(q.service_charge)}</span></div>` : ''}
        <div><span>${t('vat', 'VAT')} (${FE.state.settings.vat_percent}%)</span><span>${money(q.vat)}</span></div>
        ${q.delivery_fee ? `<div><span>${t('delivery', 'Delivery fee')}</span><span>${money(q.delivery_fee)}</span></div>` : ''}
        <div class="grand"><span>${t('total', 'Total')}</span><span>${money(q.total)}</span></div>`;
      document.getElementById('place').textContent = `${checkout.payment_method === 'bkash' ? 'Order & pay with bKash' : t('checkout', 'Place order')} · ${money(q.total)}`;
    } catch (e) { toast(e.message, true); }
  }

  function readCheckoutForm() {
    const v = (id) => document.getElementById(id)?.value.trim();
    Object.assign(checkout, {
      customer_name: v('c-name') ?? checkout.customer_name,
      customer_phone: v('c-phone') ?? checkout.customer_phone,
      address: v('c-address') ?? checkout.address,
      note: v('c-note') ?? checkout.note,
      payment_method: document.querySelector('input[name=pay]:checked')?.value || checkout.payment_method,
    });
  }

  async function placeOrder(btn) {
    readCheckoutForm();
    btn.disabled = true;
    try {
      const body = { ...checkout, items: cart };
      if (table) { body.table_token = table.token; body.order_type = 'dine_in'; }
      const order = await api('/api/orders', { method: 'POST', body });
      cart = []; saveCart(); closeCart(); renderMenu();
      store.set('fe_last_order', { no: order.order_no, key: order.public_key, phone: order.customer_phone });
      if (order.payment_method === 'bkash') return payWithBkash(order.order_no, order.public_key);
      showOrder(order, '🎉 Order placed!', table ? 'Your food will come to your table. Pay at the table when you are done.' : "We'll call you to confirm. Save your order number to track it.");
    } catch (e) { toast(e.message, true); } finally { btn.disabled = false; }
  }

  // Send the guest to bKash checkout (or the test simulator); bKash brings them back with ?pay=…
  async function payWithBkash(no, key) {
    try {
      toast('Opening bKash…');
      const { url } = await api('/api/payments/bkash/create', { method: 'POST', body: { order_no: no, key } });
      location.href = url;
    } catch (e) {
      toast(e.message, true);
      const o = await api(`/api/orders/track/${encodeURIComponent(no)}?key=${encodeURIComponent(key)}`).catch(() => null);
      if (o) showOrder(o, 'Order placed — payment not done', 'You can try bKash again or pay at the counter.');
    }
  }

  // Receipt + live status in one modal; refreshes every 15 s while open
  function showOrder(order, title, text) {
    lastOrder = order;
    document.getElementById('receipt-title').textContent = title;
    document.getElementById('receipt-text').textContent = text;
    renderOrderStatus(order);
    openModal('receipt-modal');
    if (window.gsap) gsap.from('#receipt-modal .box', { scale: 0.85, opacity: 0, duration: 0.4, ease: 'back.out(1.6)' });
    clearInterval(statusTimer);
    const key = store.get('fe_last_order')?.key;
    if (key) {
      statusTimer = setInterval(async () => {
        if (!document.getElementById('receipt-modal').classList.contains('open')) return clearInterval(statusTimer);
        const o = await api(`/api/orders/track/${encodeURIComponent(order.order_no)}?key=${encodeURIComponent(key)}`).catch(() => null);
        if (o) renderOrderStatus(o);
      }, 15000);
    }
  }
  function renderOrderStatus(o) {
    lastOrder = o;
    const key = store.get('fe_last_order')?.key;
    document.getElementById('order-status').innerHTML = statusBar(o) + (o.payment_status !== 'paid' && o.status !== 'cancelled' && key
      ? `<button class="btn block" style="margin-top:10px" id="pay-again"><b>bKash</b> — pay ${money(o.total)} now</button>` : '');
    document.getElementById('receipt-view').innerHTML = FE.receiptHTML(o);
    const again = document.getElementById('pay-again');
    if (again) again.onclick = () => payWithBkash(o.order_no, key);
  }

  const openCart = () => { document.getElementById('drawer').classList.add('open'); document.getElementById('overlay').classList.add('open'); renderCart(); };
  const closeCart = () => { readCheckoutForm(); document.getElementById('drawer').classList.remove('open'); document.getElementById('overlay').classList.remove('open'); };
  const openModal = (id) => document.getElementById(id).classList.add('open');

  // ---------- tracking ----------
  const steps = ['pending', 'preparing', 'ready', 'served', 'completed'];
  const stepName = { pending: 'Received', preparing: 'Cooking', ready: 'Ready', served: 'Served', completed: 'Done' };
  function statusBar(o) {
    const idx = steps.indexOf(o.status);
    if (o.status === 'cancelled') return '<b>❌ This order was cancelled.</b>';
    return `<b>${esc(o.order_no)}</b> — ${money(o.total)} · ${o.payment_status === 'paid' ? '✅ Paid' : 'Not paid yet'}
      <div class="steps">${steps.map((s, i) => `<div class="${i <= idx ? 'on' : ''}"><i></i>${stepName[s]}</div>`).join('')}</div>`;
  }
  async function track(no, phone) {
    const box = document.getElementById('track-result');
    const last = store.get('fe_last_order');
    const byKey = last && last.no === no.trim().toUpperCase() && last.key;
    try {
      const o = await api(`/api/orders/track/${encodeURIComponent(no.trim())}?${byKey ? 'key=' + encodeURIComponent(last.key) : 'phone=' + encodeURIComponent(phone)}`);
      box.innerHTML = statusBar(o);
    } catch (e) { box.innerHTML = `<span style="color:#b42318">${esc(e.message)}</span>`; }
  }

  // ---------- table QR mode ----------
  async function initTable() {
    const qs = new URLSearchParams(location.search);
    const token = qs.get('table') || (location.hash.match(/^#table-([a-f0-9]+)$/) || [])[1];
    if (!token) return;
    try {
      const tb = await api('/api/tables/by-token/' + encodeURIComponent(token));
      table = { ...tb, token };
      checkout.order_type = 'dine_in';
      document.body.classList.add('table-mode');
      const bar = document.getElementById('table-bar');
      bar.hidden = false;
      bar.innerHTML = `<span>🍽 You're at <b>Table ${esc(tb.label)}</b> · ${esc(tb.zone)}</span><a href="#menu" class="btn sm">See menu &amp; order</a>`;
      document.querySelector('.hero h1').innerHTML = `Welcome to Table ${esc(tb.label)} 👋`;
      document.querySelector('.hero p').textContent = 'Tap any dish photo to add it, then press the cart. Your food comes straight to your table — pay now with bKash or at the table.';
    } catch (e) { toast(e.message, true); }
  }
  // Back from bKash: ?order=FE-1234&key=…&pay=success|failed|cancelled
  async function handleReturn() {
    const qs = new URLSearchParams(location.search);
    const no = qs.get('order'); const key = qs.get('key'); const pay = qs.get('pay');
    if (!no || !key) return;
    store.set('fe_last_order', { no, key });
    const clean = table ? `?table=${encodeURIComponent(table.token)}` : location.pathname;
    history.replaceState(null, '', clean);
    try {
      const o = await api(`/api/orders/track/${encodeURIComponent(no)}?key=${encodeURIComponent(key)}`);
      if (pay === 'success' && o.payment_status === 'paid') showOrder(o, '✅ Payment successful', 'Thank you! Your order is confirmed and paid.');
      else showOrder(o, pay === 'cancelled' ? 'Payment cancelled' : '⚠️ Payment did not go through', 'Your order is saved. Try bKash again, or pay at the counter / table.');
    } catch (e) { toast(e.message, true); }
  }

  // ---------- animations ----------
  function animate() {
    if (!window.gsap) return;
    gsap.registerPlugin(ScrollTrigger);
    const mm = gsap.matchMedia();
    mm.add('(prefers-reduced-motion: no-preference)', () => {
      gsap.timeline({ defaults: { ease: 'power3.out' } })
        .from('.nav', { y: -40, opacity: 0, duration: 0.6 })
        .from('.hero h1', { y: 40, opacity: 0, duration: 0.8 }, '-=0.3')
        .from('.hero p, .hero .cta, .hero-stats', { y: 24, opacity: 0, stagger: 0.12, duration: 0.6 }, '-=0.5')
        .from('.hero-img .plate', { scale: 0.6, rotate: -60, opacity: 0, duration: 1.1, ease: 'back.out(1.2)' }, '-=1')
        .from('.hero-img .chip', { scale: 0, opacity: 0, stagger: 0.15, duration: 0.5, ease: 'back.out(2)' }, '-=0.4');
      gsap.to('.hero-img .plate', { rotate: 360, duration: 90, repeat: -1, ease: 'none' });
      gsap.to('.backdrop .b1', { x: 80, y: 40, duration: 12, yoyo: true, repeat: -1, ease: 'sine.inOut' });
      gsap.to('.backdrop .b2', { x: -60, y: -50, duration: 14, yoyo: true, repeat: -1, ease: 'sine.inOut' });
      gsap.to('.backdrop .b3', { x: 70, y: -30, duration: 16, yoyo: true, repeat: -1, ease: 'sine.inOut' });
      gsap.utils.toArray('.reveal').forEach((el) => gsap.from(el, { y: 40, opacity: 0, duration: 0.8, ease: 'power2.out', scrollTrigger: { trigger: el, start: 'top 88%' } }));
      gsap.utils.toArray('.title').forEach((el) => gsap.from(el, { y: 30, opacity: 0, duration: 0.7, scrollTrigger: { trigger: el, start: 'top 90%' } }));
    });
  }
  function animateTop() {
    if (!window.gsap || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    gsap.from('.top-card', { y: 60, opacity: 0, stagger: 0.15, duration: 0.8, ease: 'power3.out', scrollTrigger: { trigger: '#top-list', start: 'top 85%' } });
    gsap.from('.top-card .dish', { rotate: -120, duration: 1.2, stagger: 0.15, ease: 'power2.out', scrollTrigger: { trigger: '#top-list', start: 'top 85%' } });
  }

  // ---------- init ----------
  async function init() {
    FE.initTheme();
    FE.initLang(() => { renderChips(); renderTop(); renderMenu(); if (document.getElementById('drawer').classList.contains('open')) renderCart(); renderCartBadge(); });
    document.getElementById('year').textContent = new Date().getFullYear();
    const d = document.querySelector('#reserve-form [name=date]');
    d.min = new Date().toISOString().slice(0, 10); d.value = d.min;
    animate();

    try {
      const [s, c, m] = await Promise.all([FE.loadSettings(), api('/api/categories'), api('/api/menu')]);
      cats = c; menu = m;
      document.getElementById('open-hours').textContent = '🕐 ' + s.open_hours;
      document.getElementById('contact-line').textContent = '📞 ' + s.phone + ' · ✉️ ' + s.email;
      document.getElementById('f-address').textContent = s.address;
    } catch (e) { toast('Could not load menu: ' + e.message, true); }
    await initTable();
    renderChips(); renderTop(); renderMenu(); renderCartBadge(); animateTop();
    handleReturn();

    document.body.addEventListener('click', (e) => {
      const a = e.target.closest('[data-add]');
      if (a) { e.stopPropagation(); add(Number(a.dataset.add), a.querySelector('img') || a); return; }
      const chip = e.target.closest('[data-cat]');
      if (chip) { activeCat = chip.dataset.cat; renderChips(); renderMenu(); }
      const q = e.target.closest('[data-q]');
      if (q) { const line = cart.find((c) => c.id === Number(q.dataset.q)); readCheckoutForm(); setQty(line.id, line.qty + Number(q.dataset.d)); }
      const ty = e.target.closest('[data-type]');
      if (ty) { readCheckoutForm(); checkout.order_type = ty.dataset.type; renderCart(); }
      if (e.target.id === 'place') placeOrder(e.target);
      if (e.target.matches('[data-close]') || e.target.classList.contains('modal')) e.target.closest('.modal').classList.remove('open');
      const pay = e.target.closest('input[name=pay]');
      if (pay) { readCheckoutForm(); checkout.payment_method = pay.value; renderCart(); }
    });
    ['search', 'f-veg', 'f-mild', 'sort'].forEach((id) => document.getElementById(id).addEventListener('input', renderMenu));
    document.getElementById('cart-btn').onclick = openCart;
    document.getElementById('close-cart').onclick = closeCart;
    document.getElementById('overlay').onclick = closeCart;
    document.getElementById('menu-toggle').onclick = () => document.getElementById('nav-links').classList.toggle('open');
    document.querySelectorAll('#nav-links a').forEach((a) => a.addEventListener('click', () => document.getElementById('nav-links').classList.remove('open')));
    document.getElementById('print-btn').onclick = () => lastOrder && FE.printReceipt(lastOrder);

    document.getElementById('track-link').onclick = (e) => {
      e.preventDefault();
      const last = store.get('fe_last_order');
      const f = document.getElementById('track-form');
      if (last) { f.no.value = last.no; f.phone.value = last.phone || ''; track(last.no, last.phone || ''); }
      openModal('track-modal');
    };
    document.getElementById('track-form').onsubmit = (e) => { e.preventDefault(); track(e.target.no.value, e.target.phone.value); };

    document.getElementById('reserve-form').onsubmit = async (e) => {
      e.preventDefault();
      const body = Object.fromEntries(new FormData(e.target));
      try {
        const r = await api('/api/reservations', { method: 'POST', body });
        toast(`✅ Table request #${r.id} received for ${r.guests} guests. We'll call ${r.phone} to confirm.`);
        e.target.reset(); e.target.date.value = new Date().toISOString().slice(0, 10);
      } catch (err) { toast(err.message, true); }
    };

    // highlight nav link of the section in view
    const links = [...document.querySelectorAll('#nav-links a[href^="#"]')].filter((a) => a.getAttribute('href').length > 1);
    const io = new IntersectionObserver((entries) => entries.forEach((en) => {
      if (en.isIntersecting) links.forEach((a) => a.classList.toggle('active', a.getAttribute('href') === '#' + en.target.id));
    }), { rootMargin: '-45% 0px -50% 0px' });
    ['home', 'menu', 'about', 'reserve'].forEach((id) => io.observe(document.getElementById(id)));
  }

  return { init, pickCategory: (c) => { activeCat = c; renderChips(); renderMenu(); } };
})();
Site.init();
