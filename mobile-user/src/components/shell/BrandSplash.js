// Branded launch splash (same style as the restaurant app), mounted once at the root over the
// screens. It takes over from the native splash (same dark plum, same logo at the same size) and
// plays, in about 3.6 s:
//   1. charge: the logo dips to 0.9
//   2. punch: it springs past full size while a white flash bursts out of it, two pink ring
//      ripples spread and sparks fly outward
//   3. shine: a light streak sweeps across the logo; the tagline flashes in and holds
//   4. exit: the logo zooms through and everything fades into the app
// Native driver only, so it stays smooth while the JS thread boots the app.
// Screens that auto-focus an input wait for useSplashDone(), so the keyboard does not pop up over
// the splash.
import { useEffect, useState, useSyncExternalStore } from "react";
import { Animated, Easing, Keyboard, StyleSheet, Text, View } from "react-native";

const BG = "#120009";
const PINK = "#FF2E93";
const LOGO = 200;
const logo = require("../../../assets/images/logo.png");

let splashDone = false;
const listeners = new Set();
const markSplashDone = () => {
  splashDone = true;
  listeners.forEach((fn) => fn());
  listeners.clear();
};

const subscribe = (fn) => {
  listeners.add(fn);
  return () => listeners.delete(fn);
};
const getSplashDone = () => splashDone;

export function useSplashDone() {
  return useSyncExternalStore(subscribe, getSplashDone);
}

const SPARKS = Array.from({ length: 10 }, (_, i) => {
  const angle = (i / 10) * Math.PI * 2 + (i % 2 ? 0.2 : 0);
  const dist = i % 2 ? 150 : 185;
  return { dx: Math.cos(angle) * dist, dy: Math.sin(angle) * dist, size: i % 3 === 0 ? 8 : 5 };
});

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
      Animated.delay(250),
      t(v.scale, 0.9, 320, Easing.inOut(Easing.quad)),
      Animated.parallel([
        Animated.spring(v.scale, { toValue: 1, friction: 4, tension: 120, useNativeDriver: true }),
        t(v.flash, 1, 750),
        t(v.ring1, 1, 1100),
        t(v.ring2, 1, 1200, Easing.out(Easing.cubic), 220),
        t(v.sparks, 1, 950),
        t(v.glow, 1, 600),
        t(v.shine, 1, 850, Easing.inOut(Easing.quad), 300),
        t(v.tag, 1, 500, Easing.out(Easing.back(1.6)), 400),
      ]),
      Animated.delay(1100),
      t(v.exit, 1, 480, Easing.in(Easing.cubic)),
    ]);
    // Anything that grabbed focus while the app booted must not show the keyboard over the splash.
    Keyboard.dismiss();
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
        <Text style={styles.tag}>FOOD DELIVERY</Text>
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
