// bKash Tokenized Checkout (v1.2.0-beta).
// Flow: grant token → create payment (get bkashURL) → customer pays in bKash → bKash redirects to our
// callback with paymentID & status → we execute the payment → order marked paid.
//
// .env:
//   BKASH_MODE=sandbox | live          (leave unset to use the built-in test simulator, no real money)
//   BKASH_APP_KEY=...  BKASH_APP_SECRET=...  BKASH_USERNAME=...  BKASH_PASSWORD=...
// Credentials come from your bKash merchant account (bKash PGW onboarding).
const crypto = require('crypto');

const BASE = {
  sandbox: 'https://tokenized.sandbox.bka.sh/v1.2.0-beta',
  live: 'https://tokenized.pay.bka.sh/v1.2.0-beta',
};

function mode() {
  const m = process.env.BKASH_MODE;
  const hasCreds = ['BKASH_APP_KEY', 'BKASH_APP_SECRET', 'BKASH_USERNAME', 'BKASH_PASSWORD'].every((k) => process.env[k]);
  return (m === 'sandbox' || m === 'live') && hasCreds ? m : 'demo';
}

let cachedToken = null; // { token, exp }

async function call(path, body, headers = {}) {
  const res = await fetch(BASE[mode()] + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json', ...headers },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.statusMessage || data.errorMessage || `bKash HTTP ${res.status}`);
  return data;
}

async function token() {
  if (cachedToken && cachedToken.exp > Date.now()) return cachedToken.token;
  const d = await call('/tokenized/checkout/token/grant',
    { app_key: process.env.BKASH_APP_KEY, app_secret: process.env.BKASH_APP_SECRET },
    { username: process.env.BKASH_USERNAME, password: process.env.BKASH_PASSWORD });
  if (!d.id_token) throw new Error(d.statusMessage || 'bKash token grant failed');
  cachedToken = { token: d.id_token, exp: Date.now() + ((Number(d.expires_in) || 3600) - 120) * 1000 };
  return cachedToken.token;
}

const authHeaders = async () => ({ Authorization: await token(), 'X-APP-Key': process.env.BKASH_APP_KEY });

// Returns { paymentID, url } — send the customer's browser to url.
async function createPayment({ amount, invoice, payerReference, callbackURL }) {
  if (mode() === 'demo') {
    const paymentID = 'DEMO' + crypto.randomBytes(8).toString('hex').toUpperCase();
    return { paymentID, url: `/pay-demo.html?paymentID=${paymentID}&amount=${amount}&invoice=${encodeURIComponent(invoice)}&callback=${encodeURIComponent(callbackURL)}`, raw: { demo: true } };
  }
  const d = await call('/tokenized/checkout/create', {
    mode: '0011', payerReference: payerReference || invoice, callbackURL,
    amount: Number(amount).toFixed(2), currency: 'BDT', intent: 'sale', merchantInvoiceNumber: invoice,
  }, await authHeaders());
  if (!d.paymentID || !d.bkashURL) throw new Error(d.statusMessage || 'bKash create payment failed');
  return { paymentID: d.paymentID, url: d.bkashURL, raw: d };
}

// Returns { ok, trxID, raw }
async function executePayment(paymentID) {
  if (mode() === 'demo') {
    if (!paymentID.startsWith('DEMO')) return { ok: false, raw: { error: 'not a demo payment' } };
    return { ok: true, trxID: 'TEST' + crypto.randomBytes(4).toString('hex').toUpperCase(), raw: { demo: true } };
  }
  let d = await call('/tokenized/checkout/execute', { paymentID }, await authHeaders());
  // If execute timed out on bKash's side, query the status once.
  if (!d.transactionStatus) d = await call('/tokenized/checkout/payment/status', { paymentID }, await authHeaders());
  return { ok: d.transactionStatus === 'Completed', trxID: d.trxID, raw: d };
}

module.exports = { mode, createPayment, executePayment };
