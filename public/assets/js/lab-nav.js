// The Backtest Lab menu, drawn into #lab-bar on every Lab page. Pages that show
// one profile at a time ask for the switcher with data-profiles; trading-lab.js
// fills it once the profiles have loaded.
(function () {
  "use strict";
  var pages = [
    { href: "/trading-lab.html", label: "Accounts" },
    { href: "/trading-lab-backtest.html", label: "Backtest" },
    { href: "/trading-lab-trades.html", label: "Trades" },
    { href: "/trading-lab-market.html", label: "Market" },
    { href: "/signal-diagnostics.html", label: "Diagnostics" },
  ];
  var bar = document.getElementById("lab-bar");
  if (!bar) return;
  bar.innerHTML =
    '<nav class="lab-nav" aria-label="Backtest Lab">' +
    pages.map(function (page) {
      var here = window.location.pathname === page.href;
      return '<a href="' + page.href + '"' + (here ? ' aria-current="page"' : "") + ">" + page.label + "</a>";
    }).join("") +
    "</nav>" +
    (bar.hasAttribute("data-profiles")
      ? '<div class="tl-profile-tabs" id="tl-profile-tabs" role="group" aria-label="Choose a test profile"></div>'
      : "");
  // On a narrow phone the row scrolls; keep the current page in view.
  var nav = bar.firstChild;
  var current = nav.querySelector("[aria-current]");
  if (current) nav.scrollLeft = current.offsetLeft - (nav.clientWidth - current.offsetWidth) / 2;
})();
