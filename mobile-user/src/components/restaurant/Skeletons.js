// Ports of loading-skeletons.jsx (RestaurantDetailSkeleton, RestaurantGridSkeleton)
// and MenuScanAnimation.jsx.
import { LinearGradient } from "expo-linear-gradient";
import { useEffect, useState } from "react";
import { Animated, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Shimmer from "../dining/Shimmer";
import { Skeleton } from "../ui";
import { useTheme } from "../../theme/ThemeContext";

const S = (style) => <Skeleton style={style} />;

function SkeletonLines({ lines = 3 }) {
  return (
    <View style={{ gap: 8 }}>
      {Array.from({ length: lines }, (_, i) => (
        <Skeleton key={i} style={{ height: 16, borderRadius: 999, width: i === lines - 1 ? "66%" : "100%" }} />
      ))}
    </View>
  );
}

function CategoryChipRowSkeleton({ count = 8 }) {
  return (
    <View style={{ flexDirection: "row", gap: 12, overflow: "hidden" }}>
      {Array.from({ length: count }, (_, i) => (
        <Skeleton key={i} style={{ height: 36, borderRadius: 999, width: i % 3 === 0 ? 112 : i % 2 === 0 ? 96 : 80 }} />
      ))}
    </View>
  );
}

// Mirrors the real restaurant page (top bar, info card, offer strip, filter chips, dish rows with
// the photo + ADD on the right), with one shimmer band sweeping over the whole page.
export function RestaurantDetailSkeleton() {
  const { isDark } = useTheme();
  const line = isDark ? "rgba(255,255,255,0.08)" : "#eef0f3";
  const card = {
    borderRadius: 18,
    borderWidth: 1,
    borderColor: line,
    backgroundColor: isDark ? "#141414" : "#ffffff",
    padding: 14,
  };
  return (
    <View style={{ flex: 1, backgroundColor: isDark ? "#0a0a0a" : "#ffffff", paddingHorizontal: 16, paddingTop: 10 }}>
      <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
        {S({ height: 40, width: 40, borderRadius: 999 })}
        <View style={{ flexDirection: "row", gap: 10 }}>
          {S({ height: 40, width: 104, borderRadius: 999 })}
          {S({ height: 40, width: 40, borderRadius: 999 })}
          {S({ height: 40, width: 40, borderRadius: 999 })}
        </View>
      </View>

      <View style={[card, { marginTop: 16, gap: 10, alignItems: "center", paddingVertical: 18 }]}>
        {S({ height: 22, width: "62%", borderRadius: 999 })}
        {S({ height: 12, width: "40%", borderRadius: 999 })}
        <View style={{ flexDirection: "row", gap: 8, marginTop: 4 }}>
          {S({ height: 24, width: 64, borderRadius: 8 })}
          {S({ height: 24, width: 84, borderRadius: 8 })}
          {S({ height: 24, width: 72, borderRadius: 8 })}
        </View>
        <View style={{ height: 1, alignSelf: "stretch", backgroundColor: line, marginVertical: 4 }} />
        <View style={{ flexDirection: "row", alignSelf: "stretch", justifyContent: "space-between" }}>
          {S({ height: 14, width: "30%", borderRadius: 999 })}
          {S({ height: 14, width: "22%", borderRadius: 999 })}
        </View>
      </View>

      {S({ marginTop: 14, height: 52, borderRadius: 14 })}

      <View style={{ marginTop: 16 }}>
        <CategoryChipRowSkeleton count={5} />
      </View>

      <View style={{ marginTop: 18, gap: 4 }}>
        {S({ height: 16, width: 140, borderRadius: 999, marginBottom: 8 })}
        {Array.from({ length: 4 }, (_, i) => (
          <View key={i} style={{ flexDirection: "row", gap: 14, paddingVertical: 14, borderBottomWidth: i < 3 ? 1 : 0, borderColor: line }}>
            <View style={{ flex: 1, gap: 8 }}>
              {S({ height: 12, width: 12, borderRadius: 3 })}
              {S({ height: 16, width: "70%", borderRadius: 999 })}
              {S({ height: 14, width: 56, borderRadius: 999 })}
              {S({ height: 10, width: "90%", borderRadius: 999 })}
              {S({ height: 10, width: "60%", borderRadius: 999 })}
            </View>
            <View style={{ alignItems: "center" }}>
              {S({ height: 104, width: 112, borderRadius: 14 })}
              {S({ marginTop: -16, height: 30, width: 84, borderRadius: 10, backgroundColor: isDark ? "#27272a" : "#f6f7f9" })}
            </View>
          </View>
        ))}
      </View>
      <Shimmer />
    </View>
  );
}

// Full-screen skeleton shown over the page the first time a restaurant opens, fading out before
// `duration` ends.
export function MenuScanAnimation({ duration = 1600, onComplete }) {
  const insets = useSafeAreaInsets();
  const { isDark } = useTheme();
  const [opacity] = useState(() => new Animated.Value(1));
  useEffect(() => {
    const hide = setTimeout(() => {
      Animated.timing(opacity, { toValue: 0, duration: 300, useNativeDriver: true }).start();
    }, duration - 300);
    const done = setTimeout(() => onComplete?.(), duration);
    return () => {
      clearTimeout(hide);
      clearTimeout(done);
    };
  }, [duration, onComplete, opacity]);
  return (
    <Animated.View
      style={[
        StyleSheet.absoluteFill,
        { zIndex: 9999, elevation: 30, backgroundColor: isDark ? "#0a0a0a" : "#ffffff", paddingTop: insets.top, opacity },
      ]}
    >
      <RestaurantDetailSkeleton />
    </Animated.View>
  );
}

export function RestaurantCardSkeleton({ compact = false }) {
  const { isDark } = useTheme();
  const overlay = isDark ? "rgba(255,255,255,0.1)" : "rgba(255,255,255,0.6)";
  return (
    <View
      style={{
        borderRadius: 24,
        borderWidth: 1,
        borderColor: isDark ? "rgba(255,255,255,0.1)" : "#efe2d4",
        backgroundColor: isDark ? "#141414" : "#ffffff",
        overflow: "hidden",
        boxShadow: "0px 18px 40px rgba(15,23,42,0.05)",
      }}
    >
      <View style={{ height: compact ? 160 : 176 }}>
        <LinearGradient
          colors={isDark ? ["#262626", "#181818"] : ["#fff7ee", "#ffe7cf"]}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={StyleSheet.absoluteFill}
        />
        {S({ position: "absolute", left: 16, top: 16, height: 32, width: 80, borderRadius: 999, backgroundColor: overlay })}
        {S({ position: "absolute", right: 16, top: 16, height: 36, width: 36, borderRadius: 999, backgroundColor: overlay })}
        <View style={{ position: "absolute", left: 16, right: 16, bottom: 16, gap: 12 }}>
          {S({ height: 20, width: "66%", borderRadius: 999, backgroundColor: overlay })}
          <View style={{ flexDirection: "row", gap: 8 }}>
            {S({ height: 16, width: 64, borderRadius: 999, backgroundColor: overlay })}
            {S({ height: 16, width: 80, borderRadius: 999, backgroundColor: overlay })}
          </View>
        </View>
      </View>
      <View style={{ padding: 16, gap: 16 }}>
        <View style={{ flexDirection: "row", justifyContent: "space-between", gap: 12 }}>
          <View style={{ flex: 1, gap: 8 }}>
            {S({ height: 20, width: "80%", borderRadius: 999 })}
            {S({ height: 16, width: "66%", borderRadius: 999 })}
          </View>
          {S({ height: 32, width: 48, borderRadius: 12 })}
        </View>
        <View style={{ flexDirection: "row", gap: 8 }}>
          {S({ height: 16, width: 64, borderRadius: 999 })}
          {S({ height: 16, width: 96, borderRadius: 999 })}
          {S({ height: 16, width: 80, borderRadius: 999 })}
        </View>
        <SkeletonLines lines={2} />
      </View>
    </View>
  );
}

export function RestaurantGridSkeleton({ count = 4, compact = false }) {
  return (
    <View style={{ gap: 16 }}>
      {Array.from({ length: count }, (_, i) => (
        <RestaurantCardSkeleton key={i} compact={compact} />
      ))}
    </View>
  );
}
