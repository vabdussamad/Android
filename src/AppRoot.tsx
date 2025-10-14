// src/AppRoot.tsx
import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator, BackHandler, Modal, Platform, StatusBar,
  StyleSheet, Text, TouchableOpacity, View, InteractionManager, AppState
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import WebView, { WebViewNavigation } from "react-native-webview";

import StripeModal from "./modals/StripeModal";
import PostModal from "./modals/PostModal";
import NearbyModal from "./modals/NearbyModal";

import { START_URL } from "./constants/config";
import {
  FOOTER_JS_BRIDGE, INJECT_BEFORE, CSRF_READ, INTERCEPT_POST_LINKS, COOKIES_READ, WINDOW_OPEN_PATCH
} from "./utils/injections";

// ---------- Logging & timing helpers ----------
const alog = (...args: any[]) => console.log("[APP]", ...args);
const tStart = (label: string) => { try { console.time(`[APP] ${label}`); } catch {} };
const tEnd = (label: string) => { try { console.timeEnd(`[APP] ${label}`); } catch {} };
const now = () => Date.now();

const isStripeUrl = (url: string) => {
  try {
    const u = new URL(url);
    return (
      u.hostname.endsWith("stripe.com") ||
      u.hostname.endsWith("stripe.dev") ||
      u.hostname.endsWith("stripe.network") ||
      u.hostname === "connect.stripe.com" ||
      u.hostname === "dashboard.stripe.com"
    );
  } catch { return false; }
};

