// Prominent disclosure for (background) location, shown by lib/locationConsent before the system
// permission dialogs. Not dismissable: only "Agree" counts as consent.
import { MapPin } from "lucide-react-native";
import { useEffect, useRef, useState } from "react";
import { Dimensions, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { setLocationDisclosurePresenter } from "../../lib/locationConsent";
import { useTheme } from "../../theme/ThemeContext";
import { Dialog } from "../ui/Sheet";
import Text from "../ui/Text";

const USES = [
  "send you delivery orders near you",
  "show your live location to the customer and restaurant during a delivery",
  "calculate pickup and drop distances",
  "record where you start your shift",
];

export default function LocationDisclosure() {
  const { colors } = useTheme();
  const [visible, setVisible] = useState(false);
  const resolveRef = useRef(null);

  useEffect(() => {
    setLocationDisclosurePresenter(
      () =>
        new Promise((resolve) => {
          resolveRef.current = resolve;
          setVisible(true);
        }),
    );
    return () => setLocationDisclosurePresenter(null);
  }, []);

  const answer = (agreed) => {
    setVisible(false);
    resolveRef.current?.(agreed);
    resolveRef.current = null;
  };

  return (
    <Dialog visible={visible} dismissable={false}>
      <ScrollView style={styles.scroll} contentContainerStyle={styles.content}>
        <View style={styles.icon}>
          <MapPin size={32} color={colors.primary} />
        </View>
        <Text heading style={[styles.title, { color: colors.text }]}>
          Hunger Delivery collects your location data
        </Text>
        <Text style={[styles.body, { color: colors.text }]}>
          Hunger Delivery collects location data to enable these features, even when the app is closed or not in use:
        </Text>
        {USES.map((use) => (
          <Text key={use} style={[styles.body, { color: colors.text }]}>
            • {use}
          </Text>
        ))}
        <Text style={[styles.body, { color: colors.text }]}>
          Location is collected while you are Online, including in the background (for example, while you use Google
          Maps for directions). It is sent to Hunger servers and stops when you go Offline.
        </Text>
        <Text style={[styles.body, { color: colors.text }]}>
          After you tap Agree, allow location access and choose "Allow all the time".
        </Text>
      </ScrollView>

      <View style={styles.actions}>
        <Pressable onPress={() => answer(false)} style={[styles.button, styles.secondary, { borderColor: colors.border }]}>
          <Text style={[styles.buttonText, { color: colors.text }]}>Not now</Text>
        </Pressable>
        <Pressable onPress={() => answer(true)} style={[styles.button, { backgroundColor: colors.primary }]}>
          <Text style={[styles.buttonText, styles.primaryText]}>Agree</Text>
        </Pressable>
      </View>
    </Dialog>
  );
}

const styles = StyleSheet.create({
  scroll: { maxHeight: Dimensions.get("window").height * 0.6 },
  content: { gap: 8 },
  icon: { alignItems: "center" },
  title: { fontSize: 18, fontWeight: "800", textAlign: "center" },
  body: { fontSize: 14, lineHeight: 20 },
  actions: { flexDirection: "row", gap: 12, marginTop: 20 },
  button: { flex: 1, height: 48, borderRadius: 12, alignItems: "center", justifyContent: "center" },
  secondary: { borderWidth: 1 },
  buttonText: { fontSize: 15, fontWeight: "800" },
  primaryText: { color: "#ffffff" },
});
