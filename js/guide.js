(function () {
    var q = document.getElementById("q");
    var picks = Array.from(document.querySelectorAll(".pick"));
    var links = Array.from(document.querySelectorAll(".toc a"));
    var topics = Array.from(document.querySelectorAll(".topic"));
    var top = document.querySelector(".to-top");
    var none = document.getElementById("none");

    function has(el, words) {
        var t = el.textContent.toLowerCase();
        return words.every(function (w) {
            return t.includes(w);
        });
    }

    q.addEventListener("input", function () {
        var words = q.value.toLowerCase().split(/\s+/).filter(Boolean);
        var any = false;
        topics.forEach(function (t, i) {
            var parts = Array.from(t.querySelectorAll(".part"));
            var rows = Array.from(t.querySelectorAll(".cmds tr"));
            var title = has(t.querySelector(".section-title"), words) || has(t.querySelector(".topic-desc"), words);
            var hit = false;
            parts.forEach(function (p) {
                var ok = title || has(p, words);
                p.hidden = !ok;
                hit = hit || ok;
            });
            if (rows.length && !title) {
                var found = rows.filter(function (r) {
                    return has(r, words);
                });
                rows.forEach(function (r) {
                    r.hidden = !found.includes(r);
                });
                hit = found.length > 0;
            } else {
                rows.forEach(function (r) {
                    r.hidden = false;
                });
            }
            t.hidden = !hit;
            picks[i].hidden = !hit;
            links[i].hidden = !hit;
            any = any || hit;
        });
        none.hidden = any;
    });

    function jump(id) {
        var el = id && document.getElementById(id);
        if (el) el.scrollIntoView();
    }
    window.addEventListener("load", function () {
        try {
            if (window.parent !== window) jump(window.parent.location.hash.slice(1));
        } catch (_) {}
    });

    if ("IntersectionObserver" in window) {
        var seen = new IntersectionObserver(
            function (entries) {
                entries.forEach(function (e) {
                    if (!e.isIntersecting) return;
                    links.forEach(function (a) {
                        a.classList.toggle("on", a.hash === "#" + e.target.id);
                    });
                });
            },
            { rootMargin: "-20% 0px -75% 0px" }
        );
        topics.forEach(function (t) {
            seen.observe(t);
        });
        new IntersectionObserver(function (e) {
            top.hidden = e[e.length - 1].isIntersecting;
        }).observe(document.getElementById("picks"));
    }

    var zoom = document.getElementById("zoom");
    var body = document.getElementById("zoomBody");
    document.addEventListener("click", function (e) {
        var a = e.target.closest("[data-zoom]");
        if (a && zoom.showModal && !e.ctrlKey && !e.metaKey) {
            e.preventDefault();
            body.innerHTML = a.innerHTML;
            zoom.showModal();
        } else if (e.target === zoom || e.target.closest(".zoom button")) {
            zoom.close();
        }
    });
})();
