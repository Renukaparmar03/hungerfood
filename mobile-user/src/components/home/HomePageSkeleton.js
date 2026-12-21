// Port of HomePageSkeleton (components/ui/loading-skeletons.jsx): whole-page placeholder on Home's
// first load, before the banners and categories arrive.
import { StyleSheet, View } from "react-native";
import { Skeleton } from "../ui/primitives";

export default function HomePageSkeleton() {
  return (
    <View style={styles.wrap} accessibilityLabel="Loading home">
      <Skeleton style={[styles.fest]} />

      <View style={styles.headingRow}>
        <Skeleton style={styles.heading} />
        <Skeleton style={styles.headingLink} />
      </View>

      <View style={styles.chips}>
        {Array.from({ length: 5 }, (_, i) => (
          <View key={`cat-${i}`} style={styles.chip}>
            <Skeleton style={styles.chipCircle} />
            <Skeleton style={styles.chipLabel} />
          </View>
        ))}
      </View>

      <Skeleton style={styles.hero} />

      <View style={styles.grid}>
        {Array.from({ length: 4 }, (_, i) => (
          <View key={`rest-${i}`} style={styles.cell}>
            <Skeleton style={styles.cellImage} />
            <Skeleton style={styles.cellTitle} />
            <Skeleton style={styles.cellSub} />
          </View>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { width: "100%", paddingHorizontal: 16, paddingBottom: 24, gap: 24 },
  fest: { height: 256, width: "100%", borderRadius: 28 },
  headingRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  heading: { height: 24, width: 208, borderRadius: 999 },
  headingLink: { height: 20, width: 64, borderRadius: 999 },
  chips: { flexDirection: "row", gap: 16, overflow: "hidden" },
  chip: { alignItems: "center", gap: 8 },
  chipCircle: { height: 72, width: 72, borderRadius: 36 },
  chipLabel: { height: 12, width: 48, borderRadius: 999 },
  hero: { height: 176, width: "100%", borderRadius: 16 },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: 12 },
  cell: { width: "48%", flexGrow: 1, gap: 8 },
  cellImage: { height: 112, width: "100%", borderRadius: 20 },
  cellTitle: { height: 16, width: "75%", borderRadius: 999 },
  cellSub: { height: 12, width: "50%", borderRadius: 999 },
});
