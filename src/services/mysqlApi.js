import { menuItems as fallbackMenuItems } from '../data/menu';

const API_URL = (process.env.EXPO_PUBLIC_API_URL || 'http://localhost:3001').replace(/\/$/, '');

const defaultImage =
  'https://images.unsplash.com/photo-1517248135467-4c7edcad34c4?auto=format&fit=crop&w=420&q=80';

export async function fetchMenuItems() {
  try {
    const data = await requestJson('/menu-items');
    const items = Array.isArray(data.items)
      ? data.items
          .map((item, index) => normalizeMenuItem(item.id, item, index))
          .filter(Boolean)
          .filter((item) => item.available)
          .sort((first, second) => first.order - second.order || first.name.localeCompare(second.name))
      : [];

    if (!items.length) {
      return {
        items: fallbackMenuItems,
        source: 'local',
        message: 'MySQL menu_items is empty. Local menu loaded.',
      };
    }

    return { items, source: 'mysql', message: '' };
  } catch (error) {
    return {
      items: fallbackMenuItems,
      source: 'local',
      message: `MySQL API read failed: ${error.message}`,
    };
  }
}

export function registerClient(details) {
  return requestJson('/auth/register', {
    method: 'POST',
    body: JSON.stringify(details),
  });
}

export function loginClient(details) {
  return requestJson('/auth/login', {
    method: 'POST',
    body: JSON.stringify(details),
  });
}

export function logoutClient(token) {
  return requestJson('/auth/logout', {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
  });
}

export function createAdminProduct(token, product) {
  return requestJson('/admin/menu-items', {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
    body: JSON.stringify(product),
  });
}

export function updateAdminProduct(token, id, product) {
  return requestJson(`/admin/menu-items/${encodeURIComponent(id)}`, {
    method: 'PUT',
    headers: { Authorization: `Bearer ${token}` },
    body: JSON.stringify(product),
  });
}

export function deleteAdminProduct(token, id) {
  return requestJson(`/admin/menu-items/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${token}` },
  });
}

export async function saveOrder(order, token) {
  const payload = {
    localOrderId: order.id,
    table: order.table,
    total: order.total,
    currency: 'DT',
    status: 'pending',
    paymentMethod: order.paymentMethod,
    promoCode: order.promoCode,
    createdAtLabel: order.createdAt,
    items: order.items.map((item) => ({
      id: item.id,
      name: item.name,
      category: item.category,
      price: item.price,
      quantity: item.quantity,
      lineTotal: item.price * item.quantity,
    })),
  };

  const savedOrder = await requestJson('/orders', {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
    body: JSON.stringify(payload),
  });

  return { id: String(savedOrder.id ?? order.id), source: 'mysql' };
}

export function cancelClientOrder(token, orderId) {
  return requestJson(`/orders/${encodeURIComponent(orderId)}/cancel`, {
    method: 'PUT',
    headers: { Authorization: `Bearer ${token}` },
  });
}

export function updateCashierOrderStatus(token, orderId, status) {
  return requestJson(`/cashier/orders/${encodeURIComponent(orderId)}/status`, {
    method: 'PUT',
    headers: { Authorization: `Bearer ${token}` },
    body: JSON.stringify({ status }),
  });
}

export async function fetchOrders(token) {
  try {
    const data = await requestJson('/orders', {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
    const orders = Array.isArray(data.orders)
      ? data.orders.map(normalizeOrder).filter(Boolean).sort((first, second) => second.createdAtSort - first.createdAtSort)
      : [];

    return { orders, source: 'mysql', message: '' };
  } catch (error) {
    return {
      orders: [],
      source: 'local',
      message: `MySQL API orders read failed: ${error.message}`,
    };
  }
}

export function getMenuCategories(items) {
  const uniqueCategories = items
    .map((item) => item.category)
    .filter(Boolean)
    .filter((category, index, allCategories) => allCategories.indexOf(category) === index);

  return ['Tous', ...uniqueCategories];
}

async function requestJson(path, options = {}) {
  const response = await fetch(`${API_URL}${path}`, {
    ...options,
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/json',
      ...(options.headers ?? {}),
    },
  });

  const text = await response.text();
  const data = text ? JSON.parse(text) : {};

  if (!response.ok) {
    throw new Error(data.error || `HTTP ${response.status}`);
  }

  return data;
}

function normalizeMenuItem(id, data, index) {
  if (!data || typeof data !== 'object') {
    return null;
  }

  const name = String(data.name ?? '').trim();
  const category = String(data.category ?? 'Autres').trim();
  const price = Number(data.price);

  if (!name || !Number.isFinite(price)) {
    return null;
  }

  const order = Number(data.order ?? data.sortOrder ?? data.sort_order);

  return {
    id: String(data.id ?? id),
    name,
    category,
    description: String(data.description ?? '').trim(),
    price,
    image: data.image ?? data.imageUrl ?? defaultImage,
    available: data.available !== false,
    order: Number.isFinite(order) ? order : index + 1,
  };
}

function normalizeOrder(data) {
  if (!data || typeof data !== 'object') {
    return null;
  }

  const table = Number(data.table ?? data.tableNumber ?? data.table_number);
  const total = Number(data.total);
  const items = normalizeOrderItems(data.items);

  if (!Number.isFinite(table) || !Number.isFinite(total) || !items.length) {
    return null;
  }

  const createdAtSort = Number(data.createdAtSort) || Date.parse(data.createdAtIso ?? data.createdAt ?? '') || 0;

  return {
    id: String(data.id),
    localOrderId: String(data.localOrderId ?? data.local_order_id ?? ''),
    table,
    total,
    subtotal: Number(data.subtotal ?? total),
    discount: Number(data.discount ?? 0),
    paymentMethod: String(data.paymentMethod ?? 'cash'),
    promoCode: String(data.promoCode ?? ''),
    currency: String(data.currency ?? 'DT'),
    status: String(data.status ?? 'pending'),
    createdAt: formatOrderTime(data.createdAtLabel, createdAtSort),
    createdAtSort,
    items,
    source: 'mysql',
  };
}

function normalizeOrderItems(rawItems) {
  if (!Array.isArray(rawItems)) {
    return [];
  }

  return rawItems.map(normalizeOrderItem).filter(Boolean);
}

function normalizeOrderItem(item) {
  if (!item || typeof item !== 'object') {
    return null;
  }

  const name = String(item.name ?? '').trim();
  const price = Number(item.price);
  const quantity = Number(item.quantity);

  if (!name || !Number.isFinite(price) || !Number.isFinite(quantity)) {
    return null;
  }

  return {
    id: String(item.id ?? item.menuItemId ?? name),
    name,
    category: String(item.category ?? '').trim(),
    price,
    quantity,
    lineTotal: Number(item.lineTotal) || price * quantity,
  };
}

function formatOrderTime(label, timestamp) {
  const textLabel = String(label ?? '').trim();

  if (textLabel) {
    return textLabel;
  }

  if (!timestamp) {
    return '--:--';
  }

  return new Date(timestamp).toLocaleTimeString('fr-FR', {
    hour: '2-digit',
    minute: '2-digit',
  });
}
