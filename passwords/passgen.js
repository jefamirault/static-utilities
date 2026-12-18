// Password and passphrase generation with no DOM, so test/ can require() it.
// In the browser it's window.PassGen.
//
// Randomness: every draw is a 32-bit value from crypto.getRandomValues, turned
// into a number below n by rejection sampling (values at or above the largest
// multiple of n are thrown away and redrawn), so no result is more likely than
// another. `x % n` alone would favour small results whenever n doesn't divide
// 2^32.
//
// Entropy is reported for the distribution actually produced:
// - A password is drawn uniformly from the whole pool, and redrawn until it has
//   a character of every chosen class. That makes it uniform over exactly the
//   strings that satisfy the rule, so its entropy is log2(how many there are),
//   counted by inclusion–exclusion. (Forcing one character from each class and
//   shuffling would not be uniform, and its entropy would be harder to state
//   honestly.)
// - A passphrase is k words drawn independently from the 1,296-word list:
//   k·log2(1296). "Add a number" appends one digit to one of the k words:
//   log2(10k) more.
(function (root) {
  const TWO_32 = 4294967296;

  function cryptoU32() {
    const a = new Uint32Array(1);
    crypto.getRandomValues(a);
    return a[0];
  }

  // A uniform integer in [0, n). u32 returns uniform integers in [0, 2^32).
  function randomBelow(n, u32) {
    if (!Number.isInteger(n) || n < 1 || n > TWO_32) throw new RangeError('n must be an integer from 1 to 2^32');
    const next = u32 || cryptoU32;
    const limit = TWO_32 - (TWO_32 % n);
    for (;;) {
      const x = next();
      if (x < limit) return x % n;
    }
  }

  const CLASSES = {
    lower: 'abcdefghijklmnopqrstuvwxyz',
    upper: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ',
    digits: '0123456789',
    // ASCII punctuation minus the quotes, backtick and backslash, which break
    // out of strings in shells, config files and code.
    symbols: '!#$%&()*+,-./:;<=>?@[]^_{|}~'
  };
  const CLASS_NAMES = ['lower', 'upper', 'digits', 'symbols'];
  const LOOK_ALIKES = 'Il1|O0';

  const LIMITS = { minLength: 8, maxLength: 128, minWords: 3, maxWords: 12 };
  const SEPARATORS = ['-', ' ', '.', '_'];

  function clampInt(value, min, max, fallback) {
    const n = Math.round(Number(value));
    if (!Number.isFinite(n)) return fallback;
    return Math.min(max, Math.max(min, n));
  }

  // Fills in and corrects options: length in range, at least one class
  // (lower case if none was chosen).
  function passwordOptions(o) {
    o = o || {};
    const out = {
      length: clampInt(o.length, LIMITS.minLength, LIMITS.maxLength, 20),
      avoidLookAlikes: !!o.avoidLookAlikes
    };
    CLASS_NAMES.forEach(function (name) { out[name] = o[name] === undefined ? true : !!o[name]; });
    if (!CLASS_NAMES.some(function (name) { return out[name]; })) out.lower = true;
    return out;
  }

  // The chosen classes as strings of characters, look-alikes removed if asked.
  function pools(o) {
    o = passwordOptions(o);
    return CLASS_NAMES.filter(function (name) { return o[name]; }).map(function (name) {
      let chars = CLASSES[name];
      if (o.avoidLookAlikes) chars = chars.split('').filter(function (c) { return LOOK_ALIKES.indexOf(c) < 0; }).join('');
      return chars;
    });
  }

  function password(opts, u32) {
    const o = passwordOptions(opts);
    const classes = pools(o);
    const all = classes.join('');
    // Redraw until every class is present. Even the worst case (8 characters
    // of all four classes, look-alikes removed) is accepted over 40% of
    // the time, so this ends quickly; the cap only guards against a broken
    // random source.
    for (let attempt = 0; attempt < 100000; attempt++) {
      let s = '';
      for (let i = 0; i < o.length; i++) s += all[randomBelow(all.length, u32)];
      if (classes.every(function (chars) { return hasAny(s, chars); })) return s;
    }
    throw new Error('random source keeps failing the class rule');
  }

  function hasAny(s, chars) {
    for (let i = 0; i < s.length; i++) if (chars.indexOf(s[i]) >= 0) return true;
    return false;
  }

  // How many strings of the chosen length use only the pool and contain every
  // chosen class: inclusion–exclusion over the classes left out. Exact, as a
  // BigInt.
  function passwordCount(opts) {
    const o = passwordOptions(opts);
    const sizes = pools(o).map(function (c) { return c.length; });
    const total = sizes.reduce(function (a, b) { return a + b; }, 0);
    let count = 0n;
    for (let mask = 0; mask < (1 << sizes.length); mask++) {
      let left = total;
      let bits = 0;
      sizes.forEach(function (size, i) {
        if (mask & (1 << i)) { left -= size; bits++; }
      });
      const term = BigInt(left) ** BigInt(o.length);
      count += bits % 2 ? -term : term;
    }
    return count;
  }

  // log2 of a positive BigInt, to double precision.
  function log2Big(n) {
    const bin = n.toString(2);
    if (bin.length <= 53) return Math.log2(Number(n));
    return Math.log2(parseInt(bin.slice(0, 53), 2)) + (bin.length - 53);
  }

  function passwordEntropy(opts) {
    return log2Big(passwordCount(opts));
  }

  function passphraseOptions(o) {
    o = o || {};
    return {
      words: clampInt(o.words, LIMITS.minWords, LIMITS.maxWords, 5),
      separator: SEPARATORS.indexOf(o.separator) >= 0 ? o.separator : '-',
      capitalize: !!o.capitalize,
      number: !!o.number
    };
  }

  function passphrase(opts, list, u32) {
    const o = passphraseOptions(opts);
    const words = [];
    for (let i = 0; i < o.words; i++) {
      let w = list[randomBelow(list.length, u32)];
      if (o.capitalize) w = w[0].toUpperCase() + w.slice(1);
      words.push(w);
    }
    if (o.number) {
      const at = randomBelow(o.words, u32);
      words[at] += String(randomBelow(10, u32));
    }
    return words.join(o.separator);
  }

  function passphraseEntropy(opts, listLength) {
    const o = passphraseOptions(opts);
    return o.words * Math.log2(listLength) + (o.number ? Math.log2(10 * o.words) : 0);
  }

  // A plain-words rating for the bits, for people who don't think in bits.
  function strength(bits) {
    if (bits < 45) return 'weak';
    if (bits < 65) return 'fair';
    if (bits < 90) return 'strong';
    return 'very strong';
  }

  const api = {
    randomBelow: randomBelow,
    CLASSES: CLASSES,
    LOOK_ALIKES: LOOK_ALIKES,
    LIMITS: LIMITS,
    SEPARATORS: SEPARATORS,
    passwordOptions: passwordOptions,
    pools: pools,
    password: password,
    passwordCount: passwordCount,
    passwordEntropy: passwordEntropy,
    log2Big: log2Big,
    passphraseOptions: passphraseOptions,
    passphrase: passphrase,
    passphraseEntropy: passphraseEntropy,
    strength: strength
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.PassGen = api;
})(this);
