const http = require('node:http');
const crypto = require('node:crypto');
const { promisify } = require('node:util');
const nodemailer = require('nodemailer');
const { URL } = require('node:url');

const { loadEnv } = require('./env');

loadEnv();

const { pool } = require('./db');

const port = Number(process.env.API_PORT) || 3001;
const scrypt = promisify(crypto.scrypt);

const server = http.createServer(async (request, response) => {
  setCorsHeaders(response);

  if (request.method === 'OPTIONS') {
    response.writeHead(204);
    response.end();
    return;
  }

  const url = new URL(request.url, `http://${request.headers.host}`);

  try {
    if (request.method === 'GET' && url.pathname === '/health') {
      await pool.query('select 1 as ok');
      sendJson(response, 200, { ok: true, database: 'mysql' });
      return;
    }

    if (request.method === 'GET' && url.pathname === '/menu-items') {
      const [rows] = await pool.query(`
        select
          id,
          name,
          category,
          description,
          cast(price as decimal(10, 2)) as price,
          image,
          available,
          sort_order as \`order\`
        from menu_items
        where available = 1
        order by sort_order asc, name asc
      `);

      sendJson(response, 200, { items: rows.map(formatMenuItemRow) });
      return;
    }

    if (request.method === 'POST' && url.pathname === '/auth/register') {
      const result = await registerUser(await readJson(request));
      sendJson(response, 201, result);
      return;
    }

    if (request.method === 'POST' && url.pathname === '/auth/login') {
      const result = await loginUser(await readJson(request));
      sendJson(response, 200, result);
      return;
    }

    if (request.method === 'GET' && url.pathname === '/auth/me') {
      sendJson(response, 200, { user: await requireUser(request) });
      return;
    }

    if (request.method === 'POST' && url.pathname === '/auth/logout') {
      const token = readBearerToken(request);
      if (token) {
        await pool.execute('delete from user_sessions where token_hash = ?', [hashToken(token)]);
      }
      sendJson(response, 200, { ok: true });
      return;
    }

    if (url.pathname === '/admin/menu-items' && request.method === 'POST') {
      await requireAdmin(request);
      const item = await saveMenuItem(await readJson(request));
      sendJson(response, 201, { item });
      return;
    }

    const adminItemMatch = url.pathname.match(/^\/admin\/menu-items\/([^/]+)$/);
    if (adminItemMatch && request.method === 'PUT') {
      await requireAdmin(request);
      const item = await saveMenuItem(await readJson(request), decodeURIComponent(adminItemMatch[1]));
      sendJson(response, 200, { item });
      return;
    }

    if (adminItemMatch && request.method === 'DELETE') {
      await requireAdmin(request);
      await pool.execute('delete from menu_items where id = ?', [decodeURIComponent(adminItemMatch[1])]);
      sendJson(response, 200, { ok: true });
      return;
    }

    if (request.method === 'GET' && url.pathname === '/orders') {
      const user = await requireUser(request);
      const clientFilter = user.role === 'client' ? 'where o.user_id = ?' : '';
      const queryValues = user.role === 'client' ? [user.id] : [];
      const [orderRows] = await pool.query(`
        select
          id,
          local_order_id as localOrderId,
          table_number as \`table\`,
          cast(total as decimal(10, 2)) as total,
          currency,
          status,
          payment_method as paymentMethod,
          cast(subtotal as decimal(10, 2)) as subtotal,
          cast(discount as decimal(10, 2)) as discount,
          promo_code as promoCode,
          created_at as createdAtIso,
          unix_timestamp(created_at) * 1000 as createdAtSort
        from orders o
        ${clientFilter}
        order by created_at desc
        limit 100
      `, queryValues);

      const orderIds = orderRows.map((order) => order.id);
      const itemsByOrderId = await fetchItemsByOrderId(orderIds);
      const orders = orderRows.map((order) =>
        formatOrderRow({
          ...order,
          items: itemsByOrderId.get(Number(order.id)) ?? [],
        }),
      );

      sendJson(response, 200, { orders });
      return;
    }

    if (request.method === 'POST' && url.pathname === '/orders') {
      const user = await requireUser(request);
      const payload = await readJson(request);
      const savedOrder = await createOrder(payload, user);
      sendJson(response, 201, savedOrder);
      return;
    }

    const cancelOrderMatch = url.pathname.match(/^\/orders\/(\d+)\/cancel$/);
    if (cancelOrderMatch && request.method === 'PUT') {
      const user = await requireUser(request);
      const result = await cancelOrder(cancelOrderMatch[1], user);
      sendJson(response, 200, result);
      return;
    }

    const cashierOrderMatch = url.pathname.match(/^\/cashier\/orders\/(\d+)\/status$/);
    if (cashierOrderMatch && request.method === 'PUT') {
      await requireCashier(request);
      const result = await updateOrderStatus(cashierOrderMatch[1], await readJson(request));
      sendJson(response, 200, result);
      return;
    }

    sendJson(response, 404, { error: 'Route not found' });
  } catch (error) {
    const statusCode = error.statusCode || 500;
    sendJson(response, statusCode, { error: error.message || 'Server error' });
  }
});

