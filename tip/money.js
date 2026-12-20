// Tip and split arithmetic: no DOM, so the tests in test/ can load it with
// require(). In the browser it's window.TipMath.
//
// All money is an integer count of the currency's minor unit (cents for
// USD, whole yen for JPY), so nothing drifts: 0.1 + 0.2 never happens.
// Percentages are integer basis points (18% = 1800, 17.5% = 1750).
//
// Rounding rules, all explicit and tested:
//   - A percentage of an amount rounds half up to the minor unit
//     (18% of $10.25 = 184.5¢ → $1.85).
//   - "Round total up" raises the total to the next whole unit ($1 for USD);
//     the tip absorbs the difference.
//   - "Round each up" raises each person's share to the next whole unit, and
//     the total becomes share × people; the tip absorbs the difference.
//   - Otherwise the total is split as evenly as the minor unit allows: every
//     share is total ÷ people rounded down, and the leftover minor units
//     (fewer than the number of people) go one each to the first people, so
//     the shares always add back up to the total exactly.
(function (root) {
  const MAX_AMOUNT = 9999999999; // 99,999,999.99 in cents: keeps products exact
  const MAX_PEOPLE = 99;

  // Typed amount → minor units, or null. Accepts currency symbols and codes
  // around the number ("$12.50", "12,50 €", "USD 12.50"), digit groups
  // ("1,234.56", "1.234,56", "1 234,56"), and more decimals than the
  // currency has (rounded half up). No negatives.
  function parseAmount(text, digits) {
    if (digits === undefined) digits = 2;
    let s = String(text == null ? '' : text).trim();
    if (/-|\u2212/.test(s)) return null;
    s = s.replace(/[^\d.,]/g, '');
    if (!/\d/.test(s)) return null;
    let intPart = s;
    let frac = '';
    const comma = s.lastIndexOf(',');
    const dot = s.lastIndexOf('.');
    const mark = Math.max(comma, dot);
    if (comma >= 0 && dot >= 0) {
      // Both: whichever comes last is the decimal mark.
      intPart = s.slice(0, mark);
      frac = s.slice(mark + 1);
      // The other mark may only group the integer part in threes.
      const sep = s[mark] === ',' ? '.' : ',';
      const re = sep === '.' ? /^\d{1,3}(\.\d{3})*$/ : /^\d{1,3}(,\d{3})*$/;
      if (!re.test(intPart)) return null;
    } else if (mark >= 0) {
      const ch = s[mark];
      const groups = s.split(ch);
      // "1,234" / "1.234.567": groups of three after the first are digit
      // grouping, unless the currency has three decimals… which only a few
      // do, and they're never typed with grouping. A single mark followed by
      // anything else ("12.5", "12,50", "0.125") is the decimal mark.
      // Grouping also needs a first group of 1–3 digits not starting with 0:
      // "1234.567", "00.123" and ".123" are decimals.
      const firstOk = /^[1-9]\d{0,2}$/.test(groups[0]);
      if (groups.length > 2 && !firstOk) return null;
      const grouped = groups.length > 2 ||
        (groups.length === 2 && groups[1].length === 3 && digits !== 3 && firstOk);
      if (grouped) {
        if (!groups.slice(1).every(function (g) { return /^\d{3}$/.test(g); })) return null;
        intPart = groups.join('');
      } else {
        intPart = groups[0];
        frac = groups[1];
      }
    }
    intPart = intPart.replace(/[.,]/g, '');
    if (!/^\d*$/.test(intPart) || !/^\d*$/.test(frac)) return null;
    if (!intPart && !frac) return null;
    let minor = Number(intPart || '0') * Math.pow(10, digits) + Number((frac + '0'.repeat(digits)).slice(0, digits) || '0');
    if (frac.length > digits && Number(frac[digits]) >= 5) minor += 1;
    if (!Number.isSafeInteger(minor) || minor > MAX_AMOUNT) return null;
    return minor;
  }

  // Typed percentage ("18", "17.5", "18%", "17,5") → basis points, or null.
  // 0–1000%.
  function parsePercent(text) {
    const s = String(text == null ? '' : text).trim().replace(/%$/, '').trim().replace(',', '.');
    if (!/^(\d+\.?\d*|\.\d+)$/.test(s)) return null;
    const bp = Math.round(Number(s) * 100);
    return bp <= 100000 ? bp : null;
  }

  // bp basis points of an amount, rounded half up to the minor unit.
  function percentOf(minor, bp) {
    return Math.floor((minor * bp + 5000) / 10000);
  }

  // The smallest multiple of `unit` that is ≥ minor.
  function ceilTo(minor, unit) {
    return Math.ceil(minor / unit) * unit;
  }

  // total split n ways: base each, the first `extra` people pay one minor
  // unit more. shares sums to total.
  function split(total, n) {
    const base = Math.floor(total / n);
    const extra = total - base * n;
    const shares = [];
    for (let i = 0; i < n; i++) shares.push(base + (i < extra ? 1 : 0));
    return { base: base, extra: extra, shares: shares };
  }

  // Runs of equal shares for display: [{ first: 1, last: 3, amount }…],
  // people numbered from 1.
  function groups(shares) {
    const out = [];
    shares.forEach(function (amount, i) {
      const last = out[out.length - 1];
      if (last && last.amount === amount) last.last = i + 1;
      else out.push({ first: i + 1, last: i + 1, amount: amount });
    });
    return out;
  }

  // The whole calculation.
  //   bill      minor units, as on the receipt (tax included, if any)
  //   tax       minor units of tax in that bill (0 if none or unknown)
  //   bp        tip percentage in basis points
  //   preTax    true: tip on bill − tax; false: tip on the whole bill
  //   people    1–99
  //   round     'none' | 'total' | 'each'
  //   unit      the whole unit to round to, in minor units (100 for USD)
  // Returns { error } or
  //   { tipBase, tip, total, shares, groups, extra, roundedBy, effectiveBp }.
  function calculate(o) {
    const bill = o.bill || 0;
    const tax = o.tax || 0;
    const people = Math.min(MAX_PEOPLE, Math.max(1, Math.floor(o.people) || 1));
    const unit = o.unit || 100;
    if (tax > bill) return { error: 'tax-exceeds-bill' };
    const tipBase = o.preTax ? bill - tax : bill;
    const exactTip = percentOf(tipBase, o.bp || 0);
    let total = bill + exactTip;
    if (o.round === 'total') total = ceilTo(total, unit);
    else if (o.round === 'each') total = ceilTo(Math.ceil(total / people), unit) * people;
    const tip = total - bill;
    const parts = split(total, people);
    return {
      tipBase: tipBase,
      tip: tip,
      total: total,
      people: people,
      shares: parts.shares,
      groups: groups(parts.shares),
      extra: parts.extra,
      roundedBy: tip - exactTip,
      // The tip as a percentage of what it was figured on, after rounding.
      effectiveBp: tipBase > 0 ? Math.round(tip * 10000 / tipBase) : 0
    };
  }

  // ── Currency ──────────────────────────────────────────────────────────
  // Intl knows how to write any currency but not which one a region uses,
  // so this short table maps the region of the browser's language
  // ("en-US" → US → USD). Anything not listed starts as USD, and the page
  // lets the visitor pick.
  const EURO = 'AT BE CY DE EE ES FI FR GR HR IE IT LT LU LV MT NL PT SI SK'.split(' ');
  const REGION_CURRENCY = {
    US: 'USD', CA: 'CAD', GB: 'GBP', AU: 'AUD', NZ: 'NZD', CH: 'CHF', JP: 'JPY', CN: 'CNY',
    IN: 'INR', BR: 'BRL', MX: 'MXN', SE: 'SEK', NO: 'NOK', DK: 'DKK', PL: 'PLN', CZ: 'CZK',
    HU: 'HUF', RO: 'RON', IS: 'ISK', ZA: 'ZAR', KR: 'KRW', SG: 'SGD', HK: 'HKD', TW: 'TWD',
    IL: 'ILS', TR: 'TRY', AR: 'ARS', CL: 'CLP', CO: 'COP', PE: 'PEN', PH: 'PHP', TH: 'THB',
    ID: 'IDR', MY: 'MYR', VN: 'VND', AE: 'AED', SA: 'SAR', EG: 'EGP', NG: 'NGN', KE: 'KES',
    UA: 'UAH'
  };
  EURO.forEach(function (r) { REGION_CURRENCY[r] = 'EUR'; });

  // Every currency in the table, sorted, for the picker.
  const CURRENCIES = Object.keys(REGION_CURRENCY)
    .map(function (r) { return REGION_CURRENCY[r]; })
    .filter(function (c, i, all) { return all.indexOf(c) === i; })
    .sort();

  // "en-US" → "US"; "fr" → "FR" (the likeliest region); null if unknown.
  function regionOf(locale) {
    try {
      const l = new Intl.Locale(locale);
      return (l.region || l.maximize().region || null);
    } catch (e) {
      return null;
    }
  }

  function currencyFor(locale) {
    return REGION_CURRENCY[regionOf(locale)] || 'USD';
  }

  function formatter(currency, locale) {
    try {
      return new Intl.NumberFormat(locale, { style: 'currency', currency: currency });
    } catch (e) {
      return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
    }
  }

  // Minor-unit digits of a currency: 2 for USD, 0 for JPY.
  function digitsOf(currency, locale) {
    return formatter(currency, locale).resolvedOptions().maximumFractionDigits;
  }

  // minor units → "$12.34", "12,34 €", "¥1,234" in the given locale.
  function format(minor, currency, locale) {
    const f = formatter(currency, locale);
    const digits = f.resolvedOptions().maximumFractionDigits;
    return f.format(minor / Math.pow(10, digits));
  }

  // Just the symbol, for the field prefix: "$", "€", "¥", "CHF".
  function symbol(currency, locale) {
    const part = formatter(currency, locale).formatToParts(0).find(function (p) { return p.type === 'currency'; });
    return part ? part.value : currency;
  }

  // Basis points → "18", "17.5" for a percentage field.
  function percentText(bp) {
    return String(bp / 100);
  }

  const api = {
    MAX_PEOPLE: MAX_PEOPLE, parseAmount: parseAmount, parsePercent: parsePercent,
    percentOf: percentOf, ceilTo: ceilTo, split: split, groups: groups, calculate: calculate,
    CURRENCIES: CURRENCIES, regionOf: regionOf, currencyFor: currencyFor, digitsOf: digitsOf,
    format: format, symbol: symbol, percentText: percentText
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.TipMath = api;
})(this);
