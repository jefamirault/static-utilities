// Text statistics for the word counter: no DOM, so the tests in test/ can
// load it with require(). In the browser it's window.TextStats.
//
// Words, characters and sentences come from Intl.Segmenter where the engine
// has it: it knows that an emoji with a skin tone or a flag is one character,
// and it can find word boundaries in languages written without spaces
// (Chinese, Japanese, Thai). Without it, a Unicode regex is the fallback.
(function (root) {
  const WORDS_PER_MINUTE_READ = 238;
  const WORDS_PER_MINUTE_SPEAK = 150;

  const hasSegmenter = typeof Intl !== 'undefined' && typeof Intl.Segmenter === 'function';
  const segmenters = {};
  function segmenter(granularity) {
    if (!segmenters[granularity]) segmenters[granularity] = new Intl.Segmenter(undefined, { granularity: granularity });
    return segmenters[granularity];
  }

  const LETTER_OR_DIGIT = /[\p{L}\p{N}]/u;
  const LETTER = /\p{L}/u;
  const HYPHEN = /^[-\u2010\u2011]$/;
  // Abbreviations that end in a dot without ending the sentence.
  const ABBREVIATION = /(?:^|[\s(])(?:Mr|Mrs|Ms|Mx|Dr|Prof|Sr|Jr|St|Mt|vs|approx|e\.g|i\.e|cf)\.[\s"'\u201d\u2019]*$/i;
  // A word for the fallback: letters, marks and digits, joined by an inner
  // apostrophe, hyphen or dot ("don't", "e-mail", "3.14").
  const WORD_RE = /[\p{L}\p{M}\p{N}]+(?:['\u2019.\-][\p{L}\p{M}\p{N}]+)*/gu;

  function normalize(text) {
    return String(text == null ? '' : text).replace(/\r\n?/g, '\n');
  }

  // Characters as a reader sees them (grapheme clusters): "👍🏽" and "é"
  // written as e + accent are one each.
  function countGraphemes(text, opts) {
    if (!text) return 0;
    if (hasSegmenter && !(opts && opts.fallback)) {
      let n = 0;
      for (const g of segmenter('grapheme').segment(text)) if (g) n++;
      return n;
    }
    return Array.from(text).length;
  }

  // Word-like segments, with hyphenated compounds kept whole: ICU splits
  // "e-mail" in two, but word processors count it as one word.
  function words(text, opts) {
    text = normalize(text);
    if (hasSegmenter && !(opts && opts.fallback)) {
      const out = [];
      let joinNext = false;
      let last = null;
      for (const s of segmenter('word').segment(text)) {
        if (s.isWordLike) {
          if (joinNext) out[out.length - 1] += '-' + s.segment;
          else out.push(s.segment);
          joinNext = false;
          last = s;
        } else {
          joinNext = last !== null && HYPHEN.test(s.segment) && s.index === last.index + last.segment.length;
          last = null;
        }
      }
      return out;
    }
    return text.match(WORD_RE) || [];
  }

  // Sentences that hold at least one letter or digit: a stray "..." or a
  // blank line isn't one.
  function countSentences(text, opts) {
    text = normalize(text);
    let parts;
    if (hasSegmenter && !(opts && opts.fallback)) {
      parts = [];
      for (const s of segmenter('sentence').segment(text)) parts.push(s.segment);
    } else {
      parts = text.split(/(?<=[.!?\u2026]["'\u201d\u2019)\]]*)\s+|(?<=[\u3002\uff01\uff1f])|\n\s*\n/u);
    }
    let count = 0;
    let open = false; // the previous part ended in an abbreviation
    for (const p of parts) {
      if (LETTER_OR_DIGIT.test(p) && !open) count++;
      open = ABBREVIATION.test(p) && !/\n\s*\n\s*$/.test(p);
    }
    return count;
  }

  // Blocks of text separated by one or more blank lines.
  function countParagraphs(text) {
    return normalize(text).split(/\n[ \t]*(?:\n[ \t]*)+/).filter(function (p) { return /\S/.test(p); }).length;
  }

  // Lines as an editor numbers them: empty text has none, anything else has
  // one more than it has line breaks.
  function countLines(text) {
    text = normalize(text);
    return text ? text.split('\n').length : 0;
  }

  // "0 sec", "12 sec", "3 min 5 sec", "1 hr 4 min".
  function formatDuration(seconds) {
    if (!(seconds > 0)) return '0 sec';
    let s = Math.max(1, Math.round(seconds));
    if (s < 60) return s + ' sec';
    if (s < 3600) {
      const m = Math.floor(s / 60);
      const r = s % 60;
      return m + ' min' + (r ? ' ' + r + ' sec' : '');
    }
    const totalMin = Math.round(s / 60);
    const h = Math.floor(totalMin / 60);
    const m = totalMin % 60;
    return h + ' hr' + (m ? ' ' + m + ' min' : '');
  }

  // Common English words left out of the frequency list when the visitor
  // asks. Written for this app, so no license to worry about.
  const STOP_WORDS = new Set((
    'a about above after again against all am an and any are as at be because been before being below ' +
    'between both but by can could did do does doing down during each few for from further had has have ' +
    'having he her here hers herself him himself his how i if in into is it its itself just me more most ' +
    'my myself no nor not now of off on once only or other our ours ourselves out over own same she should ' +
    'so some such than that the their theirs them themselves then there these they this those through to ' +
    'too under until up very was we were what when where which while who whom why will with would you your ' +
    'yours yourself yourselves also may might must shall us let get got one two its it\'s i\'m don\'t ' +
    'can\'t won\'t isn\'t aren\'t wasn\'t weren\'t didn\'t doesn\'t haven\'t hasn\'t you\'re they\'re we\'re'
  ).split(/\s+/));

  // The most frequent words, case-folded, most frequent first; ties keep the
  // order they first appeared in. Tokens without a letter (numbers) are
  // skipped.
  function topWords(list, opts) {
    opts = opts || {};
    const limit = opts.limit || 10;
    const counts = new Map();
    for (const w of list) {
      if (!LETTER.test(w)) continue;
      const key = w.toLowerCase().replace(/\u2019/g, '\'');
      if (opts.ignoreStopWords && STOP_WORDS.has(key)) continue;
      counts.set(key, (counts.get(key) || 0) + 1);
    }
    return Array.from(counts, function (e) { return { word: e[0], count: e[1] }; })
      .sort(function (a, b) { return b.count - a.count; }) // stable: ties stay in first-seen order
      .slice(0, limit);
  }

  // Where a character count stands against a limit (0 or blank = no limit).
  function limitStatus(count, limit) {
    limit = Math.floor(Number(limit));
    if (!(limit > 0)) return null;
    return { limit: limit, ratio: Math.min(1, count / limit), left: limit - count, over: count > limit };
  }

  function stats(text, opts) {
    text = normalize(text);
    const list = words(text, opts);
    return {
      words: list.length,
      characters: countGraphemes(text, opts),
      charactersNoSpaces: countGraphemes(text.replace(/\s+/g, ''), opts),
      sentences: countSentences(text, opts),
      paragraphs: countParagraphs(text),
      lines: countLines(text),
      readingSeconds: list.length / WORDS_PER_MINUTE_READ * 60,
      speakingSeconds: list.length / WORDS_PER_MINUTE_SPEAK * 60,
      wordList: list
    };
  }

  const api = {
    stats: stats, words: words, countGraphemes: countGraphemes, countSentences: countSentences,
    countParagraphs: countParagraphs, countLines: countLines, formatDuration: formatDuration,
    topWords: topWords, limitStatus: limitStatus, STOP_WORDS: STOP_WORDS,
    WORDS_PER_MINUTE_READ: WORDS_PER_MINUTE_READ, WORDS_PER_MINUTE_SPEAK: WORDS_PER_MINUTE_SPEAK
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.TextStats = api;
})(this);