server.listen(port, '0.0.0.0', () => {
  console.log(`XAMPP MySQL API running on http://0.0.0.0:${port}`);
});

function setCorsHeaders(response) {
  response.setHeader('Access-Control-Allow-Origin', '*');
  response.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,DELETE,OPTIONS');
  response.setHeader('Access-Control-Allow-Headers', 'Content-Type,Accept,Authorization');
}

function sendJson(response, statusCode, payload) {
  response.writeHead(statusCode, { 'Content-Type': 'application/json; charset=utf-8' });
  response.end(JSON.stringify(payload));
}

async function readJson(request) {
  const chunks = [];

  for await (const chunk of request) {
    chunks.push(chunk);
  }

  const body = Buffer.concat(chunks).toString('utf8');

  if (!body.trim()) {
    return {};
  }

  try {
    return JSON.parse(body);
  } catch {
    const error = new Error('Invalid JSON body');
    error.statusCode = 400;
    throw error;
  }
}

async function fetchItemsByOrderId(orderIds) {
  const itemsByOrderId = new Map();

  if (!orderIds.length) {
    return itemsByOrderId;
  }

  const placeholders = orderIds.map(() => '?').join(',');
  const [rows] = await pool.query(
    `
      select
        order_id as orderId,
        coalesce(menu_item_id, cast(id as char)) as id,
        name,
        category,
        cast(price as decimal(10, 2)) as price,
        quantity,
        cast(line_total as decimal(10, 2)) as lineTotal
      from order_items
      where order_id in (${placeholders})
      order by id asc
    `,
    orderIds,
  );

  for (const item of rows) {
    const orderId = Number(item.orderId);
    const currentItems = itemsByOrderId.get(orderId) ?? [];
    currentItems.push(formatOrderItemRow(item));
    itemsByOrderId.set(orderId, currentItems);
  }

  return itemsByOrderId;
}

