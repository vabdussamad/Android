// src/modals/PostModal.tsx
import {
  Modal, View, Text, TouchableOpacity, StyleSheet,
  ScrollView, TextInput, Image, ActivityIndicator,
  Alert, StatusBar, useColorScheme, Platform
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Asset, launchCamera, launchImageLibrary } from "react-native-image-picker";
import WebView from "react-native-webview";
// ❌ removed: import RNFS from "react-native-fs";

import { POST_CREATE_URL, POST_UPDATE_URL, NOMINATIM, START_URL } from "../constants/config";
import { shrinkAsset } from "../utils/imageResize";
import React, { useEffect, useState, useRef } from "react";
import QuillEditor, { QuillToolbar } from "react-native-cn-quill";

// ✅ iOS-only RNFS so Android build doesn't require the native module
const RNFS: any = Platform.OS === "ios" ? require("react-native-fs") : null;

type Csrf = { param: string; token: string };
type CsrfRef = React.RefObject<Csrf | null>;
type RNFile = { uri: string; name: string; type: string; _size?: number };

type ExistingImage = { key: string; url: string };

type Props = {
  visible: boolean;
  onClose: () => void;
  existingId: string | null;
  csrfRef: CsrfRef;
  cookieRef?: React.RefObject<string>;
  rootWebViewRef?: React.RefObject<WebView>;
};

