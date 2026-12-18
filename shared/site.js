// Site-wide settings for every app in this repo: the one place that names the
// site the apps belong to. Reusing the apps elsewhere means changing these
// values, nothing else. Each app links this file (a symlink to shared/site.js)
// at the end of <body>, before its own scripts.
(function () {
  const SITE = {
    // Where "← All apps" goes: the page that lists every app.
    homeUrl: 'https://jefamirault.com/#static-apps',
    homeLabel: 'All apps'
  };

  document.querySelectorAll('a[data-home]').forEach(function (a) {
    a.setAttribute('href', SITE.homeUrl);
    a.textContent = '\u2190 ' + SITE.homeLabel;
  });
})();
