// Shared helpers for the public site, POS and admin pages.
const FE = (() => {
  const state = { settings: {}, lang: localStorage.getItem('fe_lang') || 'en' };

  async function api(path, opts = {}) {
    const headers = { 'Content-Type': 'application/json', ...(opts.headers || {}) };
    const token = localStorage.getItem('fe_token');
    if (token) headers.Authorization = 'Bearer ' + token;
    const res = await fetch(path, { ...opts, headers, body: opts.body && typeof opts.body !== 'string' ? JSON.stringify(opts.body) : opts.body });
    if (res.status === 204) return null;
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const err = new Error(data.error || `Request failed (${res.status})`);
      err.status = res.status;
      throw err;
    }
    return data;
  }

  const bnDigits = (s) => String(s).replace(/\d/g, (d) => '০১২৩৪৫৬৭৮৯'[d]);
  const num = (n, dec = 0) => {
    const s = Number(n || 0).toLocaleString('en-IN', { minimumFractionDigits: dec, maximumFractionDigits: 2 });
    return state.lang === 'bn' ? bnDigits(s) : s;
  };
  const money = (n) => `৳${num(n, 0)}`;
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  function toast(msg, isErr) {
    let box = document.querySelector('.toasts');
    if (!box) { box = document.createElement('div'); box.className = 'toasts'; document.body.append(box); }
    const t = document.createElement('div');
    t.className = 'toast' + (isErr ? ' err' : '');
    t.textContent = msg;
    box.append(t);
    setTimeout(() => t.remove(), 3200);
  }

  // Image with emoji fallback when a photo is missing
  function img(src, alt, emoji = '🍽️') {
    return `<img src="${esc(src)}" alt="${esc(alt)}" loading="lazy" onerror="this.outerHTML='<div class=&quot;img-fallback&quot;>${emoji}</div>'">`;
  }

  // ---------- theme ----------
  function initTheme() {
    const saved = localStorage.getItem('fe_theme');
    if (saved) document.documentElement.dataset.theme = saved;
    document.querySelectorAll('[data-theme-toggle]').forEach((b) => {
      const sync = () => (b.textContent = document.documentElement.dataset.theme === 'dark' ? '☀️' : '🌙');
      sync();
      b.addEventListener('click', () => {
        const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
        document.documentElement.dataset.theme = next;
        localStorage.setItem('fe_theme', next);
        sync();
      });
    });
  }

  // ---------- language ----------
  const dict = {
    bn: {
      home: 'হোম', menu: 'মেনু', about: 'আমাদের কথা', reserve: 'বুকিং', track: 'অর্ডার ট্র্যাক',
      hero_title: 'সুস্বাদু খাবার <em>আপনার</em> অপেক্ষায়',
      hero_text: 'পুরান ঢাকার কাচ্চি থেকে পদ্মার ইলিশ — খাঁটি দেশি স্বাদ, অভিজ্ঞ বাবুর্চির হাতে, প্রতিদিন তাজা রান্না।',
      food_menu: 'ফুড মেনু', book_table: 'টেবিল বুক করুন', top_list: 'সেরা তালিকা', mainstay: 'আমাদের জনপ্রিয় খাবার',
      full_menu: 'আমাদের মেনু', full_menu_sub: 'ছবিতে ক্লিক করে খাবার যোগ করুন', search: 'খাবার খুঁজুন…', all: 'সব',
      veg_only: 'নিরামিষ', not_spicy: 'ঝাল ছাড়া', services: 'আমাদের সেবা', cart: 'আপনার অর্ডার', checkout: 'অর্ডার করুন',
      empty_cart: 'আপনার কার্ট খালি। মেনু থেকে খাবার যোগ করুন!', subtotal: 'সাবটোটাল', vat: 'ভ্যাট', service: 'সার্ভিস চার্জ',
      delivery: 'ডেলিভারি চার্জ', discount: 'ছাড়', total: 'সর্বমোট', reserve_title: 'টেবিল বুক করুন', reviews: 'অতিথিদের মতামত',
    },
  };
  const t = (key, fallback) => (state.lang === 'bn' && dict.bn[key]) || fallback;
  function applyLang() {
    document.documentElement.lang = state.lang;
    document.querySelectorAll('[data-i18n]').forEach((el) => {
      if (!el.dataset.en) el.dataset.en = el.innerHTML;
      el.innerHTML = state.lang === 'bn' ? dict.bn[el.dataset.i18n] || el.dataset.en : el.dataset.en;
    });
    document.querySelectorAll('[data-i18n-ph]').forEach((el) => {
      if (!el.dataset.enPh) el.dataset.enPh = el.placeholder;
      el.placeholder = state.lang === 'bn' ? dict.bn[el.dataset.i18nPh] || el.dataset.enPh : el.dataset.enPh;
    });
    document.querySelectorAll('[data-lang-toggle]').forEach((b) => (b.textContent = state.lang === 'bn' ? 'EN' : 'বাং'));
  }
  function initLang(onChange) {
    applyLang();
    document.querySelectorAll('[data-lang-toggle]').forEach((b) => b.addEventListener('click', () => {
      state.lang = state.lang === 'bn' ? 'en' : 'bn';
      localStorage.setItem('fe_lang', state.lang);
      applyLang();
      onChange && onChange();
    }));
  }

  // ---------- receipt ----------
  const typeLabel = { dine_in: 'Dine-in', takeaway: 'Takeaway', delivery: 'Home Delivery' };
  const payLabel = { cash: 'Cash', bkash: 'bKash', nagad: 'Nagad', rocket: 'Rocket', card: 'Card', cod: 'Pay at counter / on delivery' };
  const pad = (n) => Number(n).toFixed(2);

  function receiptHTML(o, s = state.settings, kind = 'bill') {
    const d = new Date(o.created_at);
    const when = d.toLocaleDateString('en-GB') + ' ' + d.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' });
    if (kind === 'kot') {
      return `<div class="receipt">
        <div class="c"><h2>KITCHEN ORDER</h2><div>${esc(o.order_no)} · ${esc(typeLabel[o.order_type])}${o.table_label ? ' · Table ' + esc(o.table_label) : ''}</div><div>${when}</div></div><hr>
        <table>${o.items.map((i) => `<tr><td class="big">${i.qty} ×</td><td class="big">${esc(i.name)}${i.note ? `<br><small>» ${esc(i.note)}</small>` : ''}</td></tr>`).join('')}</table>
        ${o.note ? `<hr><div>Note: ${esc(o.note)}</div>` : ''}<hr><div class="c">Items: ${o.items.reduce((a, i) => a + i.qty, 0)}</div></div>`;
    }
    const row = (label, val, cls = '') => `<tr class="${cls}"><td>${label}</td><td class="r">${val}</td></tr>`;
    return `<div class="receipt">
      <div class="c"><h2>${esc((s.restaurant_name || 'FoodEat').toUpperCase())}</h2>
        <div>${esc(s.tagline || '')}</div><div>${esc(s.address || '')}</div><div>Tel: ${esc(s.phone || '')}</div>
        ${s.bin ? `<div>VAT Reg (BIN): ${esc(s.bin)}</div>` : ''}</div>
      <hr><div class="c"><b>${o.payment_status === 'paid' ? 'TAX INVOICE' : 'BILL / ORDER COPY'}</b></div>
      <table>
        ${row('Invoice', esc(o.order_no))}${row('Date', when)}${row('Type', esc(typeLabel[o.order_type] || o.order_type))}
        ${o.table_label ? row('Table', esc(o.table_label)) : ''}
        ${o.customer_name ? row('Customer', esc(o.customer_name)) : ''}${o.customer_phone ? row('Phone', esc(o.customer_phone)) : ''}
        ${o.served_by ? row('Served by', esc(o.served_by)) : ''}${o.source === 'qr' ? row('Ordered via', 'Table QR') : ''}
      </table>
      ${o.address ? `<div>Addr: ${esc(o.address)}</div>` : ''}
      <hr><table><tr><td><b>Item</b></td><td class="r"><b>Qty</b></td><td class="r"><b>Amount</b></td></tr>
        ${o.items.map((i) => `<tr><td>${esc(i.name)}<br><small>@ ${pad(i.unit_price)}</small></td><td class="r">${i.qty}</td><td class="r">${pad(i.line_total)}</td></tr>`).join('')}
      </table><hr><table>
        ${row('Subtotal', pad(o.subtotal))}
        ${o.discount > 0 ? row('Discount', '-' + pad(o.discount)) : ''}
        ${o.service_charge > 0 ? row(`Service Charge (${s.service_charge_percent}%)`, pad(o.service_charge)) : ''}
        ${row(`VAT (${s.vat_percent}%)`, pad(o.vat))}
        ${o.delivery_fee > 0 ? row('Delivery Fee', pad(o.delivery_fee)) : ''}
        ${row('<b class="big">TOTAL (BDT)</b>', `<b class="big">${pad(o.total)}</b>`)}
      </table><hr><table>
        ${row('Payment', esc(payLabel[o.payment_method] || o.payment_method))}
        ${o.payment_status === 'paid' ? row('Paid', pad(o.paid_amount)) + (o.change_amount > 0 ? row('Change', pad(o.change_amount)) : '') : row('Status', 'UNPAID')}
        ${(o.payments || []).map((p) => row(p.mode === 'demo' ? 'bKash TrxID (TEST)' : 'bKash TrxID', esc(p.trx_id || ''))).join('')}
      </table><hr>
      <div class="c">${esc(s.receipt_footer || 'Thank you!')}</div>
      <div class="barcode">*${esc(o.order_no)}*</div>
      <div class="c"><small>Powered by FoodEat POS</small></div></div>`;
  }

  function printReceipt(order, kind = 'bill') {
    let area = document.getElementById('print-area');
    if (!area) { area = document.createElement('div'); area.id = 'print-area'; document.body.append(area); }
    area.innerHTML = receiptHTML(order, state.settings, kind);
    setTimeout(() => window.print(), 50);
  }

  // Print a full A4 page (QR table cards); receipts use the 80 mm page
  function printSheet(html) {
    let area = document.getElementById('print-area');
    if (!area) { area = document.createElement('div'); area.id = 'print-area'; document.body.append(area); }
    area.innerHTML = html;
    setTimeout(() => window.print(), 80);
  }

  // Upload a photo (JPG / PNG blob) and get back its URL
  async function upload(path, blob) {
    const headers = { 'Content-Type': blob.type };
    const token = localStorage.getItem('fe_token');
    if (token) headers.Authorization = 'Bearer ' + token;
    const res = await fetch(path, { method: 'POST', headers, body: blob });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) { const e = new Error(data.error || `Upload failed (${res.status})`); e.status = res.status; throw e; }
    return data;
  }

  async function loadSettings() {
    state.settings = await api('/api/settings');
    return state.settings;
  }

  return { api, money, num, esc, toast, img, initTheme, initLang, t, state, receiptHTML, printReceipt, printSheet, upload, loadSettings, typeLabel, payLabel };
})();