async function createOrder(payload, user) {
  const table = Number(payload.table);
  const items = Array.isArray(payload.items) ? payload.items.map(normalizeOrderItem).filter(Boolean) : [];

  if (!Number.isInteger(table) || table <= 0) {
    const error = new Error('Order table must be a positive number');
    error.statusCode = 400;
    throw error;
  }

  if (!items.length) {
    const error = new Error('Order must contain at least one item');
    error.statusCode = 400;
    throw error;
  }

  const subtotal = roundMoney(items.reduce((sum, item) => sum + item.lineTotal, 0));
  const promoCode = String(payload.promoCode || '').trim().toUpperCase();
  const discount = promoCode === 'BIENVENUE10' ? roundMoney(subtotal * 0.1) : 0;
  const total = roundMoney(subtotal - discount);
  const paymentMethod = ['cash', 'card'].includes(payload.paymentMethod) ? payload.paymentMethod : 'cash';
  const connection = await pool.getConnection();

  try {
    await connection.beginTransaction();

    const [orderResult] = await connection.execute(
      `
        insert into orders (local_order_id, table_number, total, currency, status, user_id, payment_method, subtotal, discount, promo_code)
        values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `,
      [
        String(payload.localOrderId || payload.id || `CMD-${Date.now().toString().slice(-5)}`),
        table,
        total,
        String(payload.currency || 'DT'),
        String(payload.status || 'pending'),
        user.id,
        paymentMethod,
        subtotal,
        discount,
        promoCode || null,
      ],
    );

    const orderId = orderResult.insertId;

    for (const item of items) {
      await connection.execute(
        `
          insert into order_items
            (order_id, menu_item_id, name, category, price, quantity, line_total)
          values (?, ?, ?, ?, ?, ?, ?)
        `,
        [
          orderId,
          item.id,
          item.name,
          item.category,
          item.price,
          item.quantity,
          item.lineTotal,
        ],
      );
    }

    const [rows] = await connection.execute(
      `
        select
          id,
          local_order_id as localOrderId,
          table_number as \`table\`,
          cast(total as decimal(10, 2)) as total,
          currency,
          status,
          payment_method as paymentMethod,
          cast(subtotal as decimal(10, 2)) as subtotal,
          cast(discount as decimal(10, 2)) as discount,
          promo_code as promoCode,
          created_at as createdAtIso,
          unix_timestamp(created_at) * 1000 as createdAtSort
        from orders
        where id = ?
      `,
      [orderId],
    );

    await connection.commit();

    return {
      ...formatOrderRow({
        ...rows[0],
        items,
      }),
      source: 'mysql',
    };
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

async function cancelOrder(orderId, user) {
  const [rows] = await pool.execute(
    `select id, user_id as userId, status, created_at as createdAt,
            timestampdiff(second, created_at, now()) as ageSeconds
     from orders where id = ?`,
    [orderId],
  );
  const order = rows[0];
  if (!order || Number(order.userId) !== Number(user.id)) throw httpError(404, 'Commande introuvable');
  if (Number(order.ageSeconds) > 300) throw httpError(400, "Le délai d'annulation de 5 minutes est dépassé");
  if (!['pending', 'preparing'].includes(order.status)) throw httpError(400, 'Cette commande ne peut plus être annulée');
  await pool.execute("update orders set status = 'cancelled' where id = ?", [orderId]);
  return { ok: true, status: 'cancelled' };
}

function normalizeOrderItem(item) {
  if (!item || typeof item !== 'object') {
    return null;
  }

  const name = String(item.name || '').trim();
  const price = Number(item.price);
  const quantity = Number(item.quantity);

  if (!name || !Number.isFinite(price) || !Number.isFinite(quantity) || quantity <= 0) {
    return null;
  }

  return {
    id: item.id ? String(item.id) : null,
    name,
    category: String(item.category || '').trim(),
    price: roundMoney(price),
    quantity: Math.round(quantity),
    lineTotal: roundMoney(price * Math.round(quantity)),
  };
}

function formatMenuItemRow(row) {
  return {
    ...row,
    price: Number(row.price),
    available: Boolean(row.available),
  };
}

function formatOrderRow(row) {
  const createdAtSort = Number(row.createdAtSort) || Date.parse(row.createdAtIso) || Date.now();

  return {
    ...row,
    id: String(row.id),
    total: Number(row.total),
    subtotal: Number(row.subtotal || row.total),
    discount: Number(row.discount || 0),
    createdAtSort,
    createdAtLabel: new Date(createdAtSort).toLocaleTimeString('fr-FR', {
      hour: '2-digit',
      minute: '2-digit',
    }),
  };
}

function formatOrderItemRow(row) {
  return {
    id: String(row.id),
    name: row.name,
    category: row.category,
    price: Number(row.price),
    quantity: Number(row.quantity),
    lineTotal: Number(row.lineTotal),
  };
}

function roundMoney(value) {
  return Math.round(Number(value) * 100) / 100;
}

async function registerUser(payload) {
  const fullName = String(payload.fullName || '').trim();
  const email = String(payload.email || '').trim().toLowerCase();
  const phone = String(payload.phone || '').trim();
  const password = String(payload.password || '');

  if (fullName.length < 2 || !/^\S+@\S+\.\S+$/.test(email) || phone.length < 6) {
    throw httpError(400, 'Nom, e-mail ou téléphone invalide');
  }
  if (password.length < 8) {
    throw httpError(400, 'Le mot de passe doit contenir au moins 8 caractères');
  }

  const [existing] = await pool.execute('select id from users where email = ?', [email]);
  if (existing.length) {
    throw httpError(409, 'Un compte existe déjà avec cet e-mail');
  }

  const passwordHash = await hashPassword(password);
  const [result] = await pool.execute(
    'insert into users (full_name, email, phone, password_hash) values (?, ?, ?, ?)',
    [fullName, email, phone, passwordHash],
  );
  return createSession({ id: result.insertId, fullName, email, phone });
}

async function loginUser(payload) {
  const email = String(payload.email || '').trim().toLowerCase();
  const password = String(payload.password || '');
  const [rows] = await pool.execute(
    'select id, full_name as fullName, email, phone, role, password_hash as passwordHash from users where email = ?',
    [email],
  );
  const user = rows[0];
  if (!user || !(await verifyPassword(password, user.passwordHash))) {
    throw httpError(401, 'E-mail ou mot de passe incorrect');
  }
  delete user.passwordHash;
  return createSession(user);
}

async function createSession(user) {
  const token = crypto.randomBytes(32).toString('hex');
  const expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
  await pool.execute(
    'insert into user_sessions (token_hash, user_id, expires_at) values (?, ?, ?)',
    [hashToken(token), user.id, expiresAt],
  );
  return { token, user: { ...user, id: String(user.id) } };
}

async function requireUser(request) {
  const token = readBearerToken(request);
  if (!token) throw httpError(401, 'Connexion requise');
  const [rows] = await pool.execute(
    `select u.id, u.full_name as fullName, u.email, u.phone, u.role
     from user_sessions s join users u on u.id = s.user_id
     where s.token_hash = ? and s.expires_at > now()`,
    [hashToken(token)],
  );
  if (!rows[0]) throw httpError(401, 'Session expirée');
  return { ...rows[0], id: String(rows[0].id) };
}

async function requireAdmin(request) {
  const user = await requireUser(request);
  if (user.role !== 'admin') throw httpError(403, 'Accès administrateur requis');
  return user;
}

async function requireCashier(request) {
  const user = await requireUser(request);
  if (!['cashier', 'admin'].includes(user.role)) throw httpError(403, 'Accès caisse requis');
  return user;
}

async function updateOrderStatus(orderId, payload) {
  const allowed = ['pending', 'preparing', 'ready', 'served', 'paid'];
  const status = String(payload.status || '');
  if (!allowed.includes(status)) throw httpError(400, 'Statut de commande invalide');

  const [rows] = await pool.execute(
    `select o.id, o.local_order_id as localOrderId, o.table_number as tableNumber,
            o.status, u.email, u.full_name as fullName
     from orders o left join users u on u.id = o.user_id where o.id = ?`,
    [orderId],
  );
  if (!rows[0]) throw httpError(404, 'Commande introuvable');
  await pool.execute('update orders set status = ? where id = ?', [status, orderId]);

  let emailSent = false;
  let emailMessage = '';
  if (status === 'ready' && rows[0].email) {
    try {
      emailSent = await sendReadyEmail({ ...rows[0], status });
      if (!emailSent) emailMessage = 'SMTP non configuré : statut mis à jour sans e-mail.';
    } catch (error) {
      emailMessage = `Statut mis à jour, mais e-mail non envoyé : ${error.message}`;
    }
  }
  return { ok: true, status, emailSent, message: emailMessage };
}

async function sendReadyEmail(order) {
  if (!process.env.SMTP_HOST || !process.env.SMTP_USER || !process.env.SMTP_PASSWORD) return false;
  const transporter = nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: Number(process.env.SMTP_PORT) || 587,
    secure: String(process.env.SMTP_SECURE).toLowerCase() === 'true',
    auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASSWORD },
  });
  await transporter.sendMail({
    from: process.env.SMTP_FROM || process.env.SMTP_USER,
    to: order.email,
    subject: `Votre commande ${order.localOrderId} est prête`,
    text: `Bonjour ${order.fullName}, votre commande ${order.localOrderId} pour la table ${order.tableNumber} est prête. Vous pouvez la récupérer à la caisse.`,
  });
  return true;
}

