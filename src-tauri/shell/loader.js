"use strict";
// The desktop app's start page: opens the hosted Verba web app as soon as it answers, and says so when it doesn't
// (retrying on its own after 2, 5, 10, then every 30 seconds, and at once when the connection comes back).
(function () {
  var FRONTEND = window.VERBA_FRONTEND_URL;
  var PROBE_TIMEOUT_MS = 6000;
  var RETRY_SECONDS = [2, 5, 10, 30];

  var opening = document.getElementById("opening");
  var problem = document.getElementById("problem");
  var problemText = document.getElementById("problem-text");
  var retryStatus = document.getElementById("retry-status");
  var retry = document.getElementById("retry");
  var attempt = 0;
  var timer = null;
  var probing = false;

  function show(text, status) {
    opening.hidden = true;
    problem.hidden = false;
    problemText.textContent = text;
    retryStatus.textContent = status;
  }

  // CORS request to the edge's health check: ok only when the web app's server really answers (not a tunnel error).
  function reachable() {
    var controller = new AbortController();
    var timeout = setTimeout(function () {
      controller.abort();
    }, PROBE_TIMEOUT_MS);
    return fetch(FRONTEND + "/healthz", { cache: "no-store", credentials: "omit", signal: controller.signal })
      .then(
        function (response) {
          return response.ok;
        },
        function () {
          return false;
        },
      )
      .finally(function () {
        clearTimeout(timeout);
      });
  }

  function connect() {
    if (probing) return;
    probing = true;
    clearTimeout(timer);
    retry.setAttribute("aria-disabled", "true");
    if (!problem.hidden) retryStatus.textContent = "Trying again…";
    reachable().then(function (ok) {
      probing = false;
      retry.removeAttribute("aria-disabled");
      if (ok) {
        location.replace(FRONTEND + "/");
        return;
      }
      var wait = RETRY_SECONDS[Math.min(attempt, RETRY_SECONDS.length - 1)];
      attempt += 1;
      timer = setTimeout(connect, wait * 1000);
      var waitText = "Trying again in " + wait + " seconds.";
      if (navigator.onLine === false) show("You're offline. Verba opens as soon as you're back online.", waitText);
      else show("Verba's service isn't answering right now. Check your connection; Verba keeps trying.", waitText);
    });
  }

  if (typeof FRONTEND !== "string" || !/^https?:\/\/[^/]+$/.test(FRONTEND)) {
    retry.hidden = true;
    show("This copy of Verba is missing the address of its service. Install Verba again.", "");
    return;
  }
  retry.addEventListener("click", function () {
    if (probing) return;
    attempt = 0;
    connect();
  });
  window.addEventListener("online", function () {
    attempt = 0;
    connect();
  });
  connect();
})();
