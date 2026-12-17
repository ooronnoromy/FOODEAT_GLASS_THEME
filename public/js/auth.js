// Staff PIN login shared by POS and admin.
// Each staff member has their own PIN; the server decides which pages they may open.
const Auth = (() => {
  let pin = '';
  let user = null;
  const PAGES = { pos: 'pos.html', kitchen: 'kitchen.html', dashboard: 'admin.html#dashboard', orders: 'admin.html#orders', reservations: 'admin.html#reservations', menu: 'admin.html#menu', tables: 'admin.html#tables', settings: 'admin.html#settings', staff: 'admin.html#staff' };
  const LABELS = { pos: '💳 POS / Billing', kitchen: '👨‍🍳 Kitchen screen', dashboard: '📊 Dashboard', orders: '🧾 Orders', reservations: '📅 Reservations', menu: '🍛 Menu', tables: '🔳 Tables & QR', settings: '⚙️ Settings', staff: '👥 Staff' };

  function show() {
    const lock = document.getElementById('lock');
    lock.hidden = false;
    const pad = document.getElementById('pad');
    pad.innerHTML = [1, 2, 3, 4, 5, 6, 7, 8, 9, '⌫', 0, '✓'].map((k) => `<button type="button" data-k="${k}" aria-label="${k === '⌫' ? 'Delete' : k === '✓' ? 'Log in' : k}">${k}</button>`).join('');
    const dots = () => (document.getElementById('dots').textContent = '•'.repeat(pin.length) || ' ');
    const submit = async () => {
      try {
        const { token } = await FE.api('/api/auth/login', { method: 'POST', body: { pin } });
        localStorage.setItem('fe_token', token);
        pin = ''; dots();
        await boot();
      } catch (e) {
        pin = ''; dots(); FE.toast(e.message, true);
        if (window.gsap) gsap.fromTo('.pin', { x: -12 }, { x: 0, duration: 0.5, ease: 'elastic.out(1,0.3)' });
      }
    };
    const press = (k) => {
      if (k === '⌫') pin = pin.slice(0, -1);
      else if (k === '✓' || k === 'Enter') return submit();
      else if (/^\d$/.test(k) && pin.length < 8) pin += k;
      dots();
    };
    pad.onclick = (e) => { const b = e.target.closest('[data-k]'); if (b) press(b.dataset.k); };
    document.onkeydown = (e) => { if (!lock.hidden) { if (e.key === 'Backspace') press('⌫'); else press(e.key); } };
  }

  // Shown when someone logs in to a page they were not given
  function noAccess() {
    const lock = document.getElementById('lock');
    lock.hidden = false;
    const links = user.permissions.map((p) => `<a class="btn ghost" href="${PAGES[p]}">${LABELS[p]}</a>`).join('');
    lock.querySelector('.pin').innerHTML = `<h3 style="margin-top:0">Hi ${FE.esc(user.name)} 👋</h3>
      <p>You don't have access to this page. Ask the admin if you need it.</p>
      ${links ? `<p style="font-size:.85rem;color:var(--muted)">Pages you can open:</p><div class="stack">${links}</div>` : '<p>No pages are given to you yet.</p>'}
      <button class="btn ghost block" style="margin-top:12px" onclick="Auth.lockNow()">Log out</button>`;
  }

  let need = null; let onReady = null;
  async function boot() {
    try { user = await FE.api('/api/auth/me'); } catch { localStorage.removeItem('fe_token'); user = null; return show(); }
    document.querySelectorAll('[data-user-name]').forEach((el) => (el.textContent = user.name + (user.role === 'admin' ? ' · Admin' : '')));
    if (need && !need.some((p) => user.permissions.includes(p))) return noAccess();
    document.getElementById('lock').hidden = true;
    onReady(user);
  }

  // need: list of permissions, any one of which opens this page
  async function start(needPerms, ready) {
    need = needPerms; onReady = ready;
    if (localStorage.getItem('fe_token')) return boot();
    show();
  }
  function lockNow() { localStorage.removeItem('fe_token'); location.reload(); }
  // Any 401 later → show the lock again
  async function guard(promise) {
    try { return await promise; } catch (e) { if (e.status === 401) lockNow(); throw e; }
  }
  const can = (p) => !!user && (user.role === 'admin' || user.permissions.includes(p));
  return { start, lockNow, guard, can, get user() { return user; }, LABELS };
})();