async function saveMenuItem(payload, existingId) {
  const id = String(existingId || payload.id || slugify(payload.name)).trim();
  const name = String(payload.name || '').trim();
  const category = String(payload.category || '').trim();
  const description = String(payload.description || '').trim();
  const image = String(payload.image || '').trim();
  const price = Number(payload.price);
  const available = payload.available === false ? 0 : 1;

  if (!id || !name || !category || !description || !image || !Number.isFinite(price) || price < 0) {
    throw httpError(400, 'Toutes les informations du produit sont obligatoires');
  }

  const [orderRows] = await pool.query('select coalesce(max(sort_order), 0) + 1 as nextOrder from menu_items');
  await pool.execute(
    `insert into menu_items (id, name, category, description, price, image, available, sort_order)
     values (?, ?, ?, ?, ?, ?, ?, ?)
     on duplicate key update name = values(name), category = values(category),
       description = values(description), price = values(price), image = values(image), available = values(available)`,
    [id, name, category, description, price, image, available, orderRows[0].nextOrder],
  );
  return { id, name, category, description, price, image, available: Boolean(available) };
}

function slugify(value) {
  return String(value || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}

async function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = await scrypt(password, salt, 64);
  return `${salt}:${derived.toString('hex')}`;
}

async function verifyPassword(password, stored) {
  const [salt, keyHex] = String(stored || '').split(':');
  if (!salt || !keyHex) return false;
  const derived = await scrypt(password, salt, 64);
  const storedKey = Buffer.from(keyHex, 'hex');
  return storedKey.length === derived.length && crypto.timingSafeEqual(storedKey, derived);
}

function readBearerToken(request) {
  const match = String(request.headers.authorization || '').match(/^Bearer (.+)$/i);
  return match ? match[1] : '';
}

function hashToken(token) {
  return crypto.createHash('sha256').update(token).digest('hex');
}

function httpError(statusCode, message) {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
}
