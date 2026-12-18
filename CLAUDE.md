# CLAUDE.md

Small single-page web apps, one folder each, each served at its own subdomain
(`https://<folder>.<APPS_DOMAIN>/`). Plain HTML, CSS and JavaScript: no build step,
no framework, no dependencies, no package manifest. A sibling repo of the same
shape holds the games (`static-games` ↔ `static-utilities`); keep the two in step
when changing the shared parts below.

## Commands

- **Unit tests:** `node --test test/*.test.js`
- **Browser tests:** `CHROME_BIN=<chrome or chrome-headless-shell> node dev/browser-test.mjs [app…]`
  — serves the repo with `python3 -m http.server` and runs `test/browser/<app>.mjs` in
  headless Chrome. Give parallel runs their own `PORT` (default 8180) and `CDP_PORT`
  (default 9333); a taken port fails loudly.
- **Card images:** `CHROME_BIN=… node dev/card-images.mjs <app>` → `<app>/card/logo.png`
  (400×400, transparent, from `<app>/logo.svg`) and `<app>/card/screenshot.png`
  (1920×1290). `test/browser/<app>.card.mjs`, if present, sets the app up first.
- **Local preview:** `python3 -m http.server 8000`, then `http://localhost:8000/<app>/`.
  Pages use relative paths only, so a folder works the same there and at its subdomain root.
- **Deploy:** `./deploy.sh --dry-run [app…]`, then `./deploy.sh [app…]`. Jef deploys.
  See README.md § Hosting for the server side.

## Layout

```
shared/base.css   shared look: page, .panel, .btn, .segmented, .chip, form controls,
                  .row/.stack, .output, .status, .grid-board, kbd hints
shared/site.js    the ONE place naming the site ("← All apps" link target)
<app>/index.html, <app>.css, <app>.js       the page
<app>/<logic>.js  DOM-free rules: browser global AND CommonJS module (tests require it)
<app>/base.css, <app>/site.js               symlinks to ../shared/ (deploy copies the file)
<app>/card.json, logo.svg                   the app's portfolio card (not deployed)
<app>/card/logo.png, card/screenshot.png    card images: deployed, the portfolio tile loads them
test/<app>.test.js, test/browser/<app>.mjs, test/browser/<app>.card.mjs
dev/              test and image tooling (not deployed)
```

## Adding an app (the checklist)

1. **Folder name = subdomain**: lowercase letters, digits and hyphens. Original names only:
   never a trademarked game or product name.
2. **Page**: copy the structure of an existing app's `index.html`: `<div class="tool-page">`,
   `<nav class="tool-nav"><a href="/" data-home>&larr; All apps</a></nav>`, `h1.tool-title`,
   `p.tool-lede`, the app in a `.panel`, optional `p.keys` keyboard hints. Link `base.css`,
   then the app's CSS. At the end of `<body>`: `site.js`, then the logic file, then the page
   script. Create the symlinks: `ln -s ../shared/base.css base.css` and the same for
   `site.js` (and `time.js` if you use `shared/time.js`).
3. **Logic apart from the DOM**: rules, generators, parsers, AI and formatting go in a file
   with no DOM access, wrapped as
   `(function (root) { …; if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Name = api; })(this);`
   The page script wires it to the DOM.
4. **Safety**: insert user or generated text with `textContent` / `createTextNode` /
   `setAttribute`, never `innerHTML`. No `eval`, no `new Function`. Links built from input
   must be `http(s)` only.
5. **No network**: no CDNs, no external requests, no analytics. Everything the app needs
   is in its folder or `shared/`. (`base.css` imports the two web fonts; nothing else may
   reach out.) Word lists or data files that come from elsewhere: check their license
   allows redistribution, commit them in the folder, and credit them on the page.
6. **Behaviour**: works with mouse, touch and keyboard (shortcuts off while typing in a
   field; Space/Enter left to focused buttons), visible focus, labelled controls,
   `aria-live` status for results. Respect `prefers-reduced-motion`. Fits a 320px-wide
   screen with no horizontal scroll. Settings and scores worth keeping go in
   `localStorage` under `<app>:…` keys, always inside `try`. Audio (Web Audio) starts only
   from a click or key press, and the app still works if audio is refused.
7. **Tests**: `test/<app>.test.js` for the logic (edge cases, invariants, and for games: the
   rules and that the AI/generator only makes legal/solvable states).
   `test/browser/<app>.mjs` for the page (main flows by click and by keyboard, persistence
   across a reload, the home link, fits 320 and 390px). Both must pass, with no JS errors.
8. **Card**: `card.json` (`title`, `description` (one or two short paragraphs, plain
   text), `screenshotAlt`, `accent` (= the folder name), `category`: `"utility"` or
   `"game"`), a square `logo.svg` (`viewBox="0 0 32 32"`, `stroke="#a8d98a"`, no fill, line
   icon like the existing ones), and the images from `dev/card-images.mjs`. Look at the
   screenshot before committing.
9. **A header comment** at the top of the page script explains anything non-obvious (timing,
   algorithms, why a choice was made). Per-app notes live there, not in this file.

**Don't change shared files in an app's PR**: `shared/`, `dev/`, `deploy.sh`, `server/`,
`CLAUDE.md`, README.md, or another app's folder. If an app needs something shared, put it in
the app's own CSS/JS and say so in the PR.

## The portfolio cards

Each app's `card.json` becomes a tile on the portfolio site (the `jefamirault` repo,
`dev/apps-content.py`), in the Utilities or Games grid by `category`. The tile links to
`https://<folder>.<APPS_DOMAIN>/` and loads its images from that app's deployed `card/`, so
deploy the app before its tile goes live, and redeploy it to update a screenshot.
The tile's color is the `.accent--<folder>` rule in the portfolio's `style.css`.
