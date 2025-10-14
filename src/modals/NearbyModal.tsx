// NearbyModal.tsx — markers open /itemdetail/{urlDescription}/{listingId} in WebView
import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Modal,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
  Linking,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import MapView, { Marker, Region, UrlTile, Callout } from "react-native-maps";
import { START_URL as API_BASE } from "../constants/config";

// Tampa default
const TAMPA = { latitude: 27.9506, longitude: -82.4572 };

// Types
export type NearbyItem = {
  id: string;              // listingId
  title: string;
  lat: number;
  lon: number;
  slug: string;            // urlDescription (or slugified title)
};
export type NearbyModalProps = {
  visible: boolean;
  onClose: () => void;
  onOpenPath?: (path: string) => void; // NEW: parent-provided WebView nav hook
};

// URL builder
const buildApi = (path: string, params: Record<string, string | number> = {}) => {
  const base = API_BASE.endsWith("/") ? API_BASE : API_BASE + "/";
  const url = new URL(path, base);
  Object.entries(params).forEach(([k, v]) => url.searchParams.append(k, String(v)));
  return url.toString();
};

// robust JSON (body / string / double-encoded)
async function fetchJSONish(url: string) {
  const res = await fetch(url, {
    credentials: "include",
    headers: { Accept: "application/json", "X-Requested-With": "XMLHttpRequest" },
  });
  const ct = res.headers.get("content-type") || "";
  const text = await res.text();
  if (!res.ok) throw new Error(`HTTP ${res.status} ${text?.slice(0, 160) ?? ""}`);
  if (!text || !text.trim()) throw new Error("Empty response from server");
  if (ct.includes("application/json")) { try { return JSON.parse(text); } catch { } }
  try { return JSON.parse(text); } catch { }
  try { return JSON.parse(JSON.parse(text)); } catch { }
  if (/^\s*</.test(text)) throw new Error("Server returned HTML (maybe a login page).");
  throw new Error("Unrecognized response: " + text.slice(0, 160));
}

const BTN_HEIGHT = 40;
const BTN_MIN_WIDTH = 96;

const MIN_DELTA = 0.005;
const MAX_DELTA = 50;
const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(max, n));

// fallback slug if backend doesn’t provide urlDescription
const slugify = (s?: string) =>
  (s ?? "listing")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 120) || "listing";

