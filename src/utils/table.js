export function extractTableNumber(payload) {
  if (!payload) {
    return 5;
  }

  const source = String(payload).trim();

  try {
    const parsed = JSON.parse(source);
    const value =
      parsed.table ??
      parsed.tableNumber ??
      parsed.table_id ??
      parsed.tableId ??
      parsed.t;

    const table = Number.parseInt(value, 10);
    if (Number.isFinite(table) && table > 0) {
      return table;
    }
  } catch {
    // QR codes are often URLs or short labels, so JSON is only one possible format.
  }

  const queryMatch = source.match(/[?&](?:table|tableId|table_id|t)=([^&#]+)/i);
  if (queryMatch) {
    const table = Number.parseInt(decodeURIComponent(queryMatch[1]), 10);
    if (Number.isFinite(table) && table > 0) {
      return table;
    }
  }

  const labelMatch = source.match(/(?:table|tbl|t)\s*[:=#/\-\s]?\s*(\d{1,3})/i);
  if (labelMatch) {
    return Number.parseInt(labelMatch[1], 10);
  }

  const numberMatch = source.match(/\b(\d{1,3})\b/);
  if (numberMatch) {
    return Number.parseInt(numberMatch[1], 10);
  }

  return 5;
}

export function formatCurrency(value) {
  return `${value.toFixed(2)} DT`;
}
