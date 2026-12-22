// Branded launch splash, mounted once at the root over the screens. It takes over from the native
// splash (same dark plum, same logo at the same size) and plays, in about 2.4 s:
//   1. charge: the logo dips to 0.9
//   2. punch: it springs past full size while a white flash bursts out of it, two pink ring
//      ripples spread (the "new order ring") and sparks fly outward
//   3. shine: a light streak sweeps across the logo; "RESTAURANT PARTNER" flashes in
//   4. exit: the logo zooms through and everything fades into the app
// Native driver only, so it stays smooth while the JS thread boots the app.
import { useEffect, useState } from "react";
import { Animated, Easing, StyleSheet, Text, View } from "react-native";

const BG = "#120009";
const PINK = "#FF2E93";
const LOGO = 200;
const logo = require("../../../assets/images/logo.png");

const SPARKS = Array.from({ length: 10 }, (_, i) => {
  const angle = (i / 10) * Math.PI * 2 + (i % 2 ? 0.2 : 0);
  const dist = i % 2 ? 150 : 185;
  return { dx: Math.cos(angle) * dist, dy: Math.sin(angle) * dist, size: i % 3 === 0 ? 8 : 5 };
});

// Screens that open the keyboard on mount (Login's phone field) wait for the splash to finish, so
// the keyboard never pops up over it.
let splashDone = false;
const doneListeners = new Set();
export function onBrandSplashDone(cb) {
  if (splashDone) {
    cb();
    return () => {};
  }
  doneListeners.add(cb);
  return () => doneListeners.delete(cb);
}
const markSplashDone = () => {
  if (splashDone) return;
  splashDone = true;
  doneListeners.forEach((cb) => cb());
  doneListeners.clear();
};

const t = (value, toValue, duration, easing = Easing.out(Easing.cubic), delay = 0) =>
  Animated.timing(value, { toValue, duration, easing, delay, useNativeDriver: true });

