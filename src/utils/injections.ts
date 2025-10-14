// src/utils/injections.ts

/** Early scripts that do NOT depend on DOM elements */
export const INJECT_BEFORE = `
  (function () {
    // space for early init if ever needed
  })();
`;

/** Web<->Native bridge */
export const FOOTER_JS_BRIDGE = `
  (function () {
    if (window.airbikBridge) return;
    window.airbikBridge = {
      nav: function (route, extra) {
        try {
          window.ReactNativeWebView &&
          window.ReactNativeWebView.postMessage(
            JSON.stringify({ type: 'NAV', route: route, ...(extra || {}) })
          );
        } catch (e) {}
      },
      editItem: function (listingId) {
        try {
          window.ReactNativeWebView &&
          window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'EDIT_ITEM', listingId: String(listingId) }));
        } catch (e) {}
      },
      openExternal: function (url) {
        try {
          window.ReactNativeWebView &&
          window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'OPEN_EXTERNAL', url: String(url) }));
        } catch (e) {}
      },
      debug: function (msg) {
        try {
          window.ReactNativeWebView &&
          window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'DEBUG', msg: String(msg) }));
        } catch (e) {}
      }
    };

    // Convenience helper you can call from HTML
    window.airbikOpenNative = function (route, extra) {
      window.airbikBridge && window.airbikBridge.nav(route, extra);
    };
  })();
`;

/** Read CSRF hidden inputs and send to RN */
export const CSRF_READ = `
  (function () {
    try {
      var p = document.querySelector('input[name="CSRF_PARAMNAME"]');
      var t = document.querySelector('input[name="CSRF_TOKEN"]');
      if (t && t.value && window.ReactNativeWebView) {
        window.ReactNativeWebView.postMessage(JSON.stringify({
          type: 'CSRF',
          param: (p && p.value) || '_csrf',
          token: t.value
        }));
      }
    } catch (e) {}
  })();
`;

/** Read document.cookie so RN fetch can include the same session cookies */
export const COOKIES_READ = `
  (function () {
    try {
      var cookies = document.cookie || "";
      if (window.ReactNativeWebView) {
        window.ReactNativeWebView.postMessage(JSON.stringify({ 
          type: 'COOKIES', 
          cookies: cookies 
        }));
      }
    } catch (e) {}
  })();
`;

/**
 * Intercept footer/menu clicks that go to add/modify item pages
 * and route them to the native Post modal.
 * Also intercept the "Nearby" footer/menu and route it to the native Nearby modal.
 */
export const INTERCEPT_POST_LINKS = `
  (function () {
    function isAdd(h){ return /\\/secure\\/additem\\.htm(?:$|\\?|#)/i.test(h||""); }
    function isEdit(h){ return /\\/secure\\/modifymyitem\\.htm(?:$|\\?|#)/i.test(h||""); }

    // NEW: nearby detection (supports /nearby, /nearby/, /nearby?zip=..., also /secure/nearby)
    function isNearby(h){ return /\\/(secure\\/)?nearby(?:$|\\?|#|\\/)/i.test(h||""); }

    function getId(h){
      try { 
        var u=new URL(h, location.origin); 
        return u.searchParams.get('listingId')||u.searchParams.get('itemId')||''; 
      } catch(e){ 
        return ''; 
      }
    }

    function extractHref(el){
      var href = el.getAttribute('href') || (el.dataset ? el.dataset.path : '') || '';
      if (!href && el.getAttribute && el.getAttribute('onclick')) {
        var m = el.getAttribute('onclick').match(/location\\.href\\s*=\\s*['"]([^'"]+)['"]/i);
        if (m) href = m[1];
      }
      return href;
    }

    function wire(el){
      if (!el || el.__airbik_wired) return;
      el.__airbik_wired = true;
      el.addEventListener('click', function(ev){
        var href = extractHref(el);

        // Nearby -> open native modal
        if (isNearby(href)) {
          ev.preventDefault(); ev.stopPropagation();
          window.airbikBridge && window.airbikBridge.nav('Nearby');
          return false;
        }

        // Add -> open native modal
        if (isAdd(href)) {
          ev.preventDefault(); ev.stopPropagation();
          window.airbikBridge && window.airbikBridge.nav('Post');
          return false;
        }

        // Edit -> open native modal with id
        if (isEdit(href)) {
          ev.preventDefault(); ev.stopPropagation();
          var listingId = getId(href);
          window.airbikBridge && window.airbikBridge.nav('Post', { listingId: listingId });
          return false;
        }
      }, true);
    }

    function scan(){
      // Links that contain add/modify/nearby in href
      var links = Array.from(document.querySelectorAll(
        'a[href*="/secure/additem.htm"],a[href*="/secure/modifymyitem.htm"],a[href*="/nearby"],a[href*="/secure/nearby"]'
      ));
      links.forEach(wire);

      // Buttons with data-path (footer style)
      var btns  = Array.from(document.querySelectorAll('button[data-path],.nav-btn[data-path]'));
      btns.forEach(function(b){
        var p = b.getAttribute('data-path') || '';
        if (isAdd(p) || isEdit(p) || isNearby(p)) wire(b);
      });

      // Buttons with inline onclick that navigate
      var ocBtns = Array.from(document.querySelectorAll('button[onclick],.nav-btn[onclick]'));
      ocBtns.forEach(function(b){
        var oc = b.getAttribute('onclick') || '';
        if (/additem\\.htm/i.test(oc) || /modifymyitem\\.htm/i.test(oc) || /\\/(secure\\/)?nearby/i.test(oc)) wire(b);
      });
    }

    scan();
    try {
      var mo = new MutationObserver(function(){ scan(); });
      mo.observe(document.documentElement, { childList:true, subtree:true });
    } catch(e){}

    // expose for manual re-scan
    window._airbik_scanPostLinks = scan;
  })();
`;




// Patches window.open to always message RN; prevents '_blank' from being lost
export const WINDOW_OPEN_PATCH = `
(function () {
  if (window.__rn_window_open_patched) return;
  window.__rn_window_open_patched = true;

  var oldOpen = window.open;
  window.open = function (url, target, features) {
    try {
      if (url && window.ReactNativeWebView && window.ReactNativeWebView.postMessage) {
        window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'OPEN_EXTERNAL', url: String(url) }));
      }
    } catch (e) {}

    // Avoid creating a new WKWebView tab; hand off to native instead
    if (target === '_blank') return null;

    // Allow same-tab opens to proceed if page really wants it
    return oldOpen ? oldOpen.apply(window, arguments) : null;
  };
})(); true;
`;
