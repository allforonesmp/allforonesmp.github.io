(function () {
    if (window.top === window) return;
    document.addEventListener("click", function (e) {
        if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
        var a = e.target.closest && e.target.closest('a[target="_top"]');
        if (!a) return;
        var url = new URL(a.href, location.href);
        if (url.origin !== location.origin || url.hash || url.search) return;
        var path = url.pathname.replace(/\/+$/, "") || "/";
        try {
            if (typeof window.top.navigate !== "function") return;
            if (!window.top.document.querySelector('[data-path="' + path + '"]')) return;
            e.preventDefault();
            window.top.navigate(path, null);
        } catch (_) {}
    });
})();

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
            img.style.translate = "0 " + (y * 0.2).toFixed(1) + "px";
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
                el.style.transitionDelay = Math.min(i, 6) * 120 + "ms";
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

    var scrollAnim = null;

    function cancelScroll() {
        if (scrollAnim) {
            cancelAnimationFrame(scrollAnim);
            scrollAnim = null;
        }
    }

    function slowScrollTo(targetY) {
        cancelScroll();
        var startY = window.scrollY || 0;
        var maxY = document.documentElement.scrollHeight - window.innerHeight;
        targetY = Math.max(0, Math.min(targetY, maxY));
        var dist = targetY - startY;
        if (Math.abs(dist) < 2) return;
        var duration = Math.min(1800, 900 + Math.abs(dist) * 0.35);
        var start = null;
        function step(t) {
            if (start === null) start = t;
            var p = Math.min(1, (t - start) / duration);
            var e = p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2;
            window.scrollTo(0, startY + dist * e);
            scrollAnim = p < 1 ? requestAnimationFrame(step) : null;
        }
        scrollAnim = requestAnimationFrame(step);
    }

    ["wheel", "touchstart", "keydown"].forEach(function (type) {
        window.addEventListener(type, cancelScroll, { passive: true });
    });

    var nativeIntoView = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = function (opts) {
        if (!opts || typeof opts !== "object" || opts.behavior !== "smooth") {
            return nativeIntoView.apply(this, arguments);
        }
        var rect = this.getBoundingClientRect();
        var y = (window.scrollY || 0) + rect.top;
        if (opts.block === "center") y -= (window.innerHeight - rect.height) / 2;
        else if (opts.block === "end") y -= window.innerHeight - rect.height;
        slowScrollTo(y);
    };

    document.addEventListener("click", function (e) {
        var a = e.target.closest && e.target.closest('a[href^="#"]');
        if (!a) return;
        var id = a.getAttribute("href").slice(1);
        var target = id && document.getElementById(id);
        if (!target) return;
        e.preventDefault();
        slowScrollTo((window.scrollY || 0) + target.getBoundingClientRect().top - 16);
    });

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
