// src/modals/StripeModal.tsx
import React from "react";
import { Modal, View, Text, TouchableOpacity, ActivityIndicator, StyleSheet } from "react-native";
import WebView from "react-native-webview";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { INJECT_BEFORE } from "../utils/injections";

type Props = {
  visible: boolean;
  url: string | null;
  opening: boolean;
  onSetOpening: (b: boolean) => void;
  onClose: () => void;
  stripeRef: React.RefObject<WebView>;
  onCanGoBack: (b: boolean) => void;
  onMessage: (e: any) => void;
};

export default function StripeModal({
  visible,
  url,
  opening,
  onSetOpening,
  onClose,
  stripeRef,
  onCanGoBack,
  onMessage,
}: Props) {
  const insets = useSafeAreaInsets();

  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="fullScreen"
      onRequestClose={onClose}
    >
      <View style={styles.container}>

        <View style={[
                  styles.headerBar,
                  { paddingTop: insets.top + 8, paddingBottom: 10, minHeight: 52 + insets.top, backgroundColor: "#fff" },
                ]}>
                  <Text style={styles.headerTitle}>Stripe Dasboard</Text>
                  <TouchableOpacity onPress={onClose} style={styles.closeBtn} hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}>
                    <Text style={styles.closeTxt}>Close</Text>
                  </TouchableOpacity>
                </View>



        {url ? (
          <View style={{ flex: 1 }}>
            {opening && (
              <View style={styles.loading}>
                <ActivityIndicator size="large" />
              </View>
            )}

            <WebView
              ref={stripeRef}
              source={{ uri: url }}
              style={{ flex: 1 }}
              originWhitelist={["*"]}
              javaScriptEnabled
              domStorageEnabled
              setSupportMultipleWindows
              onOpenWindow={(e) => {
                // If Stripe tries to open a new window/tab, load it inside this same modal WebView.
                const target = e?.nativeEvent?.targetUrl;
                if (target) {
                  const js = `window.location.href = ${JSON.stringify(target)}; true;`;
                  stripeRef.current?.injectJavaScript(js);
                }
              }}

              sharedCookiesEnabled={true}
              thirdPartyCookiesEnabled={true}

              onNavigationStateChange={(s) => onCanGoBack(s.canGoBack)}
              onLoadStart={() => onSetOpening(true)}
              onLoadEnd={() => onSetOpening(false)}
              injectedJavaScriptBeforeContentLoaded={INJECT_BEFORE}
              onMessage={onMessage}
            />
          </View>
        ) : null}
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: "#fff" },
  headerBar: {
    paddingHorizontal: 12, flexDirection: "row", alignItems: "center", justifyContent: "space-between",
    borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: "#ddd"
  },
  headerTitle: { fontSize: 16, fontWeight: "600" },
  closeBtn: { paddingVertical: 6, paddingHorizontal: 10, borderRadius: 6, backgroundColor: "#ef4444" },
  closeTxt: { color: "#fff", fontWeight: "600" },
  loading: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    zIndex: 2,
    backgroundColor: "rgba(255,255,255,0.85)",
    justifyContent: "center",
    alignItems: "center",
  },
});
