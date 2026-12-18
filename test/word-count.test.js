// Run with: node --test test/*.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const T = require('../word-count/textstats.js');

const both = [{}, { fallback: true }];

test('empty and whitespace-only text count nothing but characters and lines', () => {
  for (const o of both) {
    const empty = T.stats('', o);
    assert.equal(empty.words, 0);
    assert.equal(empty.characters, 0);
    assert.equal(empty.sentences, 0);
    assert.equal(empty.paragraphs, 0);
    assert.equal(empty.lines, 0);
    assert.equal(empty.readingSeconds, 0);
    const blank = T.stats('  \n\n\t ', o);
    assert.equal(blank.words, 0);
    assert.equal(blank.characters, 6);
    assert.equal(blank.charactersNoSpaces, 0);
    assert.equal(blank.sentences, 0);
    assert.equal(blank.paragraphs, 0);
    assert.equal(blank.lines, 3);
  }
  assert.equal(T.stats(null).words, 0);
});

test('punctuation is not a word; contractions, decimals and hyphenated words are one', () => {
  for (const o of both) {
    assert.deepEqual(T.words('Hello, world! -- ... ?', o), ['Hello', 'world']);
    assert.deepEqual(T.words('Don\'t stop—e-mail me at 3.14 o\u2019clock', o),
      ['Don\'t', 'stop', 'e-mail', 'me', 'at', '3.14', 'o\u2019clock']);
    assert.deepEqual(T.words('a - b', o), ['a', 'b']); // a spaced dash joins nothing
  }
});

test('multilingual words: accents, Cyrillic, Greek, and languages without spaces', () => {
  for (const o of both) {
    assert.equal(T.words('Café naïve résumé', o).length, 3);
    assert.equal(T.words('Привет, мир. Как дела?', o).length, 4);
    assert.equal(T.words('Καλημέρα κόσμε', o).length, 2);
  }
  // Intl.Segmenter finds words in Chinese, Japanese and Thai; the regex
  // fallback can only split on spaces and punctuation.
  assert.deepEqual(T.words('こんにちは世界'), ['こんにちは', '世界']);
  assert.ok(T.words('我爱北京天安门').length >= 3);
  assert.deepEqual(T.words('สวัสดีครับ ผมชื่อ'), ['สวัสดี', 'ครับ', 'ผม', 'ชื่อ']);
  assert.deepEqual(T.words('我爱北京天安门。你好！', { fallback: true }), ['我爱北京天安门', '你好']);
});

test('characters are grapheme clusters: an emoji with a skin tone, a flag and a combining accent count as one each', () => {
  const s = '\u{1F44D}\u{1F3FD} \u{1F1EB}\u{1F1F7} e\u0301 \u{1F468}\u200D\u{1F469}\u200D\u{1F467}';
  assert.equal(T.countGraphemes(s), 7);
  assert.equal(T.stats(s).charactersNoSpaces, 4);
  // The fallback counts code points: worse, but never UTF-16 halves.
  assert.equal(T.countGraphemes('\u{1F600}x', { fallback: true }), 2);
});

test('sentences: abbreviations, ellipses, CJK full stops, and lines without punctuation', () => {
  for (const o of both) {
    assert.equal(T.countSentences('One. Two! Three?', o), 3);
    assert.equal(T.countSentences('Dr. Smith went home. He slept.', o), 2);
    assert.equal(T.countSentences('我爱北京。你好！', o), 2);
    assert.equal(T.countSentences('...', o), 0);
    assert.equal(T.countSentences('No full stop at all', o), 1);
  }
});

test('paragraphs are split by blank lines; lines count every line break', () => {
  const s = 'First line\nstill first paragraph\n\n\n  \nSecond\r\n\r\nThird\n';
  assert.equal(T.countParagraphs(s), 3);
  assert.equal(T.countLines(s), 9);
  assert.equal(T.countLines('one'), 1);
  assert.equal(T.countLines('one\n'), 2);
});

test('reading and speaking time use 238 and 150 words a minute', () => {
  const text = Array(476).fill('word').join(' ');
  const st = T.stats(text);
  assert.equal(st.readingSeconds, 120);
  assert.equal(Math.round(st.speakingSeconds), 190);
  assert.equal(T.formatDuration(0), '0 sec');
  assert.equal(T.formatDuration(0.2), '1 sec');
  assert.equal(T.formatDuration(45.4), '45 sec');
  assert.equal(T.formatDuration(60), '1 min');
  assert.equal(T.formatDuration(190.4), '3 min 10 sec');
  assert.equal(T.formatDuration(3599.6), '1 hr');
  assert.equal(T.formatDuration(3600 + 4 * 60 + 10), '1 hr 4 min');
});

test('top words: case-folded, most frequent first, ties in first-seen order, numbers skipped', () => {
  const list = T.words('The cat and the dog. THE cat! 42 42 42 Dog dog bird');
  assert.deepEqual(T.topWords(list, { limit: 3 }), [
    { word: 'the', count: 3 }, { word: 'dog', count: 3 }, { word: 'cat', count: 2 }
  ]);
  assert.deepEqual(T.topWords(list, { ignoreStopWords: true }).map((w) => w.word), ['dog', 'cat', 'bird']);
  assert.deepEqual(T.topWords(T.words('It\u2019s it\'s fine')), [{ word: 'it\'s', count: 2 }, { word: 'fine', count: 1 }]);
  assert.equal(T.topWords(T.words('a b c d e f g h i j k l m')).length, 10);
  assert.deepEqual(T.topWords([]), []);
});

test('limitStatus: none for blank or zero, then left / over', () => {
  assert.equal(T.limitStatus(10, 0), null);
  assert.equal(T.limitStatus(10, ''), null);
  assert.equal(T.limitStatus(10, 'x'), null);
  assert.deepEqual(T.limitStatus(100, 280), { limit: 280, ratio: 100 / 280, left: 180, over: false });
  assert.deepEqual(T.limitStatus(280, 280), { limit: 280, ratio: 1, left: 0, over: false });
  assert.deepEqual(T.limitStatus(300, 280), { limit: 280, ratio: 1, left: -20, over: true });
});

test('a long text counts quickly', () => {
  const text = 'The quick brown fox jumps over the lazy dog. '.repeat(20000); // ~900 KB
  const t0 = Date.now();
  const st = T.stats(text);
  assert.equal(st.words, 180000);
  assert.ok(Date.now() - t0 < 3000, 'took ' + (Date.now() - t0) + ' ms');
});
