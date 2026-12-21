// Port of components/user/takeaway/TakeawayUnavailableState.jsx: the storefront illustration and the
// pastel-wave "No Restaurant Available!" page. Plum/berry in light mode, orange in dark mode.
import { router } from "expo-router";
import { ArrowLeft, RefreshCw, Search } from "lucide-react-native";
import { Pressable, StyleSheet, View } from "react-native";
import Svg, { Circle, Ellipse, G, Line, Path, Rect } from "react-native-svg";
import { useTheme } from "../../theme/ThemeContext";
import { FadeInUp } from "../home/anim";
import { Screen } from "../ui";
import Text from "../ui/Text";

export function takeawayAccent(isDark) {
  return isDark
    ? { accent: "#F76208", accentText: "#fb923c", gradient: ["#F76208", "#ea580c"], shadow: "rgba(247,98,8,0.45)" }
    : { accent: "#c2185b", accentText: "#a31452", gradient: ["#c2185b", "#a31452"], shadow: "rgba(194,24,91,0.45)" };
}

export function TakeawayEmptyIllustration({ width = 240 }) {
  const { isDark } = useTheme();
  const c = isDark
    ? {
        cloud: "rgba(247,98,8,0.12)",
        ray: "#F76208",
        bush: "rgba(247,98,8,0.18)",
        body: "#261a14",
        shade: "rgba(247,98,8,0.15)",
        door: "#ea580c",
        doorInner: "rgba(251,146,60,0.3)",
        awning: "#332018",
        stripe: "#F76208",
        string: "#fb923c",
        sign: "#1a1a1a",
        cutlery: "#F76208",
        plinth: "#ea580c",
        ground: "#27272a",
      }
    : {
        cloud: "#f9dce9",
        ray: "#c83276",
        bush: "#f4cde0",
        body: "#fbe4ef",
        shade: "rgba(242,185,212,0.7)",
        door: "#d8508c",
        doorInner: "rgba(230,122,170,0.55)",
        awning: "#fce0ed",
        stripe: "#d84083",
        string: "#b01d63",
        sign: "#ffffff",
        cutlery: "#c2185b",
        plinth: "#d14d88",
        ground: "#f2c9db",
      };
  return (
    <FadeInUp>
      <Svg width={width} height={(width * 220) / 320} viewBox="0 0 320 220" fill="none">
        <Path
          d="M58 68c0-9 7.5-16.5 16.5-16.5 3.3 0 6.4 1 9 2.7C86.7 45 95.3 39 105.5 39c13.3 0 24 10.7 24 24 0 .7 0 1.4-.1 2.1 5.6 1.5 9.6 6.6 9.6 12.6 0 7.2-5.8 13-13 13H69c-6.1 0-11-4.9-11-11 0-4.9 3.2-9 7.6-10.4-.4-0.4-.6-.8-.6-1.3z"
          fill={c.cloud}
        />
        <Path
          d="M214 114c0-5.8 4.7-10.5 10.5-10.5 2 0 3.9.6 5.5 1.6 2.2-5.3 7.5-9.1 13.7-9.1 8.2 0 14.8 6.6 14.8 14.8 0 .5 0 1-.1 1.4 3.4 1 5.9 4.2 5.9 7.9 0 4.6-3.7 8.3-8.3 8.3h-35c-3.9 0-7-3.1-7-7 0-2.9 1.7-5.4 4.2-6.5-.2-.3-.2-.6-.2-.9z"
          fill={c.cloud}
        />
        <G stroke={c.ray} strokeWidth={4.5} strokeLinecap="round">
          <Line x1="226" y1="52" x2="233" y2="38" />
          <Line x1="238" y1="62" x2="251" y2="54" />
          <Line x1="242" y1="77" x2="256" y2="78" />
        </G>
        <Path d="M42 184c-2-12 4-23 15-26 3 7 4 14 2 21 3-11 10-20 20-23 6 10 6 22 2 28H42z" fill={c.bush} />
        <Path d="M238 184c-3-8-2-18 4-26 8 3 14 10 16 19 2-7 8-12 15-13 5 7 5 14 2 20h-37z" fill={c.bush} />
        <Rect x="82" y="108" width="156" height="76" rx="8" fill={c.body} />
        <Rect x="82" y="108" width="156" height="16" fill={c.shade} />
        <Rect x="104" y="134" width="36" height="50" rx="5" fill={c.door} />
        <Rect x="110" y="140" width="24" height="44" rx="3" fill={c.doorInner} />
        <Path d="M90 78h140c6 0 11 4 13 9l9 25H68l9-25c2-5 7-9 13-9z" fill={c.awning} />
        <Path d="M90 78h20l-9 34H68l9-25c2-5 7-9 13-9z" fill={c.stripe} />
        <Path d="M134 78h22l-4 34h-26l8-34z" fill={c.stripe} />
        <Path d="M178 78h22l8 34h-26l-4-34z" fill={c.stripe} />
        <Path d="M222 78h8c6 0 11 4 13 9l9 25h-21l-9-34z" fill={c.stripe} />
        {[81, 133, 187, 239].map((cx) => (
          <Circle key={`s${cx}`} cx={cx} cy="112" r="13" fill={c.stripe} />
        ))}
        {[107, 160, 213].map((cx) => (
          <Circle key={`a${cx}`} cx={cx} cy="112" r="13" fill={c.awning} />
        ))}
        <Path d="M167 136l17-12 17 12" stroke={c.string} strokeWidth={3} strokeLinecap="round" strokeLinejoin="round" />
        <G transform="rotate(-7 184 156)">
          <Rect x="156" y="136" width="56" height="42" rx="7" fill={c.sign} />
          <G stroke={c.cutlery} fill={c.cutlery}>
            <Line x1="173" y1="146" x2="195" y2="168" strokeWidth={3.2} strokeLinecap="round" />
            <Line x1="170" y1="149" x2="175" y2="144" strokeWidth={2.4} strokeLinecap="round" />
            <Line x1="173" y1="152" x2="178" y2="147" strokeWidth={2.4} strokeLinecap="round" />
            <Line x1="194" y1="148" x2="173" y2="168" strokeWidth={3.2} strokeLinecap="round" />
            <Ellipse cx="195" cy="147" rx="4.5" ry="6" transform="rotate(42 195 147)" stroke="none" />
          </G>
        </G>
        <Rect x="72" y="181" width="176" height="7" rx="3.5" fill={c.plinth} />
        <Line x1="40" y1="188" x2="280" y2="188" stroke={c.ground} strokeWidth={2} strokeLinecap="round" />
      </Svg>
    </FadeInUp>
  );
}

