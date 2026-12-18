// Unit conversion tables and number formatting: no DOM, so the tests in
// test/ can load it with require(). In the browser it's window.UnitConvert.
//
// Every category converts through one base unit. A unit is
//   { id, name, symbol, factor, offset }
// and  base = (value + offset) * factor,  value = base / factor - offset.
// Only temperatures have an offset (°C → K adds 273.15 first, °F → K adds
// 459.67 and then scales by 5/9). Factors are exact definitions wherever one
// exists (1 in = 2.54 cm, 1 lb = 0.45359237 kg, 1 US gal = 231 in³ =
// 3.785411784 L, 1 standard gravity = 9.80665 m/s²…), written as the
// arithmetic that defines them rather than as rounded decimals.
(function (root) {
  const IN = 0.0254;
  const FT = 12 * IN;
  const YD = 3 * FT;
  const MI = 1760 * YD;
  const LB = 0.45359237;
  const GRAVITY = 9.80665;
  const LBF = LB * GRAVITY;                 // pound-force, in newtons
  const GAL = 231 * IN * IN * IN * 1000;    // US gallon, in litres (3.785411784)
  const IMP_GAL = 4.54609;                  // imperial gallon, in litres
  const MMHG = 133.322387415;               // conventional millimetre of mercury, Pa
  const DAY = 86400;

  function u(id, name, symbol, factor, offset) {
    return { id: id, name: name, symbol: symbol, factor: factor, offset: offset || 0 };
  }

  const CATEGORIES = [
    { id: 'length', name: 'Length', units: [
      u('nm', 'nanometer', 'nm', 1e-9),
      u('um', 'micrometer', '\u00b5m', 1e-6),
      u('mm', 'millimeter', 'mm', 1e-3),
      u('cm', 'centimeter', 'cm', 1e-2),
      u('m', 'meter', 'm', 1),
      u('km', 'kilometer', 'km', 1e3),
      u('in', 'inch', 'in', IN),
      u('ft', 'foot', 'ft', FT),
      u('yd', 'yard', 'yd', YD),
      u('mi', 'mile', 'mi', MI),
      u('nmi', 'nautical mile', 'nmi', 1852)
    ] },
    { id: 'mass', name: 'Mass', units: [
      u('mg', 'milligram', 'mg', 1e-6),
      u('g', 'gram', 'g', 1e-3),
      u('kg', 'kilogram', 'kg', 1),
      u('t', 'tonne', 't', 1e3),
      u('oz', 'ounce', 'oz', LB / 16),
      u('lb', 'pound', 'lb', LB),
      u('st', 'stone', 'st', 14 * LB),
      u('ton', 'short ton (US)', 'ton', 2000 * LB),
      u('lton', 'long ton (UK)', 'LT', 2240 * LB)
    ] },
    { id: 'temperature', name: 'Temperature', units: [
      u('c', 'degree Celsius', '\u00b0C', 1, 273.15),
      u('f', 'degree Fahrenheit', '\u00b0F', 5 / 9, 459.67),
      u('k', 'kelvin', 'K', 1),
      u('r', 'degree Rankine', '\u00b0R', 5 / 9)
    ] },
    { id: 'volume', name: 'Volume', units: [
      u('ml', 'milliliter', 'mL', 1e-3),
      u('l', 'liter', 'L', 1),
      u('m3', 'cubic meter', 'm\u00b3', 1e3),
      u('tsp', 'teaspoon (US)', 'tsp', GAL / 768),
      u('tbsp', 'tablespoon (US)', 'tbsp', GAL / 256),
      u('floz', 'fluid ounce (US)', 'fl oz', GAL / 128),
      u('cup', 'cup (US)', 'cup', GAL / 16),
      u('pt', 'pint (US)', 'pt', GAL / 8),
      u('qt', 'quart (US)', 'qt', GAL / 4),
      u('gal', 'gallon (US)', 'gal', GAL),
      u('impfloz', 'fluid ounce (imperial)', 'fl oz', IMP_GAL / 160),
      u('imppt', 'pint (imperial)', 'pt', IMP_GAL / 8),
      u('impgal', 'gallon (imperial)', 'gal', IMP_GAL),
      u('in3', 'cubic inch', 'in\u00b3', IN * IN * IN * 1000),
      u('ft3', 'cubic foot', 'ft\u00b3', FT * FT * FT * 1000)
    ] },
    { id: 'area', name: 'Area', units: [
      u('mm2', 'square millimeter', 'mm\u00b2', 1e-6),
      u('cm2', 'square centimeter', 'cm\u00b2', 1e-4),
      u('m2', 'square meter', 'm\u00b2', 1),
      u('ha', 'hectare', 'ha', 1e4),
      u('km2', 'square kilometer', 'km\u00b2', 1e6),
      u('in2', 'square inch', 'in\u00b2', IN * IN),
      u('ft2', 'square foot', 'ft\u00b2', FT * FT),
      u('yd2', 'square yard', 'yd\u00b2', YD * YD),
      u('ac', 'acre', 'ac', 4840 * YD * YD),
      u('mi2', 'square mile', 'mi\u00b2', MI * MI)
    ] },
    { id: 'speed', name: 'Speed', units: [
      u('mps', 'meter per second', 'm/s', 1),
      u('kmh', 'kilometer per hour', 'km/h', 1000 / 3600),
      u('mph', 'mile per hour', 'mph', MI / 3600),
      u('kn', 'knot', 'kn', 1852 / 3600),
      u('fps', 'foot per second', 'ft/s', FT)
    ] },
    { id: 'time', name: 'Time', units: [
      u('ns', 'nanosecond', 'ns', 1e-9),
      u('us', 'microsecond', '\u00b5s', 1e-6),
      u('ms', 'millisecond', 'ms', 1e-3),
      u('s', 'second', 's', 1),
      u('min', 'minute', 'min', 60),
      u('h', 'hour', 'h', 3600),
      u('d', 'day', 'd', DAY),
      u('wk', 'week', 'wk', 7 * DAY),
      u('yr', 'year (365.25 days)', 'yr', 365.25 * DAY)
    ] },
    // Decimal prefixes (kB = 1000 B) and binary ones (KiB = 1024 B) side by
    // side: the gap between them is what people come here to look up.
    { id: 'data', name: 'Data', units: [
      u('bit', 'bit', 'bit', 1 / 8),
      u('B', 'byte', 'B', 1),
      u('kbit', 'kilobit', 'kbit', 1e3 / 8),
      u('Mbit', 'megabit', 'Mbit', 1e6 / 8),
      u('Gbit', 'gigabit', 'Gbit', 1e9 / 8),
      u('kB', 'kilobyte', 'kB', 1e3),
      u('MB', 'megabyte', 'MB', 1e6),
      u('GB', 'gigabyte', 'GB', 1e9),
      u('TB', 'terabyte', 'TB', 1e12),
      u('PB', 'petabyte', 'PB', 1e15),
      u('KiB', 'kibibyte', 'KiB', 1024),
      u('MiB', 'mebibyte', 'MiB', 1024 * 1024),
      u('GiB', 'gibibyte', 'GiB', Math.pow(1024, 3)),
      u('TiB', 'tebibyte', 'TiB', Math.pow(1024, 4)),
      u('PiB', 'pebibyte', 'PiB', Math.pow(1024, 5))
    ] },
    { id: 'pressure', name: 'Pressure', units: [
      u('Pa', 'pascal', 'Pa', 1),
      u('hPa', 'hectopascal', 'hPa', 100),
      u('kPa', 'kilopascal', 'kPa', 1e3),
      u('MPa', 'megapascal', 'MPa', 1e6),
      u('bar', 'bar', 'bar', 1e5),
      u('mbar', 'millibar', 'mbar', 100),
      u('atm', 'standard atmosphere', 'atm', 101325),
      u('psi', 'pound per square inch', 'psi', LBF / (IN * IN)),
      u('mmHg', 'millimeter of mercury', 'mmHg', MMHG),
      u('inHg', 'inch of mercury', 'inHg', MMHG * 25.4),
      u('torr', 'torr', 'Torr', 101325 / 760)
    ] },
    { id: 'energy', name: 'Energy', units: [
      u('J', 'joule', 'J', 1),
      u('kJ', 'kilojoule', 'kJ', 1e3),
      u('MJ', 'megajoule', 'MJ', 1e6),
      u('cal', 'calorie', 'cal', 4.184),
      u('kcal', 'kilocalorie (food Calorie)', 'kcal', 4184),
      u('Wh', 'watt-hour', 'Wh', 3600),
      u('kWh', 'kilowatt-hour', 'kWh', 3.6e6),
      u('BTU', 'British thermal unit', 'BTU', 1055.05585262),
      u('ftlbf', 'foot-pound', 'ft\u00b7lbf', FT * LBF),
      u('eV', 'electronvolt', 'eV', 1.602176634e-19)
    ] }
  ];

  const byId = {};
  CATEGORIES.forEach(function (c) {
    c.byId = {};
    c.units.forEach(function (unit) { c.byId[unit.id] = unit; });
    byId[c.id] = c;
  });

  function category(id) { return byId[id] || null; }

  function unit(categoryId, unitId) {
    const c = byId[categoryId];
    return (c && c.byId[unitId]) || null;
  }

  // value in `from` → value in `to` (both unit ids in one category).
  function convert(value, categoryId, fromId, toId) {
    const a = unit(categoryId, fromId);
    const b = unit(categoryId, toId);
    if (!a || !b) throw new Error('Unknown unit: ' + categoryId + ' ' + fromId + ' → ' + toId);
    if (a === b) return value;
    const base = (value + a.offset) * a.factor;
    return base / b.factor - b.offset;
  }

  // Loose number parsing for a text field: spaces, underscores and
  // apostrophes as digit groups ("1 000", "1'000"), "1,000.5" and "1.000,5",
  // a lone decimal comma ("2,5"), e-notation ("1.5e-7", "3E8"), a leading
  // "+", and "×10^n". A lone comma followed by exactly three digits
  // after a first group of 1–3 digits ("1,000", not "0,125") is a thousands
  // separator. Unicode minus signs count as "-" anywhere ("1.5e\u22127").
  // Returns a finite number or null.
  function parseNumber(text) {
    let s = String(text == null ? '' : text).trim()
      .replace(/[\s_'\u00a0\u202f]/g, '')
      .replace(/\u2212/g, '-')
      .replace(/(?:\u00d7|x|\*)10\^?/i, 'e');
    if (!s) return null;
    const comma = s.lastIndexOf(',');
    const dot = s.lastIndexOf('.');
    if (comma >= 0 && dot >= 0) {
      // Whichever comes last is the decimal mark.
      s = comma > dot ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, '');
    } else if (comma >= 0) {
      const groups = s.split(',');
      // Grouping needs a first group of 1–3 digits that doesn't start with 0:
      // "0,125", ",123" and "1234,567" are decimal commas.
      const thousands = groups.length > 1 && /^[+-]?[1-9]\d{0,2}$/.test(groups[0]) &&
        groups.slice(1).every(function (g, i, all) {
        return i === all.length - 1 ? /^\d{3}(e[+-]?\d+)?$/i.test(g) : /^\d{3}$/.test(g);
      });
      if (thousands) s = groups.join('');
      else if (groups.length === 2) s = groups.join('.');
      else return null;
    }
    if (!/^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i.test(s)) return null;
    const n = Number(s);
    return Number.isFinite(n) ? n : null;
  }

  // A number → { mantissa, exponent } for display, with `sig` significant
  // digits (default 10) and no float noise (0.1 + 0.2 shows as 0.3).
  // Scientific notation (exponent not null) for magnitudes ≥ 1e10 or < 1e-6:
  // past 10 digits a plain integer would show made-up trailing zeros.
  function parts(n, sig) {
    sig = sig || 10;
    if (!Number.isFinite(n)) return { mantissa: String(n), exponent: null };
    if (n === 0 || Object.is(n, -0)) return { mantissa: '0', exponent: null };
    const rounded = Number(n.toPrecision(sig));
    const abs = Math.abs(rounded);
    if (abs >= 1e10 || abs < 1e-6) {
      const e = rounded.toExponential(sig - 1).split('e');
      return { mantissa: trimZeros(e[0]), exponent: Number(e[1]) };
    }
    // toFixed with just enough decimals for `sig` significant digits.
    const decimals = Math.max(0, sig - 1 - Math.floor(Math.log10(abs)));
    return { mantissa: trimZeros(rounded.toFixed(Math.min(decimals, 100))), exponent: null };
  }

  function trimZeros(s) {
    return s.indexOf('.') < 0 ? s : s.replace(/0+$/, '').replace(/\.$/, '');
  }

  // Plain text a field can hold and parseNumber reads back: "2.54",
  // "1.5e21".
  function format(n, sig) {
    const p = parts(n, sig);
    return p.exponent === null ? p.mantissa : p.mantissa + 'e' + p.exponent;
  }

  // Digit grouping for reading (the table): a narrow no-break space every
  // three digits of the integer part, the SI style that no locale misreads
  // as a decimal mark. "1234567.891" → "1 234 567.891".
  function group(mantissa) {
    const m = /^(-?)(\d+)(\.\d+)?$/.exec(mantissa);
    if (!m || m[2].length < 5) return mantissa; // 1234 stays as is
    return m[1] + m[2].replace(/\B(?=(\d{3})+(?!\d))/g, '\u202f') + (m[3] || '');
  }

  const api = {
    CATEGORIES: CATEGORIES, category: category, unit: unit, convert: convert,
    parseNumber: parseNumber, parts: parts, format: format, group: group
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.UnitConvert = api;
})(this);