export default function BrandSplash() {
  const [visible, setVisible] = useState(true);
  const [v] = useState(() => ({
    scale: new Animated.Value(1),
    flash: new Animated.Value(0),
    ring1: new Animated.Value(0),
    ring2: new Animated.Value(0),
    sparks: new Animated.Value(0),
    shine: new Animated.Value(0),
    tag: new Animated.Value(0),
    glow: new Animated.Value(0),
    exit: new Animated.Value(0),
  }));

  useEffect(() => {
    const anim = Animated.sequence([
      t(v.scale, 0.9, 260, Easing.inOut(Easing.quad)),
      Animated.parallel([
        Animated.spring(v.scale, { toValue: 1, friction: 4, tension: 140, useNativeDriver: true }),
        t(v.flash, 1, 650),
        t(v.ring1, 1, 900),
        t(v.ring2, 1, 1000, Easing.out(Easing.cubic), 180),
        t(v.sparks, 1, 800),
        t(v.glow, 1, 500),
        t(v.shine, 1, 700, Easing.inOut(Easing.quad), 250),
        t(v.tag, 1, 450, Easing.out(Easing.back(1.6)), 350),
      ]),
      Animated.delay(380),
      t(v.exit, 1, 420, Easing.in(Easing.cubic)),
    ]);
    anim.start(() => {
      setVisible(false);
      markSplashDone();
    });
    return () => anim.stop();
  }, [v]);

  if (!visible) return null;

  const ring = (val) => ({
    opacity: val.interpolate({ inputRange: [0, 0.15, 1], outputRange: [0, 0.9, 0] }),
    transform: [{ scale: val.interpolate({ inputRange: [0, 1], outputRange: [0.8, 2.6] }) }],
  });

  return (
    <Animated.View
      pointerEvents="auto"
      style={[styles.fill, { opacity: v.exit.interpolate({ inputRange: [0, 0.4, 1], outputRange: [1, 1, 0] }) }]}
    >
      {/* soft pink glow behind the logo */}
      <Animated.View
        style={[
          styles.glow,
          {
            opacity: v.glow.interpolate({ inputRange: [0, 1], outputRange: [0, 0.35] }),
            transform: [{ scale: v.glow.interpolate({ inputRange: [0, 1], outputRange: [0.6, 1] }) }],
          },
        ]}
      />
      <Animated.View style={[styles.ring, ring(v.ring1)]} />
      <Animated.View style={[styles.ring, styles.ringThin, ring(v.ring2)]} />

      {SPARKS.map((s, i) => (
        <Animated.View
          key={i}
          style={[
            styles.spark,
            {
              width: s.size,
              height: s.size,
              borderRadius: s.size / 2,
              opacity: v.sparks.interpolate({ inputRange: [0, 0.1, 0.7, 1], outputRange: [0, 1, 0.8, 0] }),
              transform: [
                { translateX: v.sparks.interpolate({ inputRange: [0, 1], outputRange: [0, s.dx] }) },
                { translateY: v.sparks.interpolate({ inputRange: [0, 1], outputRange: [0, s.dy] }) },
                { scale: v.sparks.interpolate({ inputRange: [0, 0.3, 1], outputRange: [0.4, 1.4, 0.6] }) },
              ],
            },
          ]}
        />
      ))}

      <Animated.View
        style={{
          transform: [
            { scale: Animated.multiply(v.scale, v.exit.interpolate({ inputRange: [0, 1], outputRange: [1, 1.35] })) },
          ],
        }}
      >
        <View style={styles.logoClip}>
          <Animated.Image source={logo} resizeMode="contain" style={styles.logo} />
          <Animated.View
            pointerEvents="none"
            style={[
              styles.shine,
              {
                opacity: v.shine.interpolate({ inputRange: [0, 0.2, 0.8, 1], outputRange: [0, 0.7, 0.7, 0] }),
                transform: [
                  { translateX: v.shine.interpolate({ inputRange: [0, 1], outputRange: [-LOGO, LOGO] }) },
                  { rotate: "20deg" },
                ],
              },
            ]}
          />
        </View>
      </Animated.View>

      {/* white flash burst */}
      <Animated.View
        pointerEvents="none"
        style={[
          styles.flash,
          {
            opacity: v.flash.interpolate({ inputRange: [0, 0.12, 1], outputRange: [0, 0.85, 0] }),
            transform: [{ scale: v.flash.interpolate({ inputRange: [0, 1], outputRange: [0.4, 3.2] }) }],
          },
        ]}
      />

      <Animated.View
        style={[
          styles.tagWrap,
          {
            opacity: v.tag,
            transform: [{ scale: v.tag.interpolate({ inputRange: [0, 1], outputRange: [0.85, 1] }) }],
          },
        ]}
      >
        <Text style={styles.tag}>RESTAURANT PARTNER</Text>
        <View style={styles.tagRule} />
      </Animated.View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  fill: {
    ...StyleSheet.absoluteFill,
    backgroundColor: BG,
    alignItems: "center",
    justifyContent: "center",
    zIndex: 9999,
    elevation: 9999,
  },
  glow: { position: "absolute", width: 340, height: 340, borderRadius: 170, backgroundColor: PINK },
  ring: { position: "absolute", width: LOGO, height: LOGO, borderRadius: LOGO / 2, borderWidth: 3, borderColor: PINK },
  ringThin: { borderWidth: 1.5, borderColor: "#FF8CC6" },
  spark: { position: "absolute", backgroundColor: "#FF8CC6" },
  logoClip: { width: LOGO, height: LOGO, borderRadius: LOGO * 0.22, overflow: "hidden" },
  logo: { width: LOGO, height: LOGO },
  shine: { position: "absolute", top: -LOGO * 0.25, width: 46, height: LOGO * 1.5, backgroundColor: "rgba(255,255,255,0.55)" },
  flash: { position: "absolute", width: LOGO, height: LOGO, borderRadius: LOGO / 2, backgroundColor: "#ffffff" },
  tagWrap: { position: "absolute", top: "50%", marginTop: LOGO / 2 + 36, alignItems: "center" },
  tag: { color: "#ffffff", fontSize: 13, fontWeight: "800", letterSpacing: 4 },
  tagRule: { marginTop: 8, width: 44, height: 3, borderRadius: 2, backgroundColor: PINK },
});
