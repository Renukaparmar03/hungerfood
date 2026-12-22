// "Flash" entrance used in place of the old slide-ups: the content pops in (scale 0.96 -> 1.015 -> 1)
// while a soft white burst flares over it and fades out. Native driver only, so it costs no JS frames.
import { useEffect, useState } from "react";
import { Animated, StyleSheet } from "react-native";

const POP = { inputRange: [0, 0.55, 1], outputRange: [0.96, 1.015, 1] };

// Opacity + pop transform for an Animated.Value running 0 -> 1 (for views that animate themselves).
export function flashStyle(anim) {
  return {
    opacity: anim.interpolate({ inputRange: [0, 0.3, 1], outputRange: [0, 1, 1] }),
    transform: [{ scale: anim.interpolate(POP) }],
  };
}

export function useFlash({ delay = 0, duration = 420, key } = {}) {
  const [anim] = useState(() => new Animated.Value(0));
  useEffect(() => {
    anim.setValue(0);
    const t = Animated.timing(anim, { toValue: 1, duration, delay, useNativeDriver: true });
    t.start();
    return () => t.stop();
  }, [anim, delay, duration, key]);
  return anim;
}

// delay in ms. `flashKey` replays the flash when it changes (e.g. a tab switch).
export default function FlashIn({ delay = 0, duration = 420, flashKey, style, burst = true, children, ...rest }) {
  const anim = useFlash({ delay, duration, key: flashKey });
  const flat = StyleSheet.flatten(style) || {};
  const radius = {
    borderRadius: flat.borderRadius,
    borderTopLeftRadius: flat.borderTopLeftRadius,
    borderTopRightRadius: flat.borderTopRightRadius,
    borderBottomLeftRadius: flat.borderBottomLeftRadius,
    borderBottomRightRadius: flat.borderBottomRightRadius,
  };
  return (
    <Animated.View style={[style, flashStyle(anim)]} {...rest}>
      {children}
      {burst ? (
        <Animated.View
          pointerEvents="none"
          style={[
            StyleSheet.absoluteFill,
            radius,
            styles.burst,
            { opacity: anim.interpolate({ inputRange: [0, 0.25, 1], outputRange: [0, 0.6, 0] }) },
          ]}
        />
      ) : null}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  burst: { backgroundColor: "#ffffff" },
});
