(function () {
    var root = document.documentElement;
    var reduce = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduce || !("IntersectionObserver" in window)) return;

    root.classList.add("afo-motion");

    var SELECTOR = [
        ".page-content > section",
        ".page-content > *:not(section)",
        ".container > *",
        ".page-header",
        "body > footer"
    ].join(",");

    function collect() {
        var seen = new Set();
        var list = [];
        document.querySelectorAll(SELECTOR).forEach(function (el) {
            if (seen.has(el)) return;
            if (el.closest(".hero-banner, .search-sticky, [data-no-reveal]")) return;
            if (el.tagName === "SCRIPT" || el.tagName === "STYLE") return;
            seen.add(el);
            list.push(el);
        });
        return list;
    }

    function startHero() {
        var hero = document.querySelector(".hero-banner");
        if (!hero) return;
        var img = hero.querySelector(".hero-media > img");
        if (!img) return;
        var ticking = false;
        function update() {
            ticking = false;
            var y = window.scrollY || 0;
            var h = hero.offsetHeight || 1;
            if (y > h) return;
            img.style.translate = "0 " + (y * 0.3).toFixed(1) + "px";
        }
        window.addEventListener(
            "scroll",
            function () {
                if (!ticking) {
                    ticking = true;
                    requestAnimationFrame(update);
                }
            },
            { passive: true }
        );
    }

    function startReveals() {
        var items = collect();
        if (!items.length) return;
        items.forEach(function (el) {
            el.classList.add("afo-reveal");
        });

        var queue = [];
        var flushing = false;
        function flush() {
            flushing = false;
            queue.sort(function (a, b) {
                return a.getBoundingClientRect().top - b.getBoundingClientRect().top;
            });
            queue.forEach(function (el, i) {
                el.style.transitionDelay = Math.min(i, 6) * 80 + "ms";
                el.classList.add("afo-in");
                el.addEventListener(
                    "transitionend",
                    function () {
                        el.style.transitionDelay = "";
                    },
                    { once: true }
                );
            });
            queue = [];
        }

        var io = new IntersectionObserver(
            function (entries) {
                entries.forEach(function (entry) {
                    if (!entry.isIntersecting) return;
                    io.unobserve(entry.target);
                    queue.push(entry.target);
                });
                if (queue.length && !flushing) {
                    flushing = true;
                    requestAnimationFrame(flush);
                }
            },
            { rootMargin: "0px 0px -8% 0px", threshold: 0.01 }
        );

        items.forEach(function (el) {
            io.observe(el);
        });
    }

    function init() {
        startHero();
        startReveals();
    }

    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", init, { once: true });
    } else {
        init();
    }
})();
