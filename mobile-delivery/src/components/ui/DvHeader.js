// deliveryTheme.css header helpers.
//   hero (.dv-hero-header, feed / pocket / profile / history): the dark pink --dv-gradient, 28px
//     rounded bottom corners and a deep pink drop shadow, no bottom border.
//   sub (.dv-sub-header, inner pages): white -> #fde7f0, a --dv-border bottom line, 24px rounded
//     bottom corners and a soft pink shadow.
// Wraps the screen's own header View: pass its style; padding and layout stay the screen's.
import { LinearGradient } from "expo-linear-gradient";
import { StyleSheet, View } from "react-native";
import { brand } from "../../theme/tokens";

export default function DvHeader({ variant = "hero", style, children, ...props }) {
  const hero = variant === "hero";
  return (
    <View {...props} style={[style, hero ? styles.hero : styles.sub]}>
      <LinearGradient
        colors={hero ? brand.heroGradient : brand.subHeaderGradient}
        locations={hero ? brand.heroGradientLocations : undefined}
        start={hero ? { x: 0, y: 0 } : { x: 0.5, y: 0 }}
        end={hero ? { x: 1, y: 1 } : { x: 0.5, y: 1 }}
        style={[StyleSheet.absoluteFill, hero ? styles.heroRadius : styles.subRadius]}
      />
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  hero: {
    backgroundColor: "transparent",
    borderBottomWidth: 0,
    borderBottomLeftRadius: 28,
    borderBottomRightRadius: 28,
    ...brand.heroShadow,
  },
  heroRadius: { borderBottomLeftRadius: 28, borderBottomRightRadius: 28 },
  sub: {
    backgroundColor: "transparent",
    borderBottomWidth: 1,
    borderBottomColor: brand.dvBorder,
    borderBottomLeftRadius: 24,
    borderBottomRightRadius: 24,
    ...brand.subHeaderShadow,
  },
  subRadius: { borderBottomLeftRadius: 24, borderBottomRightRadius: 24 },
});
