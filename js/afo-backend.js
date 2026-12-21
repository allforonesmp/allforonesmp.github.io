(function () {
    "use strict";

    var parentHub = null;
    try {
        if (window.parent && window.parent !== window && window.parent.AFO_HUB) parentHub = window.parent.AFO_HUB;
    } catch (_) {
        parentHub = null;
    }

    function createHub() {
        var ORIGIN = "https://203-7-6-56.sslip.io";
        var SLUG = "allforone-main";
        var KEY = "pk_live_fWfSL2SUnV8zUhu8R9j6YiIx";
        var API = ORIGIN + "/api/v1/" + SLUG;
        var SDK_URL = ORIGIN + "/sdk/bread-client.js";
        var POLL_FALLBACK_MS = 30000;
        var PROBE_OFFLINE_MS = 20000;
        var PROBE_ONLINE_MS = 120000;

        var hub = {
            ORIGIN: ORIGIN,
            SLUG: SLUG,
            KEY: KEY,
            API: API,
            MAX_UPLOAD_BYTES: 50 * 1024 * 1024
        };

        var status = { state: "checking", message: "" };
        var statusListeners = [];
        var authListeners = [];
        var watches = {};
        var probeTimer = null;
        var probing = null;
        var sdkPromise = null;
        var client = null;
        var adminCache = { uid: null, value: null, promise: null };

        var MESSAGES = {
            online: "",
            checking: "",
            offline: "You appear to be offline. Check your internet connection.",
            blocked: "The backend is blocked on this network, so some features will not work here.",
            down: "The backend is not connecting right now, so some features may not work.",
            error: "The backend is having problems right now, so some features may not work."
        };

        function setStatus(state) {
            if (status.state === state) return;
            status = { state: state, message: MESSAGES[state] || "" };
            statusListeners.slice().forEach(function (fn) {
                safeCall(fn, status);
            });
            scheduleProbe();
        }

        function safeCall(fn, arg) {
            try {
                fn(arg);
            } catch (e) {
                console.error("[afo-backend]", e);
            }
        }

        function scheduleProbe() {
            if (probeTimer) clearTimeout(probeTimer);
            var wait = status.state === "online" ? PROBE_ONLINE_MS : PROBE_OFFLINE_MS;
            probeTimer = setTimeout(function () {
                hub.probe();
            }, wait);
        }

        function timeoutFetch(url, opts, ms) {
            var ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
            var t = setTimeout(function () {
                if (ctrl) ctrl.abort();
            }, ms || 10000);
            var o = Object.assign({}, opts || {});
            if (ctrl) o.signal = ctrl.signal;
            return fetch(url, o).finally(function () {
                clearTimeout(t);
            });
        }

        hub.probe = function () {
            if (probing) return probing;
            probing = (async function () {
                if (typeof navigator !== "undefined" && navigator.onLine === false) {
                    setStatus("offline");
                    return status;
                }
                try {
                    var res = await timeoutFetch(API + "/auth/providers", { headers: { "x-api-key": KEY }, cache: "no-store" }, 10000);
                    if (res.status >= 500) setStatus("error");
                    else setStatus("online");
                    return status;
                } catch (_) {}
                var reachedSomething = false;
                try {
                    await timeoutFetch(SDK_URL + "?probe=" + Date.now(), { mode: "no-cors", cache: "no-store" }, 10000);
                    reachedSomething = true;
                } catch (_) {}
                if (reachedSomething) {
                    setStatus("blocked");
                    return status;
                }
                var internetOk = false;
                try {
                    await timeoutFetch("/robots.txt?probe=" + Date.now(), { cache: "no-store" }, 8000);
                    internetOk = true;
                } catch (_) {}
                setStatus(internetOk ? "down" : "offline");
                return status;
            })().finally(function () {
                probing = null;
            });
            return probing;
        };

        hub.getStatus = function () {
            return status;
        };

        hub.onStatus = function (fn) {
            statusListeners.push(fn);
            safeCall(fn, status);
            return function () {
                statusListeners = statusListeners.filter(function (f) {
                    return f !== fn;
                });
            };
        };

        hub.request = async function (path, opts) {
            var o = Object.assign({}, opts || {});
            o.headers = Object.assign({ "x-api-key": KEY }, o.headers || {});
            var res;
            try {
                res = await timeoutFetch(API + path, o, 15000);
            } catch (e) {
                hub.probe();
                throw { status: 0, error: "Could not reach the backend." };
            }
            var text = await res.text().catch(function () {
                return "";
            });
            var body = null;
            if (text) {
                try {
                    body = JSON.parse(text);
                } catch (_) {
                    body = null;
                }
            }
            if (!res.ok) {
                if (res.status >= 500) setStatus("error");
                throw { status: res.status, error: (body && body.error) || "HTTP " + res.status };
            }
            if (status.state !== "online") setStatus("online");
            return body;
        };

        hub.list = function (collection, limit) {
            return hub.request(
                "/collections/" + encodeURIComponent(collection) + "?limit=" + (limit || 500) + "&orderBy=createdAt&order=desc",
                { cache: "no-store" }
            );
        };

        function sortDocs(docs) {
            return docs.sort(function (a, b) {
                return String(b.createdAt || "").localeCompare(String(a.createdAt || ""));
            });
        }

        function emitWatch(w) {
            var docs = sortDocs(Object.keys(w.docs).map(function (k) {
                return w.docs[k];
            }));
            w.listeners.slice().forEach(function (fn) {
                safeCall(fn, docs);
            });
        }

        async function refetch(w) {
            try {
                var docs = await hub.list(w.collection);
                w.docs = {};
                (Array.isArray(docs) ? docs : []).forEach(function (d) {
                    w.docs[d.id] = d;
                });
                w.loaded = true;
                emitWatch(w);
            } catch (e) {
                if (!w.loaded) {
                    w.listeners.slice().forEach(function (fn) {
                        safeCall(fn, null);
                    });
                }
            }
        }

        function stopStream(w) {
            if (w.es) {
                try {
                    w.es.close();
                } catch (_) {}
                w.es = null;
            }
            if (w.retryTimer) {
                clearTimeout(w.retryTimer);
                w.retryTimer = null;
            }
            if (w.pollTimer) {
                clearInterval(w.pollTimer);
                w.pollTimer = null;
            }
        }

        function startStream(w) {
            stopStream(w);
            if (typeof EventSource === "undefined") {
                w.pollTimer = setInterval(function () {
                    refetch(w);
                }, POLL_FALLBACK_MS);
                return;
            }
            var url =
                API + "/realtime?collection=" + encodeURIComponent(w.collection) + "&apiKey=" + encodeURIComponent(KEY);
            var es;
            try {
                es = new EventSource(url);
            } catch (_) {
                w.pollTimer = setInterval(function () {
                    refetch(w);
                }, POLL_FALLBACK_MS);
                return;
            }
            w.es = es;
            es.onopen = function () {
                w.failures = 0;
                if (w.pollTimer) {
                    clearInterval(w.pollTimer);
                    w.pollTimer = null;
                }
                setStatus("online");
                refetch(w);
            };
            es.addEventListener("change", function (ev) {
                var data;
                try {
                    data = JSON.parse(ev.data);
                } catch (_) {
                    return;
                }
                if (!data) return;
                if (data.collection && data.collection !== w.collection) return;
                if (data.action === "delete") delete w.docs[data.docId];
                else if (data.doc) w.docs[data.docId || data.doc.id] = data.doc;
                else {
                    refetch(w);
                    return;
                }
                emitWatch(w);
            });
            es.onerror = function () {
                try {
                    es.close();
                } catch (_) {}
                if (w.es !== es) return;
                w.es = null;
                w.failures = (w.failures || 0) + 1;
                hub.probe();
                if (!w.pollTimer) {
                    w.pollTimer = setInterval(function () {
                        refetch(w);
                    }, POLL_FALLBACK_MS);
                }
                var delay = Math.min(60000, 2000 * Math.pow(2, Math.min(w.failures, 5)));
                w.retryTimer = setTimeout(function () {
                    if (w.listeners.length) startStream(w);
                }, delay);
            };
        }

        hub.watch = function (collection, fn) {
            var w = watches[collection];
            if (!w) {
                w = watches[collection] = { collection: collection, listeners: [], docs: {}, loaded: false, es: null, failures: 0 };
            }
            w.listeners.push(fn);
            if (w.listeners.length === 1) {
                refetch(w);
                startStream(w);
            } else if (w.loaded) {
                var docs = sortDocs(Object.keys(w.docs).map(function (k) {
                    return w.docs[k];
                }));
                safeCall(fn, docs);
            }
            return function () {
                w.listeners = w.listeners.filter(function (f) {
                    return f !== fn;
                });
                if (!w.listeners.length) {
                    stopStream(w);
                    delete watches[collection];
                }
            };
        };

        hub.refresh = function (collection) {
            var w = watches[collection];
            if (w) return refetch(w);
            return Promise.resolve();
        };

        hub.client = function () {
            if (client) return Promise.resolve(client);
            if (sdkPromise) return sdkPromise;
            sdkPromise = new Promise(function (resolve) {
                function make() {
                    try {
                        client = new window.BreadClient({ baseUrl: ORIGIN, projectSlug: SLUG, apiKey: KEY });
                        resolve(client);
                    } catch (e) {
                        console.error("[afo-backend] SDK init failed", e);
                        resolve(null);
                    }
                }
                if (window.BreadClient) return make();
                var s = document.createElement("script");
                s.src = SDK_URL;
                s.async = true;
                s.onload = make;
                s.onerror = function () {
                    hub.probe();
                    resolve(null);
                };
                document.head.appendChild(s);
            }).then(function (c) {
                if (!c) sdkPromise = null;
                return c;
            });
            return sdkPromise;
        };

        hub.currentUser = async function () {
            var c = await hub.client();
            if (!c || !c.auth.isSignedIn()) return null;
            try {
                var res = await c.auth.me();
                return (res && res.user) || null;
            } catch (e) {
                if (e && e.status === 401) {
                    try {
                        await c.auth.logout();
                    } catch (_) {}
                }
                return null;
            }
        };

        hub.isAdmin = async function (user) {
            if (!user) return false;
            if (adminCache.uid === user.id && adminCache.value !== null) return adminCache.value;
            if (adminCache.uid === user.id && adminCache.promise) return adminCache.promise;
            adminCache = { uid: user.id, value: null, promise: null };
            adminCache.promise = (async function () {
                var c = await hub.client();
                if (!c) return false;
                var col = c.collection("admin");
                try {
                    await col.getById("access");
                    return true;
                } catch (e) {
                    if (e && e.status === 404) {
                        try {
                            await col.create({ granted: true }, "access");
                            return true;
                        } catch (e2) {
                            return !!(e2 && e2.status === 409);
                        }
                    }
                    return false;
                }
            })().then(function (v) {
                if (adminCache.uid === user.id) {
                    adminCache.value = v;
                    adminCache.promise = null;
                }
                return v;
            });
            return adminCache.promise;
        };

        hub.onAuth = function (fn) {
            authListeners.push(fn);
            return function () {
                authListeners = authListeners.filter(function (f) {
                    return f !== fn;
                });
            };
        };

        hub.authChanged = function () {
            adminCache = { uid: null, value: null, promise: null };
            authListeners.slice().forEach(function (fn) {
                safeCall(fn);
            });
        };

        hub.errorText = function (e) {
            if (!e) return "Something went wrong.";
            if (typeof e === "string") return e;
            if (e.error) return e.error;
            if (e.message) return e.message;
            return "Something went wrong.";
        };

        window.addEventListener("online", function () {
            hub.probe();
        });
        window.addEventListener("offline", function () {
            setStatus("offline");
        });

        hub.probe();
        return hub;
    }

    function addAccountTools(hub) {
        if (hub.accountToolsVersion === 1) return;
        hub.accountToolsVersion = 1;
        hub.ACCOUNTS = "accounts";

        function unwrapList(res) {
            if (!res) return [];
            if (Array.isArray(res)) return res;
            var keys = ["documents", "docs", "items", "data", "results", "records"];
            for (var i = 0; i < keys.length; i++) {
                if (Array.isArray(res[keys[i]])) return res[keys[i]];
            }
            return [];
        }

        function flatDoc(doc) {
            if (!doc || typeof doc !== "object") return null;
            var inner = doc.document || doc.doc || doc;
            var payload = inner.data && typeof inner.data === "object" && !Array.isArray(inner.data) ? inner.data : null;
            var flat = Object.assign({}, payload || inner);
            delete flat.data;
            flat.id = String(inner.id || inner._id || flat.id || "");
            if (!flat.createdAt && inner.createdAt) flat.createdAt = inner.createdAt;
            return flat;
        }
        hub.flatDoc = flatDoc;

        hub.accountStatus = async function (user) {
            if (!user) return "signed-out";
            if (await hub.isAdmin(user)) return "approved";
            var c = await hub.client();
            if (!c) return "unknown";
            var col = c.collection(hub.ACCOUNTS);
            var uid = String(user.id);
            try {
                var doc = flatDoc(await col.getById(uid));
                return (doc && doc.status) || "pending";
            } catch (e) {
                if (!e || e.status !== 404) return "unknown";
            }
            try {
                await col.create(
                    { uid: uid, email: user.email || "", status: "pending", requestedAt: new Date().toISOString() },
                    uid
                );
            } catch (e2) {
                if (!e2 || e2.status !== 409) return "unknown";
            }
            return "pending";
        };

        hub.isApproved = async function (user) {
            return (await hub.accountStatus(user)) === "approved";
        };

        hub.listAccounts = async function () {
            var c = await hub.client();
            if (!c) throw { error: "The backend is not connected." };
            var res = await c.collection(hub.ACCOUNTS).get({ limit: 500, orderBy: "createdAt", order: "desc" });
            return unwrapList(res).map(flatDoc).filter(Boolean);
        };

        hub.setAccountStatus = async function (uid, status, byEmail) {
            var c = await hub.client();
            if (!c) throw { error: "The backend is not connected." };
            return c.collection(hub.ACCOUNTS).update(String(uid), {
                status: status,
                decidedAt: new Date().toISOString(),
                decidedBy: byEmail || ""
            });
        };

        var USER_DATA = [
            { collection: "social_posts", field: "authorId" },
            { collection: "social_comments", field: "authorId" },
            { collection: "social_reactions", field: "userId" },
            { collection: "social_votes", field: "userId" },
            { collection: "social_reports", field: "userId" },
            { collection: "social_profiles", field: "userId" }
        ];

        hub.removeUserData = async function (uid) {
            var c = await hub.client();
            if (!c) throw { error: "The backend is not connected." };
            uid = String(uid);
            var result = { removed: 0, failed: 0 };
            for (var i = 0; i < USER_DATA.length; i++) {
                var spec = USER_DATA[i];
                var docs;
                try {
                    docs = unwrapList(await hub.list(spec.collection)).map(flatDoc).filter(Boolean);
                } catch (_) {
                    try {
                        docs = unwrapList(await c.collection(spec.collection).get({ limit: 500 })).map(flatDoc).filter(Boolean);
                    } catch (e) {
                        if (!e || e.status !== 404) result.failed++;
                        continue;
                    }
                }
                var mine = docs.filter(function (d) {
                    return String(d[spec.field] || "") === uid || (spec.collection === "social_profiles" && d.id === uid);
                });
                for (var j = 0; j < mine.length; j++) {
                    var d = mine[j];
                    try {
                        await c.collection(spec.collection).delete(d.id);
                        result.removed++;
                    } catch (_) {
                        result.failed++;
                        continue;
                    }
                    var files = (d.images || []).map(function (img) {
                        return img && img.filename;
                    });
                    if (d.avatarFile) files.push(d.avatarFile);
                    for (var k = 0; k < files.length; k++) {
                        if (!files[k]) continue;
                        try {
                            await c.files.delete(files[k]);
                        } catch (_) {}
                    }
                }
                if (mine.length) hub.refresh(spec.collection);
            }
            return result;
        };

        hub.deleteAccount = async function (uid, byEmail) {
            var c = await hub.client();
            if (!c) throw { error: "The backend is not connected." };
            var data = await hub.removeUserData(uid);
            await c.collection(hub.ACCOUNTS).put(String(uid), {
                uid: String(uid),
                email: "",
                status: "deleted",
                deletedAt: new Date().toISOString(),
                deletedBy: byEmail || ""
            });
            return data;
        };

        hub.ADMIN_EMAILS = ["kaioliver111@gmail.com"];

        hub.rulesFor = function (approvedEmails, adminEmails) {
            function q(e) {
                return "'" + String(e).trim().toLowerCase().replace(/'/g, "") + "'";
            }
            function anyEmail(list) {
                var parts = list.map(function (e) {
                    return "request.auth.email == " + q(e);
                });
                return parts.length ? "(" + parts.join(" || ") + ")" : "false";
            }
            var admins = Array.from(new Set((adminEmails || hub.ADMIN_EMAILS).map(function (e) {
                return String(e).trim().toLowerCase();
            }))).filter(Boolean).sort();
            var admin = anyEmail(admins);
            var signedIn = "request.auth.uid != null";
            function owned(field) {
                return "(" + signedIn + " && resource.data." + field + " == request.auth.uid)";
            }
            var member = "(" + signedIn + " && request.auth.verified == true)";
            function creates(field) {
                return member + " && request.data." + field + " == request.auth.uid";
            }
            var notAnnouncement = "request.data.authorAdmin == false && request.data.kind != 'announcement' && request.data.pinned == false";
            return {
                version: 1,
                default: {
                    read: { expr: admin },
                    write: { expr: admin }
                },
                collections: {
                    site: { read: { expr: "true" }, write: { expr: admin } },
                    uploads: {
                        read: { expr: "true" },
                        create: { expr: signedIn },
                        update: { expr: "(" + signedIn + " && resource.data.ownerId == request.auth.uid) || " + admin },
                        delete: { expr: "(" + signedIn + " && resource.data.ownerId == request.auth.uid) || " + admin }
                    },
                    news: { read: { expr: "true" }, write: { expr: admin } },
                    admin: { read: { expr: admin }, write: { expr: admin } },
                    applications: {
                        read: { expr: admin },
                        create: { expr: "request.data.ownerId == null && request.data.status == 'pending'" },
                        update: { expr: admin },
                        delete: { expr: admin }
                    },
                    bug_reports: {
                        read: { expr: admin },
                        create: { expr: "request.data.ownerId == null && request.data.status == 'open'" },
                        update: { expr: admin },
                        delete: { expr: admin }
                    },
                    accounts: {
                        read: { expr: owned("uid") + " || " + admin },
                        create: {
                            expr:
                                signedIn +
                                " && request.data.uid == request.auth.uid && request.data.email == request.auth.email && request.data.status == 'pending'"
                        },
                        update: { expr: admin },
                        delete: { expr: admin }
                    },
                    social_profiles: {
                        read: { expr: "true" },
                        create: { expr: signedIn + " && request.data.userId == request.auth.uid" },
                        update: { expr: owned("userId") + " || " + admin },
                        delete: { expr: owned("userId") + " || " + admin }
                    },
                    social_posts: {
                        read: { expr: "true" },
                        create: { expr: "(" + creates("authorId") + " && " + notAnnouncement + ") || " + admin },
                        update: { expr: "(" + member + " && " + owned("authorId") + " && " + notAnnouncement + ") || " + admin },
                        delete: { expr: owned("authorId") + " || " + admin }
                    },
                    social_comments: {
                        read: { expr: "true" },
                        create: { expr: "(" + creates("authorId") + " && request.data.authorAdmin == false) || " + admin },
                        update: { expr: "(" + member + " && " + owned("authorId") + " && request.data.authorAdmin == false) || " + admin },
                        delete: { expr: owned("authorId") + " || " + owned("postAuthorId") + " || " + admin }
                    },
                    social_reactions: {
                        read: { expr: "true" },
                        create: { expr: creates("userId") },
                        update: { expr: owned("userId") + " || " + admin },
                        delete: { expr: owned("userId") + " || " + admin }
                    },
                    social_votes: {
                        read: { expr: "true" },
                        create: { expr: creates("userId") },
                        update: { expr: "(" + member + " && " + owned("userId") + ") || " + admin },
                        delete: { expr: owned("userId") + " || " + admin }
                    },
                    social_reports: {
                        read: { expr: admin },
                        create: { expr: creates("userId") + " && request.data.resolved == false" },
                        update: { expr: admin },
                        delete: { expr: owned("userId") + " || " + admin }
                    }
                }
            };
        };
    }

    var hub = parentHub || createHub();
    addAccountTools(hub);
    window.AFO_HUB = hub;

    var localUnsubs = [];
    window.AFO = {
        hub: hub,
        watch: function (collection, fn) {
            var un = hub.watch(collection, fn);
            if (parentHub) localUnsubs.push(un);
            return un;
        },
        onStatus: function (fn) {
            var un = hub.onStatus(fn);
            if (parentHub) localUnsubs.push(un);
            return un;
        },
        onAuth: function (fn) {
            var un = hub.onAuth(fn);
            if (parentHub) localUnsubs.push(un);
            return un;
        }
    };

    function isBackendFile(url) {
        return typeof url === "string" && url.indexOf(hub.ORIGIN + "/") === 0 && url.indexOf("/files/") !== -1;
    }

    var fileCache = {};
    function fileSrc(url) {
        var clean = String(url).split("#")[0];
        if (fileCache[clean]) return fileCache[clean];
        fileCache[clean] = fetch(clean, { headers: { "x-api-key": hub.KEY }, mode: "cors" })
            .then(function (res) {
                if (!res.ok) throw new Error("HTTP " + res.status);
                return res.blob();
            })
            .then(function (blob) {
                return URL.createObjectURL(blob);
            })
            .catch(function (err) {
                console.warn("[afo-backend] file request failed:", clean, err && err.message);
                if (clean.indexOf("apiKey=") !== -1) throw err;
                return clean + (clean.indexOf("?") === -1 ? "?" : "&") + "apiKey=" + encodeURIComponent(hub.KEY);
            });
        return fileCache[clean];
    }

    window.AFO.isBackendFile = isBackendFile;
    window.AFO.fileSrc = fileSrc;

    document.addEventListener(
        "error",
        function (e) {
            var el = e.target;
            if (!el || (el.tagName !== "IMG" && el.tagName !== "VIDEO")) return;
            if (el.hasAttribute("data-afo-file")) return;
            var src = el.currentSrc || el.src;
            if (!isBackendFile(src)) return;
            el.setAttribute("data-afo-file", "1");
            fileSrc(src).then(
                function (next) {
                    if (el.isConnected) el.src = next;
                },
                function () {}
            );
        },
        true
    );

    if (parentHub) {
        window.addEventListener("pagehide", function () {
            localUnsubs.forEach(function (un) {
                try {
                    un();
                } catch (_) {}
            });
            localUnsubs = [];
        });
    }
})();
