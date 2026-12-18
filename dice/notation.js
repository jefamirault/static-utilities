// Dice notation and rolling, with no DOM, so test/ can require() it. In the
// browser it's window.DiceNotation.
//
// Notation: terms joined by + or -, each either dice or a whole number.
//   3d6        three six-sided dice        d20      one twenty-sided die
//   d%         a percentile die (d100)      4d6+2    dice plus a modifier
//   2d20kh1    keep the highest 1 (advantage); kl = keep lowest; k = kh
//   4d6dl1     drop the lowest 1; dh = drop highest
// Spaces and case don't matter. Anything else is refused with a message, and
// sizes are capped (100 dice in all, 1000 sides, 20 terms, modifiers up to
// 100000) so a typo can't freeze the page.
//
// Randomness: crypto.getRandomValues, mapped to 1..sides by rejection
// sampling so every face is exactly as likely (see randomBelow).
(function (root) {
  const LIMITS = { dice: 100, sides: 1000, terms: 20, modifier: 100000, length: 200 };
  const TWO_32 = 4294967296;

  function cryptoU32() {
    const a = new Uint32Array(1);
    crypto.getRandomValues(a);
    return a[0];
  }

  // A uniform integer in [0, n): values from the top of the 32-bit range
  // that would make small results more likely are redrawn.
  function randomBelow(n, u32) {
    if (!Number.isInteger(n) || n < 1 || n > TWO_32) throw new RangeError('n must be an integer from 1 to 2^32');
    const next = u32 || cryptoU32;
    const limit = TWO_32 - (TWO_32 % n);
    for (;;) {
      const x = next();
      if (x < limit) return x % n;
    }
  }

  const TERM = /(\d*)d(\d+|%)(?:(kh|kl|dh|dl|k)(\d+)?)?|(\d+)/y;

  function fail(error) {
    return { ok: false, error: error };
  }

  // Parse notation into { ok: true, terms, dice } or { ok: false, error }.
  // Never throws.
  function parse(input) {
    if (typeof input !== 'string') return fail('Type some dice, like 3d6+2.');
    if (input.length > LIMITS.length) return fail('That’s too long.');
    // Spaces are fine around + and -, but not inside a term: "3d6 2" is a
    // mistake, not 3d62.
    const s = input.trim().replace(/\s*([+-])\s*/g, '$1').toLowerCase();
    if (!s) return fail('Type some dice, like 3d6+2.');
    if (/\s/.test(s)) return fail('Use + or - between terms, not spaces.');

    const terms = [];
    let dice = 0;
    let i = 0;
    while (i < s.length) {
      let sign = 1;
      if (s[i] === '+' || s[i] === '-') {
        sign = s[i] === '-' ? -1 : 1;
        i++;
      } else if (terms.length) {
        return fail('Expected + or - before “' + s.slice(i, i + 8) + '”.');
      }
      TERM.lastIndex = i;
      const m = TERM.exec(s);
      if (!m) return fail(i >= s.length ? 'Ends with a sign: add a number or dice after it.' : 'Can’t read “' + s.slice(i, i + 8) + '”.');
      i = TERM.lastIndex;
      if (terms.length >= LIMITS.terms) return fail('At most ' + LIMITS.terms + ' terms.');

      if (m[5] !== undefined) {
        const value = Number(m[5]);
        if (value > LIMITS.modifier) return fail('Numbers go up to ' + LIMITS.modifier + '.');
        terms.push({ kind: 'num', sign: sign, value: value });
        continue;
      }
      const count = m[1] === '' ? 1 : Number(m[1]);
      const sides = m[2] === '%' ? 100 : Number(m[2]);
      if (count < 1) return fail('Roll at least one die.');
      if (sides < 2) return fail('A die needs at least 2 sides.');
      if (sides > LIMITS.sides) return fail('Dice go up to ' + LIMITS.sides + ' sides.');
      dice += count;
      if (dice > LIMITS.dice) return fail('At most ' + LIMITS.dice + ' dice at once.');

      let keep = null;
      if (m[3]) {
        const op = m[3] === 'k' ? 'kh' : m[3];
        const n = m[4] === undefined ? 1 : Number(m[4]);
        if (op[0] === 'k' && (n < 1 || n > count)) return fail('Keep between 1 and ' + count + ' of ' + count + 'd' + sides + '.');
        if (op[0] === 'd' && n >= count) return fail('Dropping ' + n + ' of ' + count + ' dice leaves none.');
        keep = { op: op, n: n };
      }
      terms.push({ kind: 'dice', sign: sign, count: count, sides: sides, keep: keep });
    }
    return { ok: true, terms: terms, dice: dice };
  }

  // The notation written out in one standard way: "2d20kh1+5".
  function format(parsed) {
    return parsed.terms.map(function (t, i) {
      const sign = t.sign < 0 ? '-' : (i ? '+' : '');
      if (t.kind === 'num') return sign + t.value;
      return sign + t.count + 'd' + t.sides + (t.keep ? t.keep.op + t.keep.n : '');
    }).join('');
  }

  // How many dice a term counts towards the total.
  function keptCount(t) {
    if (!t.keep) return t.count;
    return t.keep.op[0] === 'k' ? t.keep.n : t.count - t.keep.n;
  }

  // Which dice count. Highest-first or lowest-first order; ties go to the
  // earlier die, so the result is the same however the dice are laid out.
  function keptMask(rolls, keep) {
    if (!keep) return rolls.map(function () { return true; });
    const wantHigh = keep.op === 'kh' || keep.op === 'dl';
    const n = keep.op[0] === 'k' ? keep.n : rolls.length - keep.n;
    const order = rolls.map(function (v, i) { return i; }).sort(function (a, b) {
      return (wantHigh ? rolls[b] - rolls[a] : rolls[a] - rolls[b]) || a - b;
    });
    const mask = rolls.map(function () { return false; });
    order.slice(0, n).forEach(function (i) { mask[i] = true; });
    return mask;
  }

  // Roll a parsed expression: each dice term gets its rolls, which of them
  // count, and its value (signed); the total adds every term.
  function roll(parsed, u32) {
    let total = 0;
    const terms = parsed.terms.map(function (t) {
      if (t.kind === 'num') {
        total += t.sign * t.value;
        return Object.assign({}, t, { total: t.sign * t.value });
      }
      const rolls = [];
      for (let i = 0; i < t.count; i++) rolls.push(1 + randomBelow(t.sides, u32));
      const kept = keptMask(rolls, t.keep);
      const sum = rolls.reduce(function (acc, v, i) { return acc + (kept[i] ? v : 0); }, 0);
      total += t.sign * sum;
      return Object.assign({}, t, { rolls: rolls, kept: kept, total: t.sign * sum });
    });
    return { terms: terms, total: total };
  }

  // The lowest and highest totals the expression can make.
  function range(parsed) {
    let min = 0;
    let max = 0;
    parsed.terms.forEach(function (t) {
      const lo = t.kind === 'num' ? t.value : keptCount(t);
      const hi = t.kind === 'num' ? t.value : keptCount(t) * t.sides;
      if (t.sign > 0) { min += lo; max += hi; } else { min -= hi; max -= lo; }
    });
    return { min: min, max: max };
  }

  // Add one die of the given size to notation (for the die buttons): adds to
  // a plain "+Nd<sides>" term if there is one, otherwise appends a term.
  // Unreadable notation is replaced. Returns the new notation, or the old one
  // if it's already at the dice limit.
  function addDie(notation, sides) {
    const parsed = parse(notation);
    if (!parsed.ok) return '1d' + sides;
    if (parsed.dice >= LIMITS.dice) return format(parsed);
    const term = parsed.terms.find(function (t) { return t.kind === 'dice' && t.sign > 0 && t.sides === sides && !t.keep; });
    if (term) {
      term.count++;
    } else {
      if (parsed.terms.length >= LIMITS.terms) return format(parsed);
      // Dice before the modifiers: "1d20+5" + d6 → "1d20+1d6+5".
      const at = parsed.terms.findIndex(function (t) { return t.kind === 'num'; });
      const add = { kind: 'dice', sign: 1, count: 1, sides: sides, keep: null };
      if (at < 0) parsed.terms.push(add); else parsed.terms.splice(at, 0, add);
    }
    return format(parsed);
  }

  function coin(u32) {
    return randomBelow(2, u32) === 0 ? 'heads' : 'tails';
  }

  const api = {
    LIMITS: LIMITS,
    randomBelow: randomBelow,
    parse: parse,
    format: format,
    roll: roll,
    range: range,
    addDie: addDie,
    keptMask: keptMask,
    coin: coin
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.DiceNotation = api;
})(this);