// Robustly match add/edit routes (supports relative URLs)
function matchPostRoute(rawUrl: string): { kind: "add" | "edit"; id?: string | null } | null {
  try {
    const base = new URL(START_URL);
    const u = new URL(rawUrl, base.origin);
    const path = u.pathname.toLowerCase();
    if (path === "/secure/additem.htm") return { kind: "add" };
    if (path === "/secure/modifymyitem.htm") {
      const id = u.searchParams.get("listingId");
      return { kind: "edit", id: id || null };
    }
    return null;
  } catch {
    if (/\/secure\/additem\.htm/i.test(rawUrl)) return { kind: "add" };
    if (/\/secure\/modifymyitem\.htm/i.test(rawUrl)) {
      const m = rawUrl.match(/[?&](listingId|itemId)=([^&#]+)/i);
      return { kind: "edit", id: m ? decodeURIComponent(m[2]) : null };
    }
    return null;
  }
}

export default function AppRoot() {
  const [isLoading, setIsLoading] = useState(false);
  const [canGoBack, setCanGoBack] = useState(false);
  const [showExitModal, setShowExitModal] = useState(false);
  const webViewRef = useRef<WebView>(null);
  const bgAtRef = useRef<number | null>(null);

  // Open/close correlation id for logs
  const openSeq = useRef(0);
  const lastOpenT0 = useRef<number>(0);

  // 🔐 CSRF lives here and is passed to children that need it
  const csrfRef = useRef<{ param: string; token: string } | null>(null);

  // 🍪 Cookies from the WebView (JSESSIONID / XSRF-TOKEN / etc.)
  const cookieRef = useRef<string>("");

  // Stripe overlay
  const [stripeVisible, setStripeVisible] = useState(false);
  const [stripeUrl, setStripeUrl] = useState<string | null>(null);
  const [stripeCanGoBack, setStripeCanGoBack] = useState(false);
  const stripeRef = useRef<WebView>(null);
  const [stripeOpening, setStripeOpening] = useState(false);

  // Native modals
  const [postVisible, setPostVisible] = useState(false);
  const [editItemId, setEditItemId] = useState<string | null>(null);
  const [nearbyVisible, setNearbyVisible] = useState(false);

  // Mount/unmount marker
  useEffect(() => {
    alog("MOUNT AppRoot");
    return () => alog("UNMOUNT AppRoot");
  }, []);

  // Auto-reload after 5min in background
  useEffect(() => {
    alog("AppState listener attach");
    const sub = AppState.addEventListener("change", (state) => {
      alog("AppState change:", state);
      if (state === "background") {
        bgAtRef.current = now();
      } else if (state === "active") {
        const bgAt = bgAtRef.current;
        if (bgAt && now() - bgAt > 5 * 60 * 1000) {
          alog("Reloading WebView after long background");
          webViewRef.current?.reload();
        }
        bgAtRef.current = null;
      }
    });
    return () => { alog("AppState listener detach"); sub.remove(); };
  }, []);

  // Android back
  useEffect(() => {
    alog("BackHandler attach");
    const backHandler = BackHandler.addEventListener("hardwareBackPress", () => {
      alog("BACK press →", { stripeVisible, postVisible, nearbyVisible, canGoBack });
      if (stripeVisible) {
        if (stripeCanGoBack && stripeRef.current) { alog("Stripe goBack"); stripeRef.current.goBack(); }
        else { alog("Stripe close"); closeStripeModal(); }
        return true;
      }
      if (postVisible) { alog("Close PostModal"); setPostVisible(false); return true; }
      if (nearbyVisible) { alog("Close NearbyModal"); setNearbyVisible(false); return true; }
      if (canGoBack && webViewRef.current) { alog("WebView goBack"); webViewRef.current.goBack(); return true; }
      alog("Show Exit Modal");
      setShowExitModal(true);
      return true;
    });
    return () => { alog("BackHandler detach"); backHandler.remove(); };
  }, [canGoBack, stripeVisible, stripeCanGoBack, postVisible, nearbyVisible]);

  const onNavigationStateChange = (navState: WebViewNavigation) => {
    alog("WebView onNavigationStateChange", { url: navState.url, canGoBack: navState.canGoBack });
    setCanGoBack(navState.canGoBack);
    // Re-read CSRF + cookies and rewire footer/menu after SPA route changes
    webViewRef.current?.injectJavaScript(
      `${CSRF_READ}\n${COOKIES_READ}\nwindow._airbik_scanPostLinks && window._airbik_scanPostLinks();`
    );
  };

  // Stripe helpers
  const openStripeModal = useCallback((url: string) => {
    alog("openStripeModal", { url, stripeOpening, stripeVisible });
    if (stripeOpening || stripeVisible) return;
    setStripeOpening(true);
    setStripeUrl(url);
    setStripeVisible(true);
  }, [stripeOpening, stripeVisible]);

  const closeStripeModal = () => {
    alog("closeStripeModal");
    setStripeVisible(false);
    setStripeUrl(null);
    setStripeOpening(false);
    setStripeCanGoBack(false);
  };

  // Login probe (no server change)
  const ensureLoggedIn = useCallback(async (): Promise<boolean> => {
    const label = "ensureLoggedIn";
    tStart(label);
    const t0 = now();
    try {
      const url = new URL("/secure/probeloggedin.htm", START_URL).toString();
      alog("ensureLoggedIn GET", url);
      const tReq = now();
      const resp = await fetch(url, { method: "GET", credentials: "include" });
      alog("ensureLoggedIn resp", { status: resp.status, dtMs: now() - tReq, finalUrl: (resp as any)?.url });
      const finalUrl = (resp as any)?.url || "";
      const loggedIn = finalUrl.includes("/login.htm") ? false : resp.status === 200;
      tEnd(label);
      alog("ensureLoggedIn result", { ok: loggedIn, totalMs: now() - t0 });
      return loggedIn;
    } catch (e: any) {
      tEnd(label);
      alog("ensureLoggedIn error", e?.message || e);
      return false;
    }
  }, []);

  // ✅ Async helper: open native post modal based on URL
  const openPostModalFromUrlAsync = useCallback(async (url: string): Promise<boolean> => {
    const hit = matchPostRoute(url);
    alog("openPostModalFromUrlAsync called", { url, hit });
    if (!hit) return false;

    const seq = ++openSeq.current;
    lastOpenT0.current = now();
    const totalLabel = `openPostModal seq#${seq}`;
    tStart(totalLabel);

    // Refresh CSRF/cookies
    alog("openPostModal.inject JS for CSRF/COOKIES");
    webViewRef.current?.injectJavaScript(`${CSRF_READ}\n${COOKIES_READ}`);

    const tEnsure = now();
    const ok = await ensureLoggedIn();
    alog("openPostModal.ensureLoggedIn done", { ok, dtMs: now() - tEnsure });

    if (ok) {
      const eid = hit.kind === "add" ? null : (hit.id || null);
      alog("openPostModal.SET STATE", { existingId: eid });
      setEditItemId(eid);

      // The critical transition: setting postVisible → true
      const tSet = now();
      setPostVisible(true);
      alog("openPostModal setPostVisible(true) at", tSet, "Δ from start:", tSet - lastOpenT0.current);

      requestAnimationFrame(() => {
        alog("openPostModal rAF reached Δms:", now() - tSet);
      });
      InteractionManager.runAfterInteractions(() => {
        alog("openPostModal afterInteractions Δms:", now() - tSet);
      });
    } else {
      alog("openPostModal redirect to login");
      webViewRef.current?.injectJavaScript(`location.href = '/login.htm';`);
    }

    tEnd(totalLabel);
    alog("openPostModal totalMs", now() - lastOpenT0.current);
    return true;
  }, [ensureLoggedIn]);

  // Intercept navigations BEFORE the WebView loads them (must remain sync)
  const handleShouldStart = useCallback((req: WebViewNavigation) => {
    alog("WebView onShouldStartLoadWithRequest:", req.url);

    // Add/Edit routes → handle natively via async helper; block WebView nav
    if (matchPostRoute(req.url)) {
      (async () => {
        const ok = await openPostModalFromUrlAsync(req.url);
        alog("shouldStart handled natively (Post route). blockedNav:", ok);
      })();
      return false;
    }

    if (isStripeUrl(req.url)) {
      alog("shouldStart Stripe detected; opening modal and blocking WebView nav");
      openStripeModal(req.url);
      return false;
    }
    return true;
  }, [openPostModalFromUrlAsync, openStripeModal]);

  // Intercept window.open / target=_blank
  const handleOpenWindow = useCallback((event: any) => {
    const url = event?.nativeEvent?.targetUrl;
    alog("WebView onOpenWindow:", url);
    if (!url) return;
    if (matchPostRoute(url)) {
      (async () => {
        await openPostModalFromUrlAsync(url);
        alog("onOpenWindow handled natively (Post route)");
      })();
      return;
    }
    openStripeModal(url);
  }, [openPostModalFromUrlAsync, openStripeModal]);

  const handleMessage = useCallback(async (event: any) => {
    const t0 = now();
    try {
      const raw = event.nativeEvent.data;
      alog("WebView onMessage raw len:", raw?.length ?? 0);
      const data = JSON.parse(raw);
      alog("WebView onMessage parsed type:", data?.type);

      if (data?.type === "DEBUG") { alog("BRIDGE DEBUG", data); return; }
      if (data?.type === "OPEN_EXTERNAL" && data?.url) { openStripeModal(String(data.url)); return; }

      // NAV - support edit if listingId/id is present
      if (data?.type === "NAV") {
        if (data.route === "Post") {
          const ok = await ensureLoggedIn();
          if (ok) {
            const lid = data.listingId ?? data.id ?? null;
            alog("NAV→Post setEditItemId + show modal", { lid });
            setEditItemId(lid ? String(lid) : null);
            const tSet = now();
            setPostVisible(true);
            alog("NAV→Post setPostVisible(true) Δms:", now() - tSet);
          } else {
            webViewRef.current?.injectJavaScript(`location.href = '/login.htm';`);
          }
          return;
        }
        if (data.route === "Nearby") { alog("NAV→Nearby show modal"); setNearbyVisible(true); return; }
      }

      // EDIT_ITEM - accept both shapes {id:...} and {listingId:...}
      if (data?.type === "EDIT_ITEM" && (data?.listingId || data?.id)) {
        const ok = await ensureLoggedIn();
        if (ok) {
          const lid = data.listingId ?? data.id;
          alog("EDIT_ITEM show modal", { lid });
          setEditItemId(String(lid));
          const tSet = now();
          setPostVisible(true);
          alog("EDIT_ITEM setPostVisible(true) Δms:", now() - tSet);
        } else {
          webViewRef.current?.injectJavaScript(`location.href = '/login.htm';`);
        }
        return;
      }

      // CSRF
      if (data.type === "CSRF" && data.token) {
        csrfRef.current = { param: String(data.param || "_csrf"), token: String(data.token) };
        alog("[CSRF] stored");
      }

      // Cookies
      if (data.type === "COOKIES") {
        cookieRef.current = String(data.cookies || "");
        alog("[COOKIES] stored len:", cookieRef.current.length);
      }
    } catch (e) {
      alog("onMessage parse error", e);
    } finally {
      alog("onMessage totalMs:", now() - t0);
    }
  }, [openStripeModal, ensureLoggedIn]);

  const handleExit = () => { alog("Exit confirmed"); setShowExitModal(false); BackHandler.exitApp(); };

  return (
    <SafeAreaView style={styles.container} edges={["top", "bottom"]}>
      <StatusBar translucent backgroundColor="transparent"
        barStyle={Platform.OS === "android" ? "dark-content" : "default"} />
      <View style={styles.webViewContainer}>
        {isLoading && (
          <View style={styles.loadingOverlay}><ActivityIndicator size="large" /></View>
        )}

        <WebView
          ref={webViewRef}
          source={{ uri: START_URL }}
          style={styles.webView}
          originWhitelist={["*"]}

          onLoadStart={() => { alog("WebView onLoadStart"); setIsLoading(true); }}
          onLoadEnd={() => {
            alog("WebView onLoadEnd");
            setIsLoading(false);
            // Re-read CSRF & cookies once DOM is ready + wire footer/menu buttons
            alog("WebView inject post-load JS (CSRF/COOKIES/scan)");
            webViewRef.current?.injectJavaScript(
              `${CSRF_READ}\n${COOKIES_READ}\nwindow._airbik_scanPostLinks && window._airbik_scanPostLinks();`
            );
          }}
          onNavigationStateChange={onNavigationStateChange}
          onError={(e) => { alog("WebView onError", e?.nativeEvent); setIsLoading(false); }}

          javaScriptEnabled
          domStorageEnabled
          startInLoadingState
          allowsFullscreenVideo={false}
          allowsInlineMediaPlayback
          mediaPlaybackRequiresUserAction={false}
          overScrollMode="never"
          onContentProcessDidTerminate={() => { alog("WebView onContentProcessDidTerminate -> reload"); webViewRef.current?.reload(); }}
          onRenderProcessGone={() => { alog("WebView onRenderProcessGone -> reload"); webViewRef.current?.reload(); }}
          setSupportMultipleWindows
          onOpenWindow={handleOpenWindow}
          onShouldStartLoadWithRequest={handleShouldStart}

          // ✅ share cookies between WebView and native requests
          sharedCookiesEnabled={true}
          thirdPartyCookiesEnabled={true}

          // EARLY scripts that don't depend on DOM
          injectedJavaScriptBeforeContentLoaded={`${INJECT_BEFORE}\n${FOOTER_JS_BRIDGE}\n${WINDOW_OPEN_PATCH}`}

          // POST-LOAD scripts (run once after load)
          injectedJavaScript={`${CSRF_READ}\n${COOKIES_READ}\n${INTERCEPT_POST_LINKS}\n${WINDOW_OPEN_PATCH}`}

          onMessage={handleMessage}
        />

        {/* Exit dialog */}
        <Modal transparent visible={showExitModal} animationType="fade"
          onRequestClose={() => setShowExitModal(false)}>
          <View style={styles.modalOverlay}>
            <View style={styles.modalContainer}>
              <Text style={styles.modalTitle}>Exit App?</Text>
              <Text style={styles.modalMessage}>Are you sure you want to exit?</Text>
              <View style={styles.modalButtons}>
                <TouchableOpacity style={[styles.modalButton, styles.cancelButton]}
                  onPress={() => { alog("Exit canceled"); setShowExitModal(false); }}>
                  <Text style={styles.cancelText}>Cancel</Text>
                </TouchableOpacity>
                <TouchableOpacity style={[styles.modalButton, styles.exitButton]}
                  onPress={handleExit}>
                  <Text style={styles.exitText}>Exit</Text>
                </TouchableOpacity>
              </View>
            </View>
          </View>
        </Modal>

        {/* Modals */}
        <StripeModal
          visible={stripeVisible} url={stripeUrl} opening={stripeOpening}
          onSetOpening={setStripeOpening} onClose={() => closeStripeModal()}
          stripeRef={stripeRef} onCanGoBack={setStripeCanGoBack} onMessage={handleMessage}
        />
        <PostModal
          visible={postVisible}
          onClose={() => { alog("PostModal onClose"); setPostVisible(false); }}
          existingId={editItemId}
          csrfRef={csrfRef}
          cookieRef={cookieRef}
          rootWebViewRef={webViewRef}
        />
        <NearbyModal
          visible={nearbyVisible}
          onClose={() => { alog("NearbyModal onClose"); setNearbyVisible(false); }}
          onOpenPath={(path) => {
            // Build absolute URL from START_URL + relative path
            const base = START_URL.endsWith("/") ? START_URL.slice(0, -1) : START_URL;
            // Navigate the existing WebView (preserves cookies/session)
            alog("NearbyModal onOpenPath → WebView navigate", base + path);
            webViewRef.current?.injectJavaScript(`location.href=${JSON.stringify(base + path)}; true;`);
            setNearbyVisible(false);
          }}
        />
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: "#fff" },
  webViewContainer: { flex: 1, position: "relative" },
  webView: { flex: 1 },
  loadingOverlay: {
    position: "absolute", top: 0, right: 0, bottom: 0, left: 0,
    justifyContent: "center", alignItems: "center",
    backgroundColor: "rgba(255,255,255,0.7)", zIndex: 1,
  },
  // exit dialog styles
  modalOverlay: { flex: 1, backgroundColor: "rgba(0,0,0,0.5)", justifyContent: "center", alignItems: "center" },
  modalContainer: { width: 300, backgroundColor: "#fff", borderRadius: 20, padding: 24, alignItems: "center", elevation: 10 },
  modalTitle: { fontSize: 22, fontWeight: "bold", marginBottom: 8 },
  modalMessage: { fontSize: 16, marginBottom: 24, textAlign: "center" },
  modalButtons: { flexDirection: "row", justifyContent: "space-between", width: "100%" },
  modalButton: { flex: 1, paddingVertical: 12, marginHorizontal: 8, borderRadius: 8, alignItems: "center" },
  cancelButton: { backgroundColor: "#eee" },
  exitButton: { backgroundColor: "#ff5252" },
  cancelText: { color: "#333", fontWeight: "bold", fontSize: 16 },
  exitText: { color: "#fff", fontWeight: "bold", fontSize: 16 },
});
