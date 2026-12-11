// CarTrace: reveals on scroll, the odometer counting up, the road filling as you scroll.
// No data leaves the page: no requests, no storage, no cookies.
(function () {
  "use strict";
  var root = document.documentElement;
  var reduce = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (!("IntersectionObserver" in window) || reduce) return;
  root.classList.add("js");

  var io = new IntersectionObserver(function (entries) {
    entries.forEach(function (e) {
      if (e.isIntersecting) {
        e.target.classList.add("in");
        io.unobserve(e.target);
      }
    });
  }, { rootMargin: "0px 0px -8% 0px", threshold: 0.12 });
  document.querySelectorAll(".reveal").forEach(function (el) { io.observe(el); });

  // Odometer: from 0 to its value, once.
  var odo = document.querySelector(".odo-num");
  if (odo) {
    var target = Number(odo.getAttribute("data-count")) || 0;
    var sep = root.lang === "en" ? "," : ".";
    var fmt = function (n) { return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, sep); };
    var start = null, dur = 1800, delay = 700;
    odo.textContent = fmt(0);
    var tick = function (t) {
      if (start === null) start = t + delay;
      var p = Math.min(1, Math.max(0, (t - start) / dur));
      var eased = 1 - Math.pow(1 - p, 3);
      odo.textContent = fmt(Math.round(target * eased));
      if (p < 1) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }

  // The road of "how it works" fills with the scroll.
  var road = document.querySelector(".road");
  var line = document.querySelector(".road-progress");
  if (road && line) {
    var ticking = false;
    var update = function () {
      ticking = false;
      var r = road.getBoundingClientRect();
      var vh = window.innerHeight;
      var p = (vh * 0.7 - r.top) / r.height;
      p = Math.min(1, Math.max(0, p));
      line.style.strokeDashoffset = String(1000 - 1000 * p);
    };
    window.addEventListener("scroll", function () {
      if (!ticking) { ticking = true; requestAnimationFrame(update); }
    }, { passive: true });
    update();
  }
})();
