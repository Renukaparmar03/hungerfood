// Port of components/OrderRingPicker.jsx: listen to the admin's rings and pick the one that plays
// for a new order (GET/PUT .../order-ring).
import { createAudioPlayer } from "expo-audio";
import { Pause, Play } from "lucide-react-native";
import { useEffect, useRef, useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, View } from "react-native";
import { getOrderRing, selectOrderRing } from "../../api/notifications";
import { syncCustomRing } from "../../lib/ring";
import { tw } from "../../theme/tokens";
import { resolveMediaUrl } from "../ui/AppImage";
import { Text, toast } from "../ui";

export default function OrderRingPicker() {
  const [data, setData] = useState(null);
  const [saving, setSaving] = useState(null);
  const [playing, setPlaying] = useState(null);
  const playerRef = useRef(null);

  const stop = () => {
    playerRef.current?.remove();
    playerRef.current = null;
    setPlaying(null);
  };

  useEffect(() => {
    let alive = true;
    getOrderRing()
      .then((res) => alive && setData(res?.data || { rings: [], selectedId: "" }))
      .catch(() => alive && setData({ rings: [], selectedId: "" }));
    return () => {
      alive = false;
      playerRef.current?.remove();
      playerRef.current = null;
    };
  }, []);

  const preview = (ring) => {
    if (playing === ring.id) return stop();
    stop();
    try {
      const player = createAudioPlayer({ uri: resolveMediaUrl(ring.url) });
      player.addListener("playbackStatusUpdate", (status) => {
        if (status?.didJustFinish) stop();
      });
      player.play();
      playerRef.current = player;
      setPlaying(ring.id);
    } catch {
      toast.error("Could not play this sound");
    }
  };

  const choose = async (ringId) => {
    if (saving !== null || ringId === data.selectedId) return;
    setSaving(ringId);
    try {
      const res = await selectOrderRing(ringId);
      setData(res?.data || data);
      await syncCustomRing();
      toast.success("Order ring updated");
    } catch (err) {
      toast.error(err?.message || "Failed to update the ring");
    } finally {
      setSaving(null);
    }
  };

  const options = [{ id: "", fileName: "Default ring" }, ...(data?.rings || [])];

  return (
    <View style={styles.card}>
      <Text style={styles.title}>New order ring</Text>
      <Text style={styles.hint}>Choose the sound that plays for a new order.</Text>
      {!data ? (
        <ActivityIndicator style={styles.loader} color={tw.gray700} />
      ) : (
        options.map((ring) => (
          <View key={ring.id || "default"} style={styles.row}>
            <Pressable
              onPress={() => choose(ring.id)}
              disabled={saving !== null}
              style={styles.choice}
              accessibilityRole="radio"
              accessibilityState={{ checked: data.selectedId === ring.id }}
            >
              <View style={styles.radio}>{data.selectedId === ring.id ? <View style={styles.dot} /> : null}</View>
              <Text style={styles.name} numberOfLines={1}>
                {ring.fileName || "Ring"}
              </Text>
              {saving === ring.id ? <ActivityIndicator size="small" color={tw.gray700} /> : null}
            </Pressable>
            {ring.url ? (
              <Pressable onPress={() => preview(ring)} style={styles.play} accessibilityLabel={playing === ring.id ? "Stop" : "Play"}>
                {playing === ring.id ? <Pause size={14} color={tw.gray700} /> : <Play size={14} color={tw.gray700} />}
              </Pressable>
            ) : null}
          </View>
        ))
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: "#ffffff", borderRadius: 12, borderWidth: 1, borderColor: "#e5e7eb", padding: 16, marginVertical: 8 },
  title: { fontSize: 14, fontWeight: "700", color: "#111827" },
  hint: { fontSize: 12, color: "#6b7280", marginTop: 2, marginBottom: 6 },
  loader: { marginTop: 8, alignSelf: "flex-start" },
  row: { flexDirection: "row", alignItems: "center", gap: 10 },
  choice: { flex: 1, flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 8 },
  radio: { width: 18, height: 18, borderRadius: 9, borderWidth: 2, borderColor: tw.gray700, alignItems: "center", justifyContent: "center" },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: tw.gray700 },
  name: { flex: 1, fontSize: 13, color: "#1f2937" },
  play: { width: 32, height: 32, borderRadius: 16, borderWidth: 1, borderColor: "#e5e7eb", alignItems: "center", justifyContent: "center" },
});