export default function PostModal({
  visible,
  onClose,
  existingId,
  csrfRef,
  cookieRef,
  rootWebViewRef,
}: Props) {
  const scheme = useColorScheme();
  const placeholderTextColor = scheme === "dark" ? "#9CA3AF" : "#6B7280"; // gray-400/500
  const inputTextColor = scheme === "dark" ? "#F3F4F6" : "#111827";       // not applied to keep original styling
  const insets = useSafeAreaInsets();

  // Core fields
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [category, setCategory] = useState<"Garage" | "Apartment" | "Backyard">("Garage");

  // Address
  const [addressLine, setAddressLine] = useState("");
  const [city, setCity] = useState("");
  const [stateCode, setStateCode] = useState("");
  const [zipcode, setZipcode] = useState("");

  // Dimensions
  const [dims, setDims] = useState<{ length: string; width: string; height: string }>({
    length: "", width: "", height: ""
  });

  // Rental
  const [rentalType, setRentalType] = useState<"Daily" | "Monthly">("Daily");
  const [rateDaily, setRateDaily] = useState("");
  const [rateMonthly, setRateMonthly] = useState("");

  // Optional
  const [deposit, setDeposit] = useState("");
  const [maxHours, setMaxHours] = useState("");

  // keep
  const [agree] = useState(true);

  // Disclaimer
  const [disclaimerAgreed, setDisclaimerAgreed] = useState(false);

  // Images (new local), and existing server images
  const [images, setImages] = useState<Asset[]>([]);
  const [existingImages, setExistingImages] = useState<ExistingImage[]>([]);
  const [deletions, setDeletions] = useState<string[]>([]); // keys for server to remove

  const [busy, setBusy] = useState(false);
  const [addrBusy, setAddrBusy] = useState(false);
  const [descLoaded, setDescLoaded] = useState(false);

  // Quill editor ref + a key so the editor remounts cleanly when switching Edit <-> Add
  const quillRef = useRef<any>(null);
  const quillKey = `desc-${existingId || "new"}-${descLoaded ? "ready" : "loading"}`;
  const [addrValidated, setAddrValidated] = useState(false);
  const [addrSig, setAddrSig] = useState("");

  // Helper to “fingerprint” the current address fields
  const sigOf = (line: string, c: string, st: string, z: string) =>
    [line.trim(), c.trim(), st.trim().toUpperCase(), z.trim()].join("|");

  const [lat, setLat] = useState<string>("");
  const [lon, setLon] = useState<string>("");

  const handleClose = () => {
    setDescLoaded(false);  // ensure a fresh mount next time
    setDescription("");    // optional: also clear description
    onClose?.();
  };

  // Reset to a clean "Add" form whenever the modal opens without an existingId
  useEffect(() => {
    if (!visible || existingId) return;

    setDescLoaded(false);            // NEW: unmount the Quill editor immediately
    setAddrValidated(false);
    setAddrSig("");

    // Core fields
    setTitle("");
    setDescription("");
    setCategory("Garage");

    // Address
    setAddressLine("");
    setCity("");
    setStateCode("");
    setZipcode("");
    setLat("");
    setLon("");

    // Dimensions
    setDims({ length: "", width: "", height: "" });

    // Rental + pricing
    setRentalType("Daily");
    setRateDaily("");
    setRateMonthly("");
    setDeposit("");
    setMaxHours("");

    // Images
    setImages([]);            // local new images
    setExistingImages([]);    // nothing on a new post
    setDeletions([]);         // nothing to delete

    // Misc
    setDisclaimerAgreed(false);
    setBusy(false);
    setAddrBusy(false);
    setTimeout(() => setDescLoaded(true), 0);

  }, [visible, existingId]);

  // ---------- LOAD EXISTING LISTING WHEN EDIT ----------
  useEffect(() => {
    const loadExisting = async () => {
      if (!visible || !existingId) return;
      try {
        setBusy(true);
        setDescLoaded(false);                 // hold editor until we fetch
        setAddrValidated(false);
        setAddrSig("");

        const url = new URL(`/secure/modifymyitemmobile.htm?listingId=${existingId}`, START_URL).toString();
        const res = await fetch(url, { credentials: "include" });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const j = await res.json();

        // Prefill
        setTitle(j.title || "");
        setDescription(j.descriptionHtml || "");
        quillRef.current?.setHtml?.(j.descriptionHtml || "");

        setCategory((j.category as any) || "Garage");

        setAddressLine(j.addressLine1 || "");
        setCity(j.city || "");
        setStateCode((j.state || "").toString().toUpperCase().slice(0, 2));
        setZipcode(j.zipcode || "");

        setDims({
          length: j.lengthFt != null ? String(j.lengthFt) : "",
          width: j.widthFt != null ? String(j.widthFt) : "",
          height: j.heightFt != null ? String(j.heightFt) : "",
        });

        const rt = (j.rentalType === "Monthly" ? "Monthly" : "Daily") as "Daily" | "Monthly";
        setRentalType(rt);
        setRateDaily(j.rate != null ? String(j.rate) : "");
        setRateMonthly(j.rate != null ? String(j.rate) : "");

        setExistingImages(Array.isArray(j.images) ? j.images : []);
        setDeletions([]); // reset deletions for this edit session
        setImages([]);    // clear local new images initially
        setDescLoaded(true); // now the HTML is ready; render editor

      } catch (e: any) {
        Alert.alert("Modify", e.message || "Failed to load listing.");
      } finally {
        setBusy(false);
      }
    };

    loadExisting();
  }, [visible, existingId]);

  useEffect(() => {
    const current = sigOf(addressLine, city, stateCode, zipcode);
    if (addrValidated && current !== addrSig) {
      setAddrValidated(false);    // user changed address → must re-validate
    }
  }, [addressLine, city, stateCode, zipcode, addrValidated, addrSig]);

  const num = (s: string) => Number(s.replace(/[^0-9.]/g, ""));

  const validate = () => {
    if (!title || title.trim().length < 5) return "Title should be at least 5 characters";
    if (!description || description.replace(/<[^>]*>/g, "").trim().length < 5) return "Description should be at least 5 chars";

    if (!addrValidated) return "Please validate your address before submitting";
    if (!addressLine.trim()) return "Enter address (door number and street)";
    if (!city.trim()) return "Enter city";
    if (!/^[A-Za-z]{2}$/.test(stateCode.trim())) return "State must be 2 letters (e.g., CA)";
    if (!/^\d{5}$/.test(zipcode.trim())) return "ZIP must be a 5-digit code";

    const L = num(dims.length), W = num(dims.width), H = num(dims.height);
    if (!(L > 0 && W > 0 && H > 0)) return "Enter length, width, and height in feet (all > 0)";

    if (rentalType === "Daily" && !(num(rateDaily) > 0)) return "Enter a valid daily rate";
    if (rentalType === "Monthly" && !(num(rateMonthly) > 0)) return "Enter a valid monthly rate";

    if (deposit && isNaN(num(deposit))) return "Deposit must be numeric";
    if (maxHours && isNaN(num(maxHours))) return "Max hours must be numeric";

    // For modify, allow zero *new* images if existing ones remain
    if (images.length === 0 && existingImages.length === 0) return "Please add at least one image";

    if (!disclaimerAgreed) return "You must agree to the disclaimer to continue";

    return null;
  };

  const setDim = (key: "length" | "width" | "height", v: string) => {
    const cleaned = v.replace(/[^\d.]/g, "").replace(/(\..*)\./g, "$1");
    setDims(prev => ({ ...prev, [key]: cleaned }));
  };

  // ---------- shrink THEN size-check ----------
  const MAX_FILE_BYTES = 9.5 * 1024 * 1024;
  const MAX_TOTAL_BYTES = 35 * 1024 * 1024;

  async function shrinkAndCheckImages(assets: Asset[]): Promise<{ ok: boolean; msg?: string; files?: RNFile[] }> {
    const files: RNFile[] = [];
    let total = 0;

    for (let i = 0; i < assets.length; i++) {
      const a = assets[i];
      if (!a?.uri) continue;

      const small = await shrinkAsset(a.uri, { longest: 1600, quality: 80 });
      const path = small.uri.startsWith("file://") ? small.uri.replace("file://", "") : small.uri;

      let size = 0;
      try {
        if (Platform.OS === "ios" && RNFS) {
          const stat = await RNFS.stat(path);
          size = Number(stat.size || 0);
        } else {
          // Android (or if RNFS missing): rely on picker metadata
          size = a.fileSize ?? 0;
        }
      } catch {
        size = a.fileSize ?? 0;
      }

      if (size > MAX_FILE_BYTES) {
        return { ok: false, msg: `Each photo must be ≤ ${Math.round(MAX_FILE_BYTES / 1024 / 1024)} MB (photo ${i + 1} too large)` };
      }
      total += size;
      if (total > MAX_TOTAL_BYTES) {
        return { ok: false, msg: `Total upload must be ≤ ${Math.round(MAX_TOTAL_BYTES / 1024 / 1024)} MB` };
      }
      files.push({ ...small, _size: size });
    }
    return { ok: true, files };
  }

  // pick/take keep raw assets; shrinking happens at submit
  const pickPhoto = async () => {
    if (images.length >= 5) { Alert.alert("Limit", "Cannot upload more than 5 images"); return; }
    const r = await launchImageLibrary({ mediaType: "photo", quality: 0.85 });
    if (!r.didCancel && r.assets?.length) setImages(prev => [...prev, ...r.assets].slice(0, 5));
  };
  const takePhoto = async () => {
    if (images.length >= 5) { Alert.alert("Limit", "Cannot upload more than 5 images"); return; }
    const r = await launchCamera({ mediaType: "photo", quality: 0.85, saveToPhotos: true });
    if (!r.didCancel && r.assets?.length) setImages(prev => [...prev, ...r.assets].slice(0, 5));
  };
  const removeImageAt = (idx: number) => setImages(prev => prev.filter((_, i) => i !== idx));

  // Remove an existing server image (record key for deletion)
  const removeExistingImage = (key: string) => {
    setExistingImages(prev => prev.filter(img => img.key !== key));
    setDeletions(prev => prev.includes(key) ? prev : [...prev, key]);
  };

  // ---------- Address validation (unchanged logic) ----------
  const validateAddress = async () => {
    const trimmedAddr = addressLine.trim();
    const trimmedCity = city.trim();
    const trimmedState = stateCode.trim().toUpperCase();
    const trimmedZip = zipcode.trim();

    if (!trimmedAddr || !trimmedCity || !trimmedState || !trimmedZip) {
      Alert.alert("Address", "Fill Address, City, State, and ZIP first.");
      return;
    }

    const m = trimmedAddr.match(/^\s*(\d+)\s+(.*)$/);
    const house_number = m ? m[1] : "";
    const road = m ? m[2] : trimmedAddr;

    type Candidate = { url: string; kind: string };
    const candidates: Candidate[] = [];
    const base = NOMINATIM || "https://nominatim.openstreetmap.org/search";
    const common = "&format=json&addressdetails=1&limit=1&country=US";
    const ua = { "User-Agent": "airbik-app/1.0 (contact@airbik.com)" };

    const structuredUrl = (cityParam?: string) =>
      `${base}?street=${encodeURIComponent(house_number ? `${house_number} ${road}` : road)}${cityParam ? `&city=${encodeURIComponent(cityParam)}` : ""
      }&state=${encodeURIComponent(trimmedState)}&postalcode=${encodeURIComponent(trimmedZip)}${common}`;

    candidates.push({ url: structuredUrl(trimmedCity), kind: "structured(userCity)" });
    candidates.push({ url: structuredUrl(undefined), kind: "structured(noCity)" });

    const q = encodeURIComponent(`${trimmedAddr}, ${trimmedCity}, ${trimmedState} ${trimmedZip}, USA`);
    candidates.push({ url: `${base}?q=${q}${common}`, kind: "freeform" });

    setAddrBusy(true);
    try {
      let best: any = null;
      let bestKind = "";
      for (const c of candidates) {
        try {
          const res = await fetch(c.url, { headers: ua });
          const arr = await res.json();
          if (Array.isArray(arr) && arr[0]) { best = arr[0]; bestKind = c.kind; break; }
        } catch {/* try next */ }
      }

      if (!best) { Alert.alert("Address", "Could not validate this address."); return; }

      const a = best.address || {};
      const outZip = (a.postcode || "").replace(/\D/g, "").slice(0, 5);
      const streetPieces = [a.road, a.pedestrian, a.footway, a.cycleway].filter(Boolean) as string[];
      const outStreet = streetPieces[0] || "";
      const zipOk = outZip === trimmedZip;
      const streetOk =
        outStreet &&
        road.toLowerCase().includes(outStreet.toLowerCase().replace(/\s+/g, " ").trim().split(" ")[0]);

      const applyNorm = (full: any, silent = false) => {
        const addr = full?.address || {};
        const normLine = [
          addr.house_number,
          addr.road || addr.pedestrian || addr.footway || addr.cycleway,
          addr.unit,
        ].filter(Boolean).join(" ").replace(/\s+/g, " ").trim();

        setAddressLine(normLine || addressLine);

        const normCity = addr.city || addr.town || addr.village || addr.municipality || addr.hamlet || city;
        setCity(normCity);

        const normState =
          (addr.state_code && addr.state_code.toUpperCase()) ||
          (addr.state ? addr.state.substring(0, 2).toUpperCase() : stateCode);
        setStateCode(normState);

        if (addr.postcode) setZipcode(String(addr.postcode).replace(/\D/g, "").slice(0, 5));

        setLat(full?.lat ? String(full.lat) : "");
        setLon(full?.lon ? String(full.lon) : "");

        const validatedSig = sigOf(
          normLine || addressLine,
          normCity,
          normState,
          addr.postcode ? String(addr.postcode).replace(/\D/g, "").slice(0, 5) : zipcode
        );
        setAddrSig(validatedSig);
        setAddrValidated(true);

        if (!silent) Alert.alert("Address", "Address fields updated with a normalized match.");
      };

      if (!zipOk || !streetOk) {
        Alert.alert(
          "Address Check",
          "We found a similar address, but it doesn't fully match your ZIP or street. Use the found address?",
          [{ text: "Cancel" }, { text: "Use Found", onPress: () => applyNorm(best) }]
        );
        return;
      }

      const foundCity = a.city || a.town || a.village || a.municipality || a.hamlet || "";
      const foundState = (a.state_code || (a.state ? a.state.substring(0, 2) : "") || "").toUpperCase();

      if (foundCity && foundCity.toLowerCase() !== trimmedCity.toLowerCase()) {
        Alert.alert(
          "Use Canonical City?",
          `This address is recognized as "${foundCity}, ${foundState}". Do you want to update your city to this?`,
          [{ text: "Keep Mine" }, { text: "Use Found", onPress: () => applyNorm(best) }]
        );
      } else {
        applyNorm(best, /*silent=*/true);
        Alert.alert("Address", `Address validated (${bestKind}).`);
      }
    } catch (e: any) {
      Alert.alert("Address", e.message || "Validation failed.");
    } finally {
      setAddrBusy(false);
    }
  };

  // ---------- SUBMIT ----------
  const submit = async () => {
    const err = validate();
    if (err) { Alert.alert("Fix form", err); return; }

    try {
      setBusy(true);

      // shrink + check new images
      const checked = await shrinkAndCheckImages(images);
      if (!checked.ok) {
        Alert.alert("Images too large", checked.msg || "One or more images exceed limits after resizing.");
        setBusy(false);
        return;
      }
      const uploadFiles = checked.files!; // shrunk new images

      const fd = new FormData();

      // Basics
      fd.append("title", title);
      fd.append("category", category);

      // Address
      fd.append("addressline1", addressLine.trim());
      fd.append("city", city.trim());
      fd.append("state", stateCode.trim().toUpperCase());
      fd.append("zipcode", zipcode.trim());
      // Geolocation (from validation)
      if (lat && lon) {
        fd.append("latitude", lat);
        fd.append("longitude", lon);
      }

      // Description
      const html = description.trim().startsWith("<") ? description : `<p>${description}</p>`;
      fd.append("description", html);

      // Dimensions
      fd.append("length", String(num(dims.length)));
      fd.append("width", String(num(dims.width)));
      fd.append("height", String(num(dims.height)));
      fd.append("dimensions", `${num(dims.length)}x${num(dims.width)}x${num(dims.height)} ft`);

      // Rental
      fd.append("rentalType", rentalType);
      const rateToSend = rentalType === "Daily" ? num(rateDaily) : num(rateMonthly);
      fd.append("rate", String(rateToSend));
      fd.append("dailyRate", rateDaily ? String(num(rateDaily)) : "");
      fd.append("monthlyRate", rateMonthly ? String(num(rateMonthly)) : "");

      if (agree) fd.append("agree", "on");
      if (disclaimerAgreed) fd.append("disclaimerAgreed", "on");

      // NEW files (shrunk)
      let i = 0;
      for (const f of uploadFiles) {
        fd.append(`file${i}`, f as any);
        i++;
      }
      fd.append("fileId", String(i));

      // Deleted existing images → same name you already use
      if (deletions.length) fd.append("imageDelList", deletions.join(";") + ";");

      // Create vs Update
      const url = existingId ? POST_UPDATE_URL : POST_CREATE_URL;
      if (existingId) fd.append("listingId", existingId);

      // CSRF
      const csrf = csrfRef.current;
      if (!csrf?.token) {
        Alert.alert("CSRF", "No CSRF token received yet from the page.");
        setBusy(false);
        return;
      }
      // Include param too
      fd.append(csrf.param, csrf.token);

      // Also send cookies captured from WebView (XSRF-TOKEN + session)
      const cookieHeader =
        cookieRef?.current && cookieRef.current.length > 0 ? { Cookie: cookieRef.current } : {};

      const headers: Record<string, string> = {
        "X-CSRF-TOKEN": csrf.token,
        "X-XSRF-TOKEN": csrf.token,
        ...cookieHeader,
      };

      const resp = await fetch(`${url}?type=${existingId ? "modify" : "add"}`, {
        method: "POST",
        body: fd,
        headers,
        credentials: "include",
      });

      const text = await resp.text();
      if (!resp.ok) throw new Error(text || `HTTP ${resp.status}`);

      if (text.trim() === "success") {
        Alert.alert("Success", existingId ? "Listing updated" : "Listing submitted", [{
          text: "OK", onPress: () => {
            onClose?.();
            rootWebViewRef?.current?.injectJavaScript(`location.href = '/secure/myitemlist.htm'; true;`);
          }
        }]);
      } else {
        Alert.alert("Server", text);
      }
    } catch (e: any) {
      Alert.alert("Save failed", e.message || "Unknown error");
    } finally {
      setBusy(false);
    }
  };

  const submitDisabled = busy || !disclaimerAgreed || !addrValidated;

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="fullScreen" onRequestClose={handleClose}>
      <View style={{ flex: 1, backgroundColor: "#fff" }}>
        <StatusBar translucent={false} barStyle="dark-content" backgroundColor="#fff" />

        <View style={[
          styles.headerBar,
          { paddingTop: insets.top + 8, paddingBottom: 10, minHeight: 52 + insets.top, backgroundColor: "#fff" },
        ]}>
          <Text style={styles.headerTitle}>{existingId ? "Modify Listing" : "Post Listing"}</Text>
          <TouchableOpacity onPress={handleClose} style={styles.closeBtn} hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}>
            <Text style={styles.closeTxt}>Close</Text>
          </TouchableOpacity>
        </View>

        <ScrollView contentContainerStyle={{ padding: 16 }}>
          {/* Title */}
          <Text style={styles.label}>Title</Text>
          <TextInput
            value={title}
            onChangeText={setTitle}
            placeholder="Garage space title"
            placeholderTextColor={placeholderTextColor}
            style={styles.input}
          />

          {/* Description (rich text / HTML) */}
          <Text style={styles.label}>Description</Text>
          <View
            style={{
              borderWidth: 1,
              borderColor: "#ddd",
              borderRadius: 8,
              overflow: "hidden",
              marginBottom: 12,
              height: 240,
              backgroundColor: "white",
              alignItems: "stretch",
              justifyContent: "center",
            }}
          >
            {!descLoaded ? (
              <ActivityIndicator style={{ alignSelf: "center" }} />
            ) : (
              <>
                <QuillEditor
                  key={quillKey}
                  ref={quillRef}
                  initialHtml={description || ""} // now guaranteed correct at mount time
                  quill={{ theme: "snow", modules: { toolbar: false }, placeholder: "Describe your space…" }}
                  style={{ flex: 1 }}
                  theme={{ background: "white", color: "#111", placeholder: "#999" }}
                  onHtmlChange={(e: { html: string }) => setDescription(e.html)}
                />
                <QuillToolbar editor={quillRef} options="full" theme="light" />
              </>
            )}
          </View>

          {/* Category */}
          <Text style={styles.label}>Category</Text>
          <View style={{ flexDirection: "row", marginBottom: 12 }}>
            {(["Garage", "Apartment", "Backyard"] as const).map((opt) => (
              <TouchableOpacity key={opt} onPress={() => setCategory(opt)}
                style={{ flexDirection: "row", alignItems: "center", marginRight: 16 }}>
                <View style={styles.radioOuter}>{category === opt && <View style={styles.radioInner} />}</View>
                <Text>{opt}</Text>
              </TouchableOpacity>
            ))}
          </View>

          {/* Address */}
          <Text style={styles.label}>Address</Text>
          <TextInput
            value={addressLine}
            onChangeText={setAddressLine}
            placeholder="Address (e.g., 123 Main St Apt 2B)"
            placeholderTextColor={placeholderTextColor}
            style={styles.input}
            autoCapitalize="words"
          />
          <View style={styles.addrRow}>
            <TextInput
              value={city}
              onChangeText={setCity}
              placeholder="City"
              placeholderTextColor={placeholderTextColor}
              style={[styles.input, styles.addrCity]}
              autoCapitalize="words"
            />
            <TextInput
              value={stateCode}
              onChangeText={(t) => setStateCode(t.replace(/[^A-Za-z]/g, "").toUpperCase().slice(0, 2))}
              placeholder="ST"
              placeholderTextColor={placeholderTextColor}
              style={[styles.input, styles.addrState]}
              autoCapitalize="characters"
              maxLength={2}
            />
            <TextInput
              value={zipcode}
              onChangeText={(t) => setZipcode(t.replace(/\D/g, "").slice(0, 5))}
              placeholder="ZIP"
              placeholderTextColor={placeholderTextColor}
              style={[styles.input, styles.addrZip]}
              keyboardType="number-pad"
              maxLength={5}
            />
          </View>
          <View style={{ flexDirection: "row", gap: 10, marginBottom: 12 }}>
            <TouchableOpacity onPress={validateAddress} style={[styles.outlineBtn, addrValidated && { borderColor: "#16a34a" }]} disabled={addrBusy}>
              {addrBusy ? (
                <ActivityIndicator />
              ) : (
                <Text style={[styles.outlineBtnTxt, addrValidated && { color: "#16a34a" }]}>
                  {addrValidated ? "Address Validated ✓" : "Validate Address"}
                </Text>
              )}
            </TouchableOpacity>

          </View>

          {/* Dimensions */}
          <Text style={styles.label}>Dimensions (ft)</Text>
          <View style={styles.dimRow}>
            <View style={styles.dimBox}><Text style={styles.dimLabel}>L</Text>
              <TextInput
                value={dims.length}
                onChangeText={(v) => setDim("length", v)}
                keyboardType="decimal-pad"
                placeholder="0"
                placeholderTextColor={placeholderTextColor}
                style={styles.dimInput}
              />
            </View>
            <Text style={styles.dimX}>-</Text>
            <View style={styles.dimBox}><Text style={styles.dimLabel}>W</Text>
              <TextInput
                value={dims.width}
                onChangeText={(v) => setDim("width", v)}
                keyboardType="decimal-pad"
                placeholder="0"
                placeholderTextColor={placeholderTextColor}
                style={styles.dimInput}
              />
            </View>
            <Text style={styles.dimX}>-</Text>
            <View style={styles.dimBox}><Text style={styles.dimLabel}>H</Text>
              <TextInput
                value={dims.height}
                onChangeText={(v) => setDim("height", v)}
                keyboardType="decimal-pad"
                placeholder="0"
                placeholderTextColor={placeholderTextColor}
                style={styles.dimInput}
              />
            </View>
            <Text style={styles.dimUnit}>ft</Text>
          </View>

          {/* Rental */}
          <Text style={styles.label}>Rental Type</Text>
          <View style={styles.chipRow}>
            {(["Daily", "Monthly"] as const).map((opt) => (
              <TouchableOpacity key={opt} onPress={() => setRentalType(opt)} style={[styles.chip, rentalType === opt && styles.chipActive]}>
                <Text style={[styles.chipTxt, rentalType === opt && styles.chipTxtActive]}>{opt}</Text>
              </TouchableOpacity>
            ))}
          </View>
          {rentalType === "Daily" ? (
            <>
              <Text style={styles.label}>Daily Rate</Text>
              <TextInput
                value={rateDaily}
                onChangeText={setRateDaily}
                keyboardType="decimal-pad"
                placeholder="e.g. 25"
                placeholderTextColor={placeholderTextColor}
                style={styles.input}
              />
            </>
          ) : (
            <>
              <Text style={styles.label}>Monthly Rate</Text>
              <TextInput
                value={rateMonthly}
                onChangeText={setRateMonthly}
                keyboardType="decimal-pad"
                placeholder="e.g. 300"
                placeholderTextColor={placeholderTextColor}
                style={styles.input}
              />
            </>
          )}

          {/* Existing Photos (from server) */}
          {existingImages.length > 0 && (
            <>
              <Text style={styles.label}>Existing Photos</Text>
              <View style={{ flexDirection: "row", gap: 8, flexWrap: "wrap", marginBottom: 8 }}>
                {existingImages.map((img) => (
                  <View key={img.key} style={{ position: "relative" }}>
                    <Image source={{ uri: img.url }} style={{ width: 80, height: 80, borderRadius: 6 }} />
                    <TouchableOpacity onPress={() => removeExistingImage(img.key)}
                      style={{ position: "absolute", top: -6, right: -6, backgroundColor: "#ef4444", paddingHorizontal: 6, borderRadius: 10 }}>
                      <Text style={{ color: "#fff", fontWeight: "700" }}>—</Text>
                    </TouchableOpacity>
                  </View>
                ))}
              </View>
            </>
          )}

          {/* New Photos */}
          <Text style={styles.label}>Add New Photos (max 5)</Text>
          <View style={{ flexDirection: "row", gap: 8, flexWrap: "wrap", marginBottom: 8 }}>
            {images.map((a, idx) => (
              <View key={idx} style={{ position: "relative" }}>
                <Image source={{ uri: a.uri }} style={{ width: 80, height: 80, borderRadius: 6 }} />
                <TouchableOpacity onPress={() => removeImageAt(idx)}
                  style={{ position: "absolute", top: -6, right: -6, backgroundColor: "#ef4444", paddingHorizontal: 6, borderRadius: 10 }}>
                  <Text style={{ color: "#fff", fontWeight: "700" }}>—</Text>
                </TouchableOpacity>
              </View>
            ))}
          </View>
          <View style={{ flexDirection: "row", gap: 10, marginBottom: 16 }}>
            <TouchableOpacity onPress={takePhoto} style={styles.smallBtn}><Text style={styles.smallBtnTxt}>Take Photo</Text></TouchableOpacity>
            <TouchableOpacity onPress={pickPhoto} style={styles.smallBtn}><Text style={styles.smallBtnTxt}>Pick Photo</Text></TouchableOpacity>
          </View>

          {/* Disclaimer */}
          <View style={styles.disclaimerCard}>
            <View style={styles.disclaimerContent}>
              {[
                "Airbik does not hold any liability for the product you are renting.",
                "The Lister should have his own rental agreement policies with the Renter.",
                "Airbik is just acting as facilitator to bring together Listers and Renters.",
              ].map((line, idx) => (
                <View key={idx} style={styles.bulletRow}>
                  <View style={styles.bulletDot} />
                  <Text style={styles.bulletText}>{line}</Text>
                </View>
              ))}
            </View>
          </View>

          <TouchableOpacity onPress={() => setDisclaimerAgreed(v => !v)} style={styles.checkRow} accessibilityRole="checkbox" accessibilityState={{ checked: disclaimerAgreed }}>
            <View style={[styles.checkbox, disclaimerAgreed && styles.checkboxChecked]}>
              {disclaimerAgreed && <Text style={styles.checkboxTick}>{'\u2713'}</Text>}
            </View>
            <Text style={styles.checkLabel}>I agree to the above disclaimer</Text>
          </TouchableOpacity>

          <TouchableOpacity disabled={submitDisabled} onPress={submit}
            style={[styles.submitBtn, submitDisabled && { opacity: 0.5 }]}>
            {busy ? <ActivityIndicator color="#fff" /> : <Text style={styles.submitTxt}>{existingId ? "Update" : "Submit"}</Text>}
          </TouchableOpacity>

          <View style={{ height: 24 }} />
        </ScrollView>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  headerBar: {
    paddingHorizontal: 12, flexDirection: "row", alignItems: "center", justifyContent: "space-between",
    borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: "#ddd"
  },
  headerTitle: { fontSize: 16, fontWeight: "600" },
  closeBtn: { paddingVertical: 6, paddingHorizontal: 10, borderRadius: 6, backgroundColor: "#ef4444" },
  closeTxt: { color: "#fff", fontWeight: "600" },

  label: { fontSize: 14, fontWeight: "600", marginTop: 10, marginBottom: 6 },
  input: { borderWidth: 1, borderColor: "#ccc", borderRadius: 8, paddingHorizontal: 10, paddingVertical: 10, marginBottom: 12 },

  addrRow: { flexDirection: "row", gap: 8, marginBottom: 12 },
  addrCity: { flex: 1, marginBottom: 0 },
  addrState: { width: 70, marginBottom: 0, textAlignVertical: "center" },
  addrZip: { width: 90, marginBottom: 0 },

  outlineBtn: { borderWidth: 1, borderColor: "#ef4444", borderRadius: 8, paddingVertical: 10, paddingHorizontal: 12, alignItems: "center", justifyContent: "center" },
  outlineBtnTxt: { color: "#ef4444", fontWeight: "700" },

  radioOuter: { width: 20, height: 20, borderRadius: 10, borderWidth: 2, borderColor: "#ef4444", alignItems: "center", justifyContent: "center", marginRight: 6 },
  radioInner: { width: 10, height: 10, borderRadius: 5, backgroundColor: "#ef4444" },

  dimRow: { flexDirection: "row", alignItems: "center", marginBottom: 12, justifyContent: "flex-start" },
  dimBox: { width: 70, borderWidth: 1, borderColor: "#ccc", borderRadius: 8, paddingHorizontal: 8, paddingVertical: 6, flexDirection: "row", alignItems: "center" },
  dimLabel: { fontWeight: "700", marginRight: 6 },
  dimInput: { flex: 1, padding: 0 },
  dimX: { marginHorizontal: 8, fontSize: 18, opacity: 0.6 },
  dimUnit: { marginLeft: 8, color: "#555" },

  chipRow: { flexDirection: "row", gap: 8, marginBottom: 12 },
  chip: { borderWidth: 1, borderColor: "#ef4444", borderRadius: 999, paddingVertical: 8, paddingHorizontal: 14 },
  chipActive: { backgroundColor: "#ef4444" },
  chipTxt: { color: "#ef4444", fontWeight: "700" },
  chipTxtActive: { color: "#fff" },

  smallBtn: { backgroundColor: "#ef4444", paddingHorizontal: 12, paddingVertical: 10, borderRadius: 8, alignItems: "center", justifyContent: "center" },
  smallBtnTxt: { color: "#fff", fontWeight: "700" },
  submitBtn: { marginTop: 6, backgroundColor: "#ef4444", paddingVertical: 14, borderRadius: 10, alignItems: "center" },
  submitTxt: { color: "#fff", fontSize: 16, fontWeight: "700" },

  disclaimerCard: {
    flexDirection: "row", borderRadius: 10, overflow: "hidden", backgroundColor: "#d7e8cd",
    borderWidth: 1, borderColor: "#c9dbbf", marginBottom: 12
  },
  disclaimerContent: { flex: 1, paddingVertical: 12, paddingHorizontal: 14 },
  bulletRow: { flexDirection: "row", alignItems: "flex-start", marginBottom: 8 },
  bulletDot: { width: 6, height: 6, borderRadius: 1, backgroundColor: "#335c38", marginTop: 8, marginRight: 10 },
  bulletText: { flex: 1, color: "#244b2d", fontSize: 16, lineHeight: 24 },

  checkRow: { flexDirection: "row", alignItems: "center", marginBottom: 16 },
  checkbox: {
    width: 22, height: 22, borderRadius: 6, borderWidth: 2, borderColor: "#ef4444",
    alignItems: "center", justifyContent: "center", marginRight: 8
  },
  checkboxChecked: { backgroundColor: "#ef4444" },
  checkboxTick: { color: "#fff", fontWeight: "800", lineHeight: 18 },
  checkLabel: { color: "#111827", fontWeight: "600" },
});
