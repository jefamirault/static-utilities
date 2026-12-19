// Word & character counter. Every keystroke recounts the whole text: the
// counts come from Intl.Segmenter (see textstats.js), which is fast enough
// for a long essay, and recounting is simpler and safer than patching counts
// incrementally. Recounts are coalesced to one per animation frame so a big
// paste or a held-down key never queues up work.
//
// The text, the character limit and the stop-word toggle are kept in
// localStorage (word-count:text / :limit / :stop). The screen-reader status
// is only updated after a pause in typing, so it doesn't chatter.
(function () {
  const S = window.TextStats;
  const $ = function (id) { return document.getElementById(id); };
  const KEY = { text: 'word-count:text', limit: 'word-count:limit', stop: 'word-count:stop' };

  const text = $('wc-text');
  const out = {
    words: $('st-words'), chars: $('st-chars'), nospace: $('st-nospace'), sentences: $('st-sentences'),
    paragraphs: $('st-paragraphs'), lines: $('st-lines'), read: $('st-read'), speak: $('st-speak')
  };
  const limitInput = $('wc-limit');
  const limitChips = Array.from(document.querySelectorAll('.limit-presets .chip'));
  const limitBar = $('wc-limit-bar');
  const limitFill = limitBar.firstElementChild;
  const limitText = $('wc-limit-text');
  const stopToggle = $('wc-stop');
  const topList = $('wc-top');
  const topEmpty = $('wc-top-empty');
  const status = $('wc-status');
  const clearBtn = $('wc-clear');

  function load(key) {
    try { return localStorage.getItem(key); } catch (e) { return null; }
  }
  function save(key, value) {
    try { localStorage.setItem(key, value); } catch (e) { /* private mode or full: counting still works */ }
  }

  let limit = Number(load(KEY.limit)) || 0;
  text.value = load(KEY.text) || '';
  stopToggle.checked = load(KEY.stop) === '1';

  const number = new Intl.NumberFormat();
  let last = null;

  function recount() {
    frame = 0;
    last = S.stats(text.value);
    out.words.textContent = number.format(last.words);
    out.chars.textContent = number.format(last.characters);
    out.nospace.textContent = number.format(last.charactersNoSpaces);
    out.sentences.textContent = number.format(last.sentences);
    out.paragraphs.textContent = number.format(last.paragraphs);
    out.lines.textContent = number.format(last.lines);
    out.read.textContent = S.formatDuration(last.readingSeconds);
    out.speak.textContent = S.formatDuration(last.speakingSeconds);
    drawLimit();
    drawTop();
  }

  function drawLimit() {
    limitChips.forEach(function (chip) {
      chip.setAttribute('aria-pressed', String(Number(chip.dataset.limit) === limit));
    });
    const st = last && S.limitStatus(last.characters, limit);
    limitBar.hidden = limitText.hidden = !st;
    if (!st) return;
    limitFill.style.transform = 'scaleX(' + st.ratio + ')';
    limitBar.classList.toggle('is-over', st.over);
    limitBar.classList.toggle('is-near', !st.over && st.left <= Math.max(10, st.limit * 0.1));
    limitText.classList.toggle('is-over', st.over);
    limitText.textContent = st.over
      ? number.format(-st.left) + ' over the limit of ' + number.format(st.limit)
      : number.format(st.left) + ' of ' + number.format(st.limit) + ' left';
  }

  function drawTop() {
    const top = S.topWords(last.wordList, { limit: 10, ignoreStopWords: stopToggle.checked });
    topList.replaceChildren();
    const max = top.length ? top[0].count : 1;
    top.forEach(function (item) {
      const li = document.createElement('li');
      const word = document.createElement('span');
      word.className = 'top-word';
      word.textContent = item.word;
      const bar = document.createElement('span');
      bar.className = 'top-bar';
      bar.style.setProperty('--share', String(item.count / max));
      const count = document.createElement('span');
      count.className = 'top-count';
      count.textContent = number.format(item.count);
      li.append(word, bar, count);
      topList.appendChild(li);
    });
    topEmpty.hidden = top.length > 0;
    // "Only common words" only when the filter hid real words, not when the
    // text is all numbers (which never make the list).
    const anyWords = S.topWords(last.wordList, { limit: 1 }).length > 0;
    topEmpty.textContent = anyWords && stopToggle.checked ? 'Only common words so far.' : 'No words yet.';
  }

  let frame = 0;
  function schedule() {
    if (!frame) frame = requestAnimationFrame(recount);
  }

  let saveTimer = 0;
  let statusTimer = 0;
  let cleared = null;

  text.addEventListener('input', function () {
    schedule();
    if (cleared !== null) {
      cleared = null;
      clearBtn.textContent = 'Clear';
    }
    clearTimeout(saveTimer);
    saveTimer = setTimeout(function () { save(KEY.text, text.value); }, 300);
    clearTimeout(statusTimer);
    statusTimer = setTimeout(announce, 1200);
  });

  function announce() {
    if (!last) return;
    status.textContent = number.format(last.words) + (last.words === 1 ? ' word, ' : ' words, ') +
      number.format(last.characters) + (last.characters === 1 ? ' character.' : ' characters.');
  }

  function setLimit(n) {
    limit = n > 0 ? Math.min(1000000, Math.floor(n)) : 0;
    save(KEY.limit, String(limit));
    drawLimit();
  }

  limitChips.forEach(function (chip) {
    chip.addEventListener('click', function () {
      limitInput.value = '';
      setLimit(Number(chip.dataset.limit));
    });
  });
  limitInput.addEventListener('input', function () {
    setLimit(Number(limitInput.value));
  });
  if (limit && !limitChips.some(function (c) { return Number(c.dataset.limit) === limit; })) limitInput.value = String(limit);

  stopToggle.addEventListener('change', function () {
    save(KEY.stop, stopToggle.checked ? '1' : '0');
    drawTop();
  });

  // Clear keeps what it removed until the next edit, and the button offers
  // it back: setting .value wipes the textarea's own undo history.
  clearBtn.addEventListener('click', function () {
    if (cleared !== null) {
      text.value = cleared;
      cleared = null;
      clearBtn.textContent = 'Clear';
    } else {
      if (!text.value) return;
      cleared = text.value;
      text.value = '';
      clearBtn.textContent = 'Undo clear';
    }
    save(KEY.text, text.value);
    recount();
    announce();
    text.focus();
  });

  recount();
})();
