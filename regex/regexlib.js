// Regex evaluation and result shaping for the regex tester: no DOM, so the
// tests in test/ can load it with require(). In the browser it's
// self.RegexLib, loaded by the page (for segments) and by regex-worker.js
// (importScripts), which is where patterns actually run: a pattern can
// backtrack for minutes, and only a worker can be stopped.
(function (root) {
  const FLAGS = 'dgimsuy';
  const MAX_MATCHES = 1000;

  // Known flags only, each once, in a fixed order.
  function normalizeFlags(flags) {
    const set = String(flags || '');
    return FLAGS.split('').filter(function (f) { return set.indexOf(f) !== -1; }).join('');
  }

  // The name of each capturing group, by number: groupNames('(a)(?<y>b)')
  // is [null, 'y']. Escapes, character classes, non-capturing groups and
  // lookarounds are skipped. (The match object only maps names to values,
  // not to group numbers, so the pattern has to be read.)
  function groupNames(pattern) {
    const names = [];
    const p = String(pattern);
    let inClass = false;
    for (let i = 0; i < p.length; i++) {
      const c = p[i];
      if (c === '\\') { i++; continue; }
      if (inClass) { if (c === ']') inClass = false; continue; }
      if (c === '[') {
        // In JavaScript "[]" and "[^]" are complete classes: a ']' right
        // after the '[' (or '[^') closes it.
        inClass = true;
        if (p[i + 1] === '^') i++;
        continue;
      }
      if (c !== '(') continue;
      if (p[i + 1] !== '?') { names.push(null); continue; }
      if (p[i + 2] === '<' && p[i + 3] !== '=' && p[i + 3] !== '!') {
        const end = p.indexOf('>', i + 3);
        names.push(end === -1 ? null : p.slice(i + 3, end));
      }
    }
    return names;
  }

  // A match as plain data the page can draw (and postMessage can copy).
  // Unmatched groups are null, so "matched an empty string" and "didn't
  // take part" stay different. Positions come from the d flag when set.
  function shapeMatch(m, names) {
    const groups = [];
    for (let k = 1; k < m.length; k++) {
      const g = { n: k, name: (names && names[k - 1]) || null, value: m[k] === undefined ? null : m[k] };
      if (m.indices && m.indices[k]) { g.start = m.indices[k][0]; g.end = m.indices[k][1]; }
      groups.push(g);
    }
    return { index: m.index, end: m.index + m[0].length, text: m[0], groups: groups };
  }

  // Run a pattern over text. Without g or y that's the first match; with g,
  // every match (at most max); with y alone, the one match at position 0.
  // An empty match moves on by one character (a whole code point with u),
  // the same way String.prototype.matchAll does, so it can't loop forever.
  function run(job) {
    const flags = normalizeFlags(job.flags);
    const text = String(job.text == null ? '' : job.text);
    const max = job.max || MAX_MATCHES;
    let re;
    try {
      re = new RegExp(String(job.pattern == null ? '' : job.pattern), flags);
    } catch (e) {
      // V8 says "Invalid regular expression: /(/g: Unterminated group":
      // keep the part after the echoed pattern.
      return { ok: false, error: String(e.message).replace(/^Invalid regular expression: \/[\s\S]*\/[a-z]*: /, '') };
    }
    const names = groupNames(re.source);
    const matches = [];
    let truncated = false;
    if (flags.indexOf('g') === -1) {
      const m = re.exec(text);
      if (m) matches.push(shapeMatch(m, names));
    } else {
      let m;
      while ((m = re.exec(text)) !== null) {
        if (matches.length >= max) { truncated = true; break; }
        matches.push(shapeMatch(m, names));
        if (m[0] === '') re.lastIndex = advance(text, re.lastIndex, flags.indexOf('u') !== -1);
      }
    }
    const out = { ok: true, flags: flags, matches: matches, truncated: truncated };
    if (typeof job.replacement === 'string') {
      out.replaced = text.replace(new RegExp(re.source, flags), job.replacement);
    }
    return out;
  }

  function advance(text, i, unicode) {
    if (unicode && i < text.length) {
      const c = text.charCodeAt(i);
      if (c >= 0xd800 && c <= 0xdbff) {
        const d = text.charCodeAt(i + 1);
        if (d >= 0xdc00 && d <= 0xdfff) return i + 2;
      }
    }
    return i + 1;
  }

  // Split text into plain runs and matched runs for highlighting:
  // [{ text, match: k | null }]. Matches come in order without overlap; an
  // empty match is an empty run (the page draws it as a thin marker).
  function segments(text, matches) {
    const out = [];
    let at = 0;
    matches.forEach(function (m, k) {
      if (m.index < at) return; // defensive: never overlap
      if (m.index > at) out.push({ text: text.slice(at, m.index), match: null });
      out.push({ text: text.slice(m.index, m.end), match: k });
      at = m.end;
    });
    if (at < text.length) out.push({ text: text.slice(at), match: null });
    return out;
  }

  // A one-line summary for the status line.
  function summary(result) {
    if (!result.ok) return result.error;
    const n = result.matches.length;
    if (!n) return 'No match';
    return (result.truncated ? 'First ' + n + ' matches shown' : n === 1 ? '1 match' : n + ' matches');
  }

  const api = { run: run, shapeMatch: shapeMatch, groupNames: groupNames, segments: segments, normalizeFlags: normalizeFlags,
                summary: summary, FLAGS: FLAGS, MAX_MATCHES: MAX_MATCHES };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.RegexLib = api;
})(this);
