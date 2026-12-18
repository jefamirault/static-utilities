// Random Picker page. The draws, shuffles and team splits live in pick.js
// (see its header); this file wires them to the page.
//
// - "Pick one" decides the winner first, then plays a short decelerating
//   "spin" through random names before landing on it, so the animation can't
//   change the result. With prefers-reduced-motion the winner shows at once.
//   Screen readers hear only the winner: the spinning text is aria-hidden.
// - "Remove picked items" rewrites the list without the picked lines (by
//   position, so only one of two identical lines goes).
// - The list and the options are kept in localStorage (picker:list,
//   picker:options).
(function () {
  const P = window.Picker;
  const $ = function (id) { return document.getElementById(id); };
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

  const el = {
    list: $('list'),
    count: $('list-count'),
    remove: $('remove'),
    pickOne: $('pick-one'),
    pickN: $('pick-n'),
    n: $('n'),
    shuffle: $('shuffle'),
    byTeams: $('by-teams'),
    bySize: $('by-size'),
    k: $('k'),
    kLabel: $('k-label'),
    makeTeams: $('make-teams'),
    out: $('out')
  };
  let splitBy = 'teams';
  let spin = 0;

  // ── Saved state ───────────────────────────────────────────────────────────
  try {
    const list = localStorage.getItem('picker:list');
    if (list !== null) el.list.value = list;
    const o = JSON.parse(localStorage.getItem('picker:options')) || {};
    el.remove.checked = !!o.remove;
    if (o.n > 0) el.n.value = o.n;
    if (o.k > 0) el.k.value = o.k;
    if (o.splitBy === 'size') splitBy = 'size';
  } catch (e) {}

  function save() {
    try {
      localStorage.setItem('picker:list', el.list.value);
      localStorage.setItem('picker:options', JSON.stringify({
        remove: el.remove.checked,
        n: Number(el.n.value) || 1,
        k: Number(el.k.value) || 1,
        splitBy: splitBy
      }));
    } catch (e) {}
  }

  function items() {
    return P.parseList(el.list.value);
  }

  function showCount() {
    const n = items().length;
    el.count.textContent = n + (n === 1 ? ' item' : ' items');
  }

  function setSplit(by) {
    splitBy = by;
    el.byTeams.setAttribute('aria-pressed', String(by === 'teams'));
    el.bySize.setAttribute('aria-pressed', String(by === 'size'));
    el.kLabel.textContent = by === 'teams' ? 'Number of teams' : 'People per team';
  }

  // ── Output helpers ────────────────────────────────────────────────────────
  function clearOut() {
    clearTimeout(spin);
    el.out.replaceChildren();
  }

  function message(text) {
    clearOut();
    const p = document.createElement('p');
    p.className = 'muted hint';
    p.textContent = text;
    el.out.appendChild(p);
  }

  function heading(text) {
    const h = document.createElement('h2');
    h.textContent = text;
    return h;
  }

  function orderedList(values, className) {
    const ol = document.createElement('ol');
    ol.className = className;
    values.forEach(function (v) {
      const li = document.createElement('li');
      li.textContent = v;
      ol.appendChild(li);
    });
    return ol;
  }

  // Too few to act on: say why, and return true.
  function needs(list, min) {
    if (list.length >= min) return false;
    message(list.length === 0 ? 'Add some names to the list first, one per line.' : 'Add at least ' + min + ' items for that.');
    return true;
  }

  function removePicked(list, indices) {
    if (!el.remove.checked) return;
    el.list.value = P.without(list, indices).join('\n');
    showCount();
  }

  // ── Actions ───────────────────────────────────────────────────────────────
  function pickOne() {
    const list = items();
    if (needs(list, 1)) return;
    const index = P.pickIndices(list.length, 1)[0];
    const winner = list[index];
    clearOut();
    const big = document.createElement('p');
    big.className = 'winner';
    const reel = document.createElement('span');
    reel.className = 'reel';
    reel.setAttribute('aria-hidden', 'true');
    const said = document.createElement('span');
    said.className = 'visually-hidden';
    big.append(reel, said);
    el.out.append(heading('Picked'), big);

    const land = function () {
      reel.textContent = winner;
      big.classList.add('is-landed');
      said.textContent = winner;
    };
    removePicked(list, [index]);
    save();
    if (reduceMotion.matches || list.length < 2) {
      land();
      return;
    }
    // About a second: steps slow from 40ms to ~200ms apart, each showing a
    // different name from the last so the reel visibly moves.
    let step = 0;
    let last = -1;
    const steps = 14;
    const tick = function () {
      if (step >= steps) return land();
      let i;
      do { i = P.pickIndices(list.length, 1)[0]; } while (i === last);
      last = i;
      reel.textContent = list[i];
      step++;
      spin = setTimeout(tick, 40 + step * step);
    };
    tick();
  }

  function pickN() {
    const list = items();
    if (needs(list, 1)) return;
    const n = Math.min(list.length, Math.max(1, Math.floor(Number(el.n.value)) || 1));
    el.n.value = n;
    const indices = P.pickIndices(list.length, n);
    clearOut();
    el.out.append(heading('Picked ' + n + ' of ' + list.length), orderedList(indices.map(function (i) { return list[i]; }), 'picked'));
    removePicked(list, indices);
    save();
  }

  function shuffle() {
    const list = items();
    if (needs(list, 2)) return;
    clearOut();
    el.out.append(heading('Shuffled'), orderedList(P.shuffle(list), 'shuffled'));
  }

  function makeTeams() {
    const list = items();
    if (needs(list, 2)) return;
    const value = Math.max(1, Math.floor(Number(el.k.value)) || 1);
    const how = splitBy === 'teams' ? { teams: value } : { size: value };
    const teams = P.teams(list, how);
    clearOut();
    el.out.appendChild(heading(teams.length + (teams.length === 1 ? ' team' : ' teams') + ' from ' + list.length));
    const grid = document.createElement('div');
    grid.className = 'teams';
    teams.forEach(function (members, i) {
      const card = document.createElement('section');
      card.className = 'team';
      const h = document.createElement('h3');
      h.textContent = 'Team ' + (i + 1);
      const count = document.createElement('span');
      count.className = 'muted';
      count.textContent = ' · ' + members.length;
      h.appendChild(count);
      const ul = document.createElement('ul');
      members.forEach(function (m) {
        const li = document.createElement('li');
        li.textContent = m;
        ul.appendChild(li);
      });
      card.append(h, ul);
      grid.appendChild(card);
    });
    el.out.appendChild(grid);
    save();
  }

  // ── Wiring ────────────────────────────────────────────────────────────────
  el.pickOne.addEventListener('click', pickOne);
  el.pickN.addEventListener('click', pickN);
  el.shuffle.addEventListener('click', shuffle);
  el.makeTeams.addEventListener('click', makeTeams);
  el.byTeams.addEventListener('click', function () { setSplit('teams'); save(); });
  el.bySize.addEventListener('click', function () { setSplit('size'); save(); });
  el.list.addEventListener('input', function () { showCount(); save(); });
  [el.remove, el.n, el.k].forEach(function (input) { input.addEventListener('change', save); });
  // Enter in a number box does that box's action.
  el.n.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); pickN(); } });
  el.k.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); makeTeams(); } });

  document.addEventListener('keydown', function (e) {
    if (e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
    if (e.target.closest('input, select, textarea')) return;
    const key = e.key.toLowerCase();
    if (key === 'p') pickOne();
    else if (key === 's') shuffle();
    else if (key === 't') makeTeams();
  });

  setSplit(splitBy);
  showCount();
})();
