/** Bulk price edit rules (pure). Amount modes take paise; percent modes take a percentage. */
const bad = (msg) => Object.assign(new Error(msg), { status: 400, expose: true });

export function applyBulk(v, mode, value, roundTo = 0) {
  const round = (x) => (roundTo ? Math.max(roundTo, Math.round(x / roundTo) * roundTo) : Math.round(x));
  let price = v.price_paise;
  let sale = v.sale_price_paise ?? null;
  switch (mode) {
    case 'set': price = round(value); break;
    case 'increase_percent': price = round(price * (1 + value / 100)); break;
    case 'decrease_percent': price = round(price * (1 - value / 100)); break;
    case 'increase_amount': price = round(price + value); break;
    case 'decrease_amount': price = round(price - value); break;
    case 'set_sale_percent_off': sale = round(price * (1 - value / 100)); break;
    case 'clear_sale': sale = null; break;
    default: throw bad('Unknown bulk mode');
  }
  if (price < 0 || (sale !== null && (sale < 0 || sale > price))) throw bad(`Resulting price for ${v.sku} would be invalid.`);
  if (sale !== null && sale === price) sale = null;
  return { price_paise: price, sale_price_paise: sale };
}
