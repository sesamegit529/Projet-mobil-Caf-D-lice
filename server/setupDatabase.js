const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { promisify } = require('node:util');

const { loadEnv } = require('./env');

loadEnv();

const { createPool } = require('./db');

async function main() {
  const schemaPath = path.join(__dirname, 'schema.sql');
  const schema = fs.readFileSync(schemaPath, 'utf8');
  const databaseName = process.env.MYSQL_DATABASE || 'projetmenu';
  const adminPool = createPool({ withDatabase: false });

  await adminPool.query(
    `create database if not exists ${quoteIdentifier(databaseName)}
      default character set utf8mb4
      default collate utf8mb4_unicode_ci`,
  );
  await adminPool.end();

  const appPool = createPool();
  await appPool.query(schema);
  await ensureAdmin(appPool);
  await ensureCashier(appPool);
  await appPool.end();

  console.log('XAMPP MySQL schema and seed data are ready.');
}

async function ensureCashier(appPool) {
  const email = String(process.env.CASHIER_EMAIL || 'caisse@cafedelice.tn').trim().toLowerCase();
  const password = String(process.env.CASHIER_PASSWORD || 'Caisse123!');
  const passwordHash = await makePasswordHash(password);
  await appPool.execute(
    `insert into users (full_name, email, phone, password_hash, role)
     values ('Caisse', ?, '00000000', ?, 'cashier')
     on duplicate key update role = 'cashier'`,
    [email, passwordHash],
  );
  console.log(`Cashier account ready: ${email}`);
}

async function ensureAdmin(appPool) {
  const email = String(process.env.ADMIN_EMAIL || 'admin@cafedelice.tn').trim().toLowerCase();
  const password = String(process.env.ADMIN_PASSWORD || 'Admin123!');
  const passwordHash = await makePasswordHash(password);

  await appPool.execute(
    `insert into users (full_name, email, phone, password_hash, role)
     values ('Administrateur', ?, '00000000', ?, 'admin')
     on duplicate key update role = 'admin'`,
    [email, passwordHash],
  );
  console.log(`Admin account ready: ${email}`);
}

async function makePasswordHash(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = await promisify(crypto.scrypt)(password, salt, 64);
  return `${salt}:${derived.toString('hex')}`;
}

main().catch(async (error) => {
  console.error(error.message || error.code || error);
  process.exit(1);
});

function quoteIdentifier(value) {
  const identifier = String(value);

  if (!/^[a-zA-Z0-9_]+$/.test(identifier)) {
    throw new Error('MYSQL_DATABASE can contain only letters, numbers, and underscores.');
  }

  return `\`${identifier}\``;
}
