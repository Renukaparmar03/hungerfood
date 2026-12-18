// Port of DeliveryV2/components/RescueHoldCard.jsx. Food Rescue card for a rider holding food from an
// order the customer cancelled after pickup:
//   offering — keep the food safe; nearby users are being offered it
//   claimed  — a buyer is paying; when paid, the buyer's order becomes this rider's trip
//   to_hub   — nobody bought it; navigate to the hub and upload a drop photo
import { Camera, ChevronDown, ChevronUp, Clock, Leaf, Navigation, Phone, Store } from "lucide-react-native";
import { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, AppState, Linking, Pressable, StyleSheet, View } from "react-native";
import { confirmRescueHubDrop, getActiveRescues } from "../../api/orders";
import { uploadMedia } from "../../api/upload";
import Text from "../ui/Text";
import { toast } from "../ui/Toast";
import { pickImage } from "../profile/common";

const POLL_MS = 10000;

function countdown(until, now) {
  if (!until) return "";
  const ms = new Date(until).getTime() - now;
  if (ms <= 0) return "0:00";
  const m = Math.floor(ms / 60000);
  const s = Math.floor((ms % 60000) / 1000);
  return `${m}:${String(s).padStart(2, "0")}`;
}

export default function RescueHoldCard({ enabled = true, onSold, style }) {
  const [rescues, setRescues] = useState([]);
  const [now, setNow] = useState(Date.now());
  const [busyId, setBusyId] = useState("");
  const [collapsed, setCollapsed] = useState(false);
  const knownRef = useRef(new Map());

  const load = useCallback(async () => {
    try {
      const res = await getActiveRescues();
      const list = res?.data?.rescues || [];
      const ids = new Set(list.map((r) => r.id));
      let left = false;
      knownRef.current.forEach((status, id) => {
        if (!ids.has(id)) {
          left = true;
          if (status === "claimed") toast.success("Rescued food sold! Deliver it to the new customer.");
        }
      });
      knownRef.current = new Map(list.map((r) => [r.id, r.status]));
      setRescues(list);
      if (left) onSold?.();
    } catch {
      /* keep the last state; the next poll retries */
    }
  }, [onSold]);

  useEffect(() => {
    if (!enabled) return undefined;
    load();
    const poll = setInterval(load, POLL_MS);
    const sub = AppState.addEventListener("change", (s) => {
      if (s === "active") load();
    });
    return () => {
      clearInterval(poll);
      sub.remove();
    };
  }, [enabled, load]);

  useEffect(() => {
    if (rescues.length === 0) return undefined;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [rescues.length]);

  const dropAtHub = async (rescue) => {
    const picked = await pickImage("camera", "rescue-hub-drop");
    if (!picked) return;
    if (picked.error) {
      toast.error(picked.error);
      return;
    }
    setBusyId(rescue.id);
    try {
      const up = await uploadMedia(picked.file, { folder: "food/delivery/rescue-hub-drop" });
      const url = up?.data?.url || up?.url || "";
      if (!url) throw new Error("Photo upload failed");
      await confirmRescueHubDrop(rescue.id, url);
      toast.success("Dropped at hub. Thank you!");
    } catch (err) {
      toast.error(err?.data?.message || err?.message || "Could not confirm hub drop");
    } finally {
      setBusyId("");
      load();
    }
  };

  const navigateToHub = (hub) => {
    if (hub?.lat == null || hub?.lng == null) return;
    Linking.openURL(`https://www.google.com/maps/dir/?api=1&destination=${hub.lat},${hub.lng}&travelmode=driving`).catch(() => {});
  };

  if (!enabled || rescues.length === 0) return null;

  return (
    <View style={[{ gap: 8 }, style]}>
      {rescues.map((r) => (
        <View key={r.id} style={styles.card}>
          <Pressable onPress={() => setCollapsed((v) => !v)} style={styles.head}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 6, flex: 1 }}>
              <Leaf size={16} color="#15803d" />
              <Text style={{ fontSize: 14, fontWeight: "800", color: "#15803d" }}>Food Rescue · #{r.originalOrderCode}</Text>
            </View>
            {collapsed ? <ChevronDown size={16} color="#99a1af" /> : <ChevronUp size={16} color="#99a1af" />}
          </Pressable>

          {r.status === "offering" ? (
            <Text style={styles.body}>
              Customer cancelled. <Text style={{ fontWeight: "800" }}>Keep the food safe</Text> — we are offering it to nearby users
              {r.offer?.radiusKm ? ` (${r.offer.radiusKm} km, step ${r.offer.tier}/${r.offer.tiers})` : ""}.
            </Text>
          ) : null}
          {r.status === "offering" && r.offer?.endsAt ? (
            <View style={{ flexDirection: "row", alignItems: "center", gap: 4, marginTop: 2 }}>
              <Clock size={12} color="#6a7282" />
              <Text style={{ fontSize: 12, color: "#6a7282" }}>{countdown(r.offer.endsAt, now)}</Text>
            </View>
          ) : null}
          {r.status === "claimed" ? (
            <Text style={[styles.body, { color: "#b45309" }]}>
              A buyer is paying now ({countdown(r.paymentExpiresAt, now)}). Stay where you are — the delivery will appear as your trip.
            </Text>
          ) : null}
          {r.status === "to_hub" ? (
            <Text style={[styles.body, { color: "#7e22ce" }]}>
              No buyer nearby. Please take the food to the hub{r.hub?.configured ? "" : " (hub details coming from support)"}.
            </Text>
          ) : null}

          {!collapsed ? (
            <>
              <View style={{ marginTop: 6 }}>
                {(r.items || []).map((i, idx) => (
                  <Text key={idx} style={{ fontSize: 12, color: "#4a5565" }}>
                    {i.quantity} × {i.name}{i.variantName ? ` (${i.variantName})` : ""}
                  </Text>
                ))}
              </View>
              <Text style={{ fontSize: 12, color: "#6a7282", marginTop: 4 }}>
                {r.restaurantName}
                {r.earnings?.cancelPay ? ` · Trip pay ₹${r.earnings.cancelPay} credited` : ""}
                {r.status === "to_hub" && r.earnings?.hubDropPay ? ` · +₹${r.earnings.hubDropPay} on hub drop` : ""}
              </Text>

              {r.status === "to_hub" ? (
                <View style={{ gap: 8, marginTop: 10 }}>
                  {r.hub?.configured ? (
                    <View style={styles.hubBox}>
                      <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
                        <Store size={12} color="#581c87" />
                        <Text style={{ fontSize: 12, fontWeight: "700", color: "#581c87" }}>{r.hub.name || "Food Rescue Hub"}</Text>
                      </View>
                      {r.hub.address ? <Text style={{ fontSize: 12, color: "#581c87" }}>{r.hub.address}</Text> : null}
                      {r.hub.phone ? (
                        <Pressable onPress={() => Linking.openURL(`tel:${r.hub.phone}`).catch(() => {})} style={{ flexDirection: "row", gap: 4, alignItems: "center" }}>
                          <Phone size={12} color="#581c87" />
                          <Text style={{ fontSize: 12, fontWeight: "600", color: "#581c87" }}>{r.hub.phone}</Text>
                        </Pressable>
                      ) : null}
                    </View>
                  ) : null}
                  <View style={{ flexDirection: "row", gap: 8 }}>
                    {r.hub?.configured ? (
                      <Pressable onPress={() => navigateToHub(r.hub)} style={[styles.btn, styles.btnOutline]}>
                        <Navigation size={16} color="#7e22ce" />
                        <Text style={{ fontSize: 13, fontWeight: "700", color: "#7e22ce" }}>Navigate</Text>
                      </Pressable>
                    ) : null}
                    <Pressable
                      disabled={busyId === r.id}
                      onPress={() => dropAtHub(r)}
                      style={[styles.btn, { backgroundColor: "#9333ea", opacity: busyId === r.id ? 0.6 : 1 }]}
                    >
                      {busyId === r.id ? <ActivityIndicator size="small" color="#fff" /> : <Camera size={16} color="#fff" />}
                      <Text style={{ fontSize: 13, fontWeight: "700", color: "#fff" }}>Dropped at hub</Text>
                    </Pressable>
                  </View>
                </View>
              ) : null}
            </>
          ) : null}
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: 16,
    borderWidth: 1,
    borderColor: "#bbf7d0",
    backgroundColor: "#ffffff",
    padding: 14,
    shadowColor: "#000",
    shadowOpacity: 0.15,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
    elevation: 6,
  },
  head: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 4 },
  body: { fontSize: 13, color: "#364153", marginTop: 2 },
  hubBox: { borderRadius: 12, backgroundColor: "#faf5ff", padding: 10, gap: 2 },
  btn: { flex: 1, height: 42, borderRadius: 12, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6 },
  btnOutline: { borderWidth: 1, borderColor: "#d8b4fe", backgroundColor: "#fff" },
});
