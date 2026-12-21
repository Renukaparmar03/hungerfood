// Slide-to-confirm control from TakeawayOrderDetails.jsx / TakeawayNavigationMap.jsx ("Slide: I'm
// Reached"). Dragging the thumb past 80% calls onConfirm().
import { ChevronRight } from "lucide-react-native";
import { useRef, useState } from "react";
import { Animated, PanResponder, StyleSheet, View } from "react-native";
import useLatest from "../../hooks/useLatest";
import { useTheme } from "../../theme/ThemeContext";
import Text from "../ui/Text";

const THUMB = 48;

export default function ReachedSlider({ busy = false, label, onConfirm, variant = "card" }) {
  const { colors, isDark } = useTheme();
  const [maxOffset, setMaxOffset] = useState(200);
  const [x] = useState(() => new Animated.Value(0));
  const start = useRef(0);
  const current = useRef(0);
  const latestRef = useLatest({ busy, maxOffset, onConfirm });

  // The handlers read latestRef only during a gesture, never while rendering.
  // eslint-disable-next-line react-hooks/refs
  const [responder] = useState(() =>
    PanResponder.create({
      onStartShouldSetPanResponder: () => !latestRef.current.busy,
      onMoveShouldSetPanResponder: () => !latestRef.current.busy,
      onPanResponderGrant: () => {
        start.current = current.current;
      },
      onPanResponderMove: (_, g) => {
        const next = Math.max(0, Math.min(latestRef.current.maxOffset, start.current + g.dx));
        current.current = next;
        x.setValue(next);
      },
      onPanResponderRelease: () => {
        const { maxOffset: max, onConfirm: confirm } = latestRef.current;
        if (current.current >= max * 0.8) {
          current.current = max;
          Animated.timing(x, { toValue: max, duration: 120, useNativeDriver: false }).start();
          confirm?.();
        } else {
          current.current = 0;
          Animated.spring(x, { toValue: 0, useNativeDriver: false }).start();
        }
      },
      onPanResponderTerminate: () => {
        current.current = 0;
        Animated.spring(x, { toValue: 0, useNativeDriver: false }).start();
      },
    }),
  );

  const fillWidth = x.interpolate({ inputRange: [0, Math.max(1, maxOffset)], outputRange: [THUMB + 4, maxOffset + THUMB + 4], extrapolate: "clamp" });
  const labelOpacity = x.interpolate({ inputRange: [0, Math.max(1, maxOffset) / 1.4], outputRange: [1, 0], extrapolate: "clamp" });
  const text = busy ? "Unlocking OTP…" : label || "Slide: I'm Reached";

  return (
    <View
      onLayout={(e) => setMaxOffset(Math.max(80, e.nativeEvent.layout.width - THUMB - 8))}
      style={[
        styles.track,
        variant === "map"
          ? { borderColor: "rgba(126,56,102,0.25)", backgroundColor: "rgba(126,56,102,0.06)" }
          : { borderColor: `${colors.primary}40`, backgroundColor: `${colors.primary}${isDark ? "26" : "14"}` },
      ]}
    >
      <Animated.View pointerEvents="none" style={[styles.fill, { width: fillWidth, backgroundColor: `${colors.primary}26` }]} />
      <Animated.View pointerEvents="none" style={[styles.labelWrap, { opacity: labelOpacity }]}>
        <Text numberOfLines={1} style={[styles.label, { color: variant === "map" ? "#1f2937" : isDark ? "#ffffff" : "#1e2939" }]}>
          {text}
        </Text>
      </Animated.View>
      <Animated.View
        {...responder.panHandlers}
        accessibilityRole="adjustable"
        accessibilityLabel="Slide to confirm you reached the restaurant"
        style={[styles.thumb, { backgroundColor: colors.primary, transform: [{ translateX: x }] }]}
      >
        <ChevronRight size={24} color="#ffffff" strokeWidth={3} />
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  track: { height: 56, width: "100%", overflow: "hidden", borderRadius: 999, borderWidth: 2, padding: 2, justifyContent: "center" },
  fill: { position: "absolute", top: 0, bottom: 0, left: 0, borderRadius: 999 },
  labelWrap: { ...StyleSheet.absoluteFill, alignItems: "center", justifyContent: "center", paddingLeft: 40, paddingRight: 16 },
  label: { fontSize: 13, fontWeight: "800", letterSpacing: 0.3 },
  thumb: {
    height: THUMB,
    width: THUMB,
    borderRadius: THUMB / 2,
    alignItems: "center",
    justifyContent: "center",
    boxShadow: "0px 10px 15px -3px rgba(0,0,0,0.2)",
  },
});