function Waves({ position }) {
  const { isDark } = useTheme();
  const a = isDark ? "rgba(247,98,8,0.10)" : "#fde8f1";
  const b = isDark ? "rgba(247,98,8,0.08)" : "rgba(250,212,229,0.72)";
  if (position === "top") {
    return (
      <Svg pointerEvents="none" style={[styles.wave, { top: 0, height: 176 }]} viewBox="0 0 1440 240" preserveAspectRatio="none">
        <Path d="M0,0 L1440,0 L1440,120 C1220,210 980,75 720,145 C460,215 210,120 0,185 Z" fill={a} />
        <Path d="M0,0 L1440,0 L1440,70 C1180,145 960,25 690,90 C420,155 180,70 0,130 Z" fill={b} />
      </Svg>
    );
  }
  return (
    <Svg pointerEvents="none" style={[styles.wave, { bottom: 0, height: 128 }]} viewBox="0 0 1440 200" preserveAspectRatio="none">
      <Path d="M0,120 C280,45 580,190 920,105 C1150,45 1320,85 1440,65 L1440,200 L0,200 Z" fill={a} />
      <Path d="M0,155 C320,95 620,205 980,135 C1200,90 1350,115 1440,105 L1440,200 L0,200 Z" fill={b} />
    </Svg>
  );
}

