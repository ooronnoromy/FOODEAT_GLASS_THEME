// PIN hashing with scrypt (built into Node, no extra dependency).
const crypto = require('crypto');

function hashPin(pin) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(String(pin), salt, 32).toString('hex');
  return `${salt}:${hash}`;
}

function verifyPin(pin, stored) {
  const [salt, hash] = String(stored || '').split(':');
  if (!salt || !hash) return false;
  const test = crypto.scryptSync(String(pin), salt, 32);
  return crypto.timingSafeEqual(test, Buffer.from(hash, 'hex'));
}

const validPin = (pin) => /^\d{4,8}$/.test(String(pin || ''));

// Pages a staff member can be given. Admins always have all of them.
const PERMISSIONS = {
  dashboard: 'Dashboard & sales reports',
  pos: 'POS / billing',
  kitchen: 'Kitchen screen',
  orders: 'Orders',
  reservations: 'Reservations',
  menu: 'Menu management',
  tables: 'Tables & QR codes',
  settings: 'Settings',
  staff: 'Staff accounts',
};

module.exports = { hashPin, verifyPin, validPin, PERMISSIONS };