export default function NearbyModal({ visible, onClose, onOpenPath }: NearbyModalProps) {
  const insets = useSafeAreaInsets();
  const mapRef = useRef<MapView | null>(null);

  const [zip, setZip] = useState("");
  const [items, setItems] = useState<NearbyItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [region, setRegion] = useState<Region>({
    latitude: TAMPA.latitude,
    longitude: TAMPA.longitude,
    latitudeDelta: 0.18,
    longitudeDelta: 0.18,
  });

  // Reset when modal opens
  useEffect(() => {
    if (!visible) return;
    setZip("");
    setItems([]);
    setRegion({
      latitude: TAMPA.latitude,
      longitude: TAMPA.longitude,
      latitudeDelta: 0.18,
      longitudeDelta: 0.18,
    });
  }, [visible]);

  const animateTo = (next: Region) => {
    setRegion(next);
    mapRef.current?.animateToRegion(next, 180);
  };
  const zoomBy = (factor: number) => {
    const next: Region = {
      ...region,
      latitudeDelta: clamp(region.latitudeDelta * factor, MIN_DELTA, MAX_DELTA),
      longitudeDelta: clamp(region.longitudeDelta * factor, MIN_DELTA, MAX_DELTA),
    };
    animateTo(next);
  };
  const zoomIn = () => zoomBy(0.5);
  const zoomOut = () => zoomBy(2);

  const submitDisabled = useMemo(() => loading, [loading]);

  const search = async () => {
    if (!/^[0-9]{5}$/.test(zip)) {
      Alert.alert("Zipcode", "Enter a 5-digit US ZIP");
      return;
    }
    try {
      setLoading(true);
      const url = buildApi("mapsearch.htm", { zip, radiusMi: 5 });
      const payload: any = await fetchJSONish(url);

      // Backend returns: { locations: [ { latitude, longitude, listingId, title, urlDescription? }, ... ] }
      const locs = Array.isArray(payload?.locations) ? payload.locations : [];
      const nextItems: NearbyItem[] = locs
        .map((l: any) => ({
          id: l.listingId ?? `${l.latitude},${l.longitude}`,
          title: l.title ?? "Garage",
          lat: Number(l.latitude),
          lon: Number(l.longitude),
          slug: l.urlDescription ?? slugify(l.title),
        }))
        .filter((it: NearbyItem) => Number.isFinite(it.lat) && Number.isFinite(it.lon));

      setItems(nextItems);

      if (nextItems.length === 0) {
        Alert.alert("Nearby", "No listings found within 5 miles.");
      } else {
        const coords = nextItems.map((it) => ({ latitude: it.lat, longitude: it.lon }));
        if (mapRef.current) {
          mapRef.current.fitToCoordinates(coords, {
            edgePadding: { top: 80, right: 80, bottom: 120, left: 80 },
            animated: true,
          });
        } else {
          animateTo({
            latitude: nextItems[0].lat,
            longitude: nextItems[0].lon,
            latitudeDelta: 0.12,
            longitudeDelta: 0.12,
          });
        }
      }
    } catch (e: any) {
      Alert.alert("Search failed", e.message || "Could not search nearby listings");
      console.warn("[nearby] fetch error:", e);
    } finally {
      setLoading(false);
    }
  };

  // open details inside the app WebView if possible; else external
  const openItem = (it: NearbyItem) => {
    const path = `/itemdetail/${it.slug}/${it.id}`;
    if (typeof onOpenPath === "function") {
      onOpenPath(path);
    } else {
      const base = API_BASE.endsWith("/") ? API_BASE.slice(0, -1) : API_BASE;
      Linking.openURL(base + path);
    }
    onClose?.();
  };

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="fullScreen" onRequestClose={onClose}>
      <View style={{ flex: 1, backgroundColor: "#fff" }}>
        <StatusBar translucent={false} barStyle="dark-content" backgroundColor="#fff" />

        {/* Header */}
        <View style={[styles.headerBar, { paddingTop: insets.top, paddingBottom: 8 }]}>
          <Text style={styles.headerTitle}>Nearby Garages</Text>
          <TouchableOpacity onPress={onClose} style={styles.closeBtn} hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}>
            <Text style={styles.btnTxt}>Close</Text>
          </TouchableOpacity>
        </View>

        {/* Search Row */}
        <View style={{ padding: 12, flexDirection: "row", gap: 8, alignItems: "center" }}>
          <TextInput
            value={zip}
            onChangeText={setZip}
            keyboardType="number-pad"
            placeholder="ZIP code"
            style={[styles.input, { flex: 1, marginBottom: 0 }]}
            maxLength={5}
          />
          <TouchableOpacity onPress={search} style={[styles.smallBtn, submitDisabled && { opacity: 0.6 }]} disabled={submitDisabled}>
            {loading ? <ActivityIndicator color="#fff" /> : <Text style={styles.btnTxt}>Search</Text>}
          </TouchableOpacity>
        </View>

        {/* Map + Zoom Controls */}
        <View style={{ flex: 1, position: "relative" }}>
          <MapView
            ref={(r) => (mapRef.current = r)}
            style={{ flex: 1 }}
            region={region}
            onRegionChangeComplete={setRegion}
          >
            <UrlTile urlTemplate="https://a.tile.openstreetmap.org/{z}/{x}/{y}.png" maximumZ={19} />
            {items.map((it) => (
              <Marker
                key={it.id}
                coordinate={{ latitude: it.lat, longitude: it.lon }}
                // Fallback so tapping the callout bubble anywhere triggers on Android/iOS
                onCalloutPress={() => openItem(it)}
              >
                {/* Entire bubble is tappable */}
                <Callout onPress={() => openItem(it)}>
                  <View style={styles.callout}>
                    <Text numberOfLines={3} style={styles.calloutTitle}>
                      {it.title}
                    </Text>
                  </View>
                </Callout>
              </Marker>
            ))}


          </MapView>

          {/* Zoom controls */}
          <View style={[styles.zoomBox, { bottom: 24 + insets.bottom }]}>
            <TouchableOpacity onPress={zoomIn} style={styles.zoomBtn} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
              <Text style={styles.zoomTxt}>＋</Text>
            </TouchableOpacity>
            <View style={styles.zoomDivider} />
            <TouchableOpacity onPress={zoomOut} style={styles.zoomBtn} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
              <Text style={styles.zoomTxt}>–</Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  headerBar: {
    minHeight: 52,
    paddingHorizontal: 12,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: "#ddd",
    backgroundColor: "#fff",
  },
  headerTitle: { fontSize: 16, fontWeight: "600" },
  closeBtn: {
    height: BTN_HEIGHT,
    minWidth: BTN_MIN_WIDTH,
    paddingHorizontal: 12,
    borderRadius: 8,
    backgroundColor: "#ef4444",
    alignItems: "center",
    justifyContent: "center",
  },
  input: {
    height: BTN_HEIGHT,
    borderWidth: 1,
    borderColor: "#ccc",
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 10,
    marginBottom: 12,
  },
  smallBtn: {
    height: BTN_HEIGHT,
    minWidth: BTN_MIN_WIDTH,
    paddingHorizontal: 12,
    borderRadius: 8,
    backgroundColor: "#ef4444",
    alignItems: "center",
    justifyContent: "center",
  },
  btnTxt: { color: "#fff", fontWeight: "600", textAlign: "center" },

  // Callout
  callout: { maxWidth: 260, paddingRight: 6 },
  calloutTitle: { fontSize: 15, fontWeight: "700", color: "#111" },
  calloutTitleClickable: {
    maxWidth: 260,
    fontSize: 15,
    fontWeight: "700",
    color: "#2563eb",
    textDecorationLine: "underline",
  },


  // Zoom styles
  zoomBox: {
    position: "absolute",
    right: 16,
    borderRadius: 12,
    backgroundColor: "rgba(255,255,255,0.96)",
    overflow: "hidden",
    shadowColor: "#000",
    shadowOpacity: 0.15,
    shadowOffset: { width: 0, height: 4 },
    shadowRadius: 8,
    elevation: 6,
  },
  zoomBtn: {
    width: 44,
    height: 44,
    alignItems: "center",
    justifyContent: "center",
  },
  zoomTxt: {
    fontSize: 22,
    fontWeight: "700",
    lineHeight: 22,
  },
  zoomDivider: { height: StyleSheet.hairlineWidth, backgroundColor: "#e5e7eb" },
});