export function GradientPill({ onPress, children, style }) {
  const { isDark } = useTheme();
  const t = takeawayAccent(isDark);
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [
        styles.pill,
        { backgroundColor: t.gradient[0], boxShadow: `0px 10px 24px -6px ${t.shadow}`, transform: [{ scale: pressed ? 0.95 : 1 }] },
        style,
      ]}
    >
      {children}
    </Pressable>
  );
}

export default function TakeawayUnavailableState({ error = "", onRetry }) {
  const { isDark } = useTheme();
  const t = takeawayAccent(isDark);
  const isUnavailable = !error || /not offering take away|not found/i.test(error);
  const roundBtn = [
    styles.round,
    { backgroundColor: isDark ? "rgba(24,24,27,0.9)" : "rgba(255,255,255,0.85)", boxShadow: "0px 4px 14px rgba(156,28,87,0.12)" },
  ];
  const iconColor = isDark ? "#F76208" : "#9c1c57";
  const backToList = () => router.navigate("/takeaway");

  return (
    <Screen background={isDark ? "#0a0a0a" : "#fffafd"}>
      <Waves position="top" />
      <Waves position="bottom" />
      <View style={styles.header}>
        <View style={styles.headerLeft}>
          <Pressable onPress={backToList} accessibilityLabel="Back to Take Away" style={roundBtn}>
            <ArrowLeft size={20} color={iconColor} strokeWidth={2.4} />
          </Pressable>
          <Text numberOfLines={1} style={[styles.headerTitle, { color: isDark ? "#ffffff" : "#1f1a24" }]}>
            Take Away
          </Text>
        </View>
        <Pressable onPress={backToList} accessibilityLabel="Browse restaurants" style={roundBtn}>
          <Search size={18} color={iconColor} strokeWidth={2.4} />
        </Pressable>
      </View>

      <View style={styles.main}>
        <TakeawayEmptyIllustration width={240} />
        <FadeInUp delay={80} style={styles.copy}>
          <Text style={[styles.heading, { color: isDark ? "#ffffff" : "#1f1a24" }]}>
            {isUnavailable ? "No Restaurant " : "Couldn't Load "}
            <Text style={[styles.heading, { color: t.accent }]}>{isUnavailable ? "Available!" : "Menu!"}</Text>
          </Text>
          <Text style={[styles.body, { color: isDark ? "#99a1af" : "#6b6572" }]}>
            {isUnavailable
              ? "This restaurant isn't open for self pickup right now. We're adding more spots near you soon."
              : error || "Something went wrong while loading this menu. Please try again."}
          </Text>
          <GradientPill onPress={onRetry} style={{ marginTop: 28 }}>
            <RefreshCw size={18} color="#ffffff" strokeWidth={2.4} />
            <Text style={styles.pillText}>Try Again</Text>
          </GradientPill>
          <Pressable onPress={backToList} style={{ marginTop: 16 }}>
            <Text style={[styles.link, { color: t.accentText }]}>Browse Take Away Restaurants</Text>
          </Pressable>
        </FadeInUp>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  wave: { position: "absolute", left: 0, right: 0, width: "100%" },
  header: { paddingHorizontal: 16, paddingTop: 16, flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12 },
  headerLeft: { flexDirection: "row", alignItems: "center", gap: 12, flex: 1, minWidth: 0 },
  headerTitle: { fontSize: 18, fontWeight: "800", letterSpacing: -0.45 },
  round: { height: 40, width: 40, borderRadius: 20, alignItems: "center", justifyContent: "center" },
  main: { flex: 1, alignItems: "center", justifyContent: "center", paddingHorizontal: 24, paddingVertical: 40 },
  copy: { marginTop: 16, maxWidth: 384, alignItems: "center" },
  heading: { fontSize: 24, fontWeight: "900", letterSpacing: -0.6, lineHeight: 30, textAlign: "center" },
  body: { marginTop: 10, fontSize: 14, lineHeight: 22, textAlign: "center" },
  pill: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, borderRadius: 999, paddingHorizontal: 32, paddingVertical: 14 },
  pillText: { fontSize: 14, fontWeight: "700", color: "#ffffff" },
  link: { fontSize: 12, fontWeight: "700" },
});
