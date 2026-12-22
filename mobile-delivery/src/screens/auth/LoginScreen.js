// auth/SignIn.jsx (/login) on HungerAuthLayout (role "delivery"): photo header, rounded pink card
// "Login as Delivery Partner", a +91 pill input, the gradient "Send OTP" button -> requestOtp -> /otp,
// Terms/Privacy, a Support link and the photo footer. The phone draft is kept in delivery_draft_phone
// (falling back to deliveryAuthData.phone), like the web.
import { Image } from "expo-image";
import { LinearGradient } from "expo-linear-gradient";
import { router, useLocalSearchParams } from "expo-router";
import { ArrowRight, ChevronDown, Headphones, Smartphone } from "lucide-react-native";
import { useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Animated,
  Easing,
  KeyboardAvoidingView,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { REFERRAL_KEY } from "../../components/auth/referral";
import { ScalePressable, Screen, Text, toast } from "../../components/ui";
import { useAuth } from "../../context/AuthContext";
import { KEYS, store } from "../../storage";
import { fontFamilyByWeight, tw } from "../../theme/tokens";

const PINK = "#C9185F";
const HEADER = require("../../../assets/images/auth-header.jpg");
const FOOTER = require("../../../assets/images/auth-footer.jpg");

const validatePhone = (num) => {
  const digits = String(num || "").replace(/\D/g, "");
  return digits.length === 10 && ["6", "7", "8", "9"].includes(digits[0]);
};

export default function LoginScreen() {
  const { requestOtp } = useAuth();
  const insets = useSafeAreaInsets();
  const [phone, setPhone] = useState("");
  const [loading, setLoading] = useState(false);
  const [focused, setFocused] = useState(false);
  const submitting = useRef(false);
  const [cardIn] = useState(() => new Animated.Value(0));
  const { ref } = useLocalSearchParams();

  // toNativePath maps a /signup?ref= link to /login?ref=; keep the referral for SignupDetails.
  useEffect(() => {
    const refId = typeof ref === "string" ? ref.trim().slice(0, 64) : "";
    if (refId) store.set(REFERRAL_KEY, refId);
  }, [ref]);

  // Draft phone, else the phone of a pending OTP hand-off.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const draft = await store.get(KEYS.draftPhone);
      let initial = draft ? String(draft) : "";
      if (!initial) {
        const authData = await store.get(KEYS.authData);
        initial = authData?.phone ? String(authData.phone).replace("+91", "").trim() : "";
      }
      if (!cancelled && initial) setPhone((prev) => prev || initial);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    Animated.timing(cardIn, {
      toValue: 1,
      duration: 450,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start();
  }, [cardIn]);

  const isValidNumber = validatePhone(phone);
  const disabled = loading || !isValidNumber;

  const onChangePhone = (text) => {
    const val = text.replace(/\D/g, "").slice(0, 10);
    setPhone(val);
    store.set(KEYS.draftPhone, val);
  };

  const handleSendOTP = async () => {
    if (!validatePhone(phone)) {
      toast.error("Please enter a valid 10-digit mobile number");
      return;
    }
    if (submitting.current) return;
    submitting.current = true;
    setLoading(true);
    try {
      await requestOtp(`+91 ${phone}`);
      toast.success("Verification code sent to your phone!");
      router.push("/otp");
    } catch (err) {
      toast.error(err?.message || "Failed to send OTP.");
    } finally {
      setLoading(false);
      submitting.current = false;
    }
  };

  return (
    <Screen edges={[]} background="#FDEFF4" statusBarStyle="light">
      <KeyboardAvoidingView behavior="padding" style={styles.flex}>
        <ScrollView
          style={styles.flex}
          contentContainerStyle={styles.scroll}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
          bounces={false}
        >
          <View style={{ backgroundColor: "#6E0C35", paddingTop: insets.top }}>
            <Image source={HEADER} style={styles.header} contentFit="cover" accessibilityLabel="Hunger" />
          </View>

          <Animated.View
            style={[
              styles.card,
              {
                opacity: cardIn,
                transform: [{ translateY: cardIn.interpolate({ inputRange: [0, 1], outputRange: [24, 0] }) }],
              },
            ]}
          >
            <LinearGradient colors={["#ffffff", "#FDEFF4"]} style={[StyleSheet.absoluteFill, styles.cardBg]} />
            <View style={styles.cardHead}>
              <Text style={styles.title}>Login as Delivery Partner</Text>
              <Text style={styles.subtitle}>Enter your mobile number</Text>
            </View>

            <View style={[styles.inputWrap, focused && styles.inputFocused]}>
              <View style={styles.country}>
                <Text style={styles.countryText}>IN</Text>
                <ChevronDown size={16} color={tw.gray500} />
              </View>
              <View style={styles.divider} />
              <Smartphone size={20} color={tw.gray400} />
              <Text style={styles.prefixText}>+91</Text>
              <TextInput
                value={phone}
                onChangeText={onChangePhone}
                onFocus={() => setFocused(true)}
                onBlur={() => setFocused(false)}
                onSubmitEditing={handleSendOTP}
                keyboardType="number-pad"
                inputMode="numeric"
                maxLength={10}
                autoComplete="tel"
                autoCorrect={false}
                placeholder="98765 43210"
                placeholderTextColor={tw.gray300}
                selectionColor={PINK}
                returnKeyType="done"
                style={[styles.textInput, !phone && styles.phonePlaceholder]}
              />
            </View>

            <ScalePressable
              scaleTo={0.98}
              onPress={handleSendOTP}
              disabled={disabled}
              style={[styles.ctaWrap, disabled ? styles.ctaDisabled : styles.ctaShadow]}
            >
              <LinearGradient colors={["#D01257", "#A80F4E"]} start={{ x: 0, y: 0.5 }} end={{ x: 1, y: 0.5 }} style={styles.cta}>
                {loading ? <ActivityIndicator size={20} color="#ffffff" /> : null}
                <Text style={styles.ctaText}>{loading ? "Sending OTP..." : "Send OTP"}</Text>
                {loading ? null : <ArrowRight size={20} color="#ffffff" strokeWidth={2.5} />}
              </LinearGradient>
            </ScalePressable>

            <Text style={styles.hint}>
              {"By continuing, you agree to our "}
              <Text style={styles.link} onPress={() => router.push("/profile/terms")}>Terms</Text>
              {" & "}
              <Text style={styles.link} onPress={() => router.push("/profile/privacy")}>Privacy Policy</Text>
            </Text>
            <Pressable onPress={() => router.push("/support")} hitSlop={8} style={styles.support}>
              <Headphones size={14} color={PINK} />
              <Text style={styles.supportText}>Need help? Support</Text>
            </Pressable>
          </Animated.View>

          <Image source={FOOTER} style={[styles.footer, { marginBottom: insets.bottom }]} contentFit="cover" />
        </ScrollView>
      </KeyboardAvoidingView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  scroll: { flexGrow: 1 },
  header: { width: "100%", aspectRatio: 478 / 424 },
  card: {
    zIndex: 10,
    marginTop: -24,
    borderTopLeftRadius: 36,
    borderTopRightRadius: 36,
    paddingHorizontal: 24,
    paddingTop: 28,
    paddingBottom: 24,
    boxShadow: "0px -10px 30px rgba(122,15,58,0.12)",
  },
  cardBg: { borderTopLeftRadius: 36, borderTopRightRadius: 36 },
  cardHead: { alignItems: "center", marginBottom: 20 },
  title: { fontSize: 21, lineHeight: 26, fontWeight: "800", color: "#5B0F2E", textAlign: "center" },
  subtitle: { fontSize: 13.5, fontWeight: "500", color: "#6B5A63", marginTop: 4, textAlign: "center" },
  inputWrap: {
    width: "100%",
    height: 54,
    backgroundColor: "#ffffff",
    borderRadius: 9999,
    borderWidth: 1,
    borderColor: "#FCE7F3",
    paddingHorizontal: 16,
    flexDirection: "row",
    alignItems: "center",
    boxShadow: "0px 4px 20px rgba(201,24,95,0.10)",
  },
  inputFocused: { borderColor: "rgba(201,24,95,0.6)" },
  country: { flexDirection: "row", alignItems: "center", gap: 4 },
  countryText: { fontSize: 15, fontWeight: "700", color: "#111827" },
  divider: { height: 24, width: 1, backgroundColor: tw.gray200, marginHorizontal: 12 },
  prefixText: { fontSize: 15, fontWeight: "600", color: tw.gray700, marginLeft: 8 },
  textInput: {
    flex: 1,
    minWidth: 0,
    padding: 0,
    marginLeft: 6,
    fontSize: 16,
    letterSpacing: 0.8,
    color: "#111827",
    fontFamily: fontFamilyByWeight["600"],
  },
  phonePlaceholder: { fontFamily: fontFamilyByWeight["400"] },
  ctaWrap: { marginTop: 16, borderRadius: 9999 },
  ctaShadow: { boxShadow: "0px 12px 26px rgba(168,15,78,0.35)" },
  ctaDisabled: { opacity: 0.6 },
  cta: {
    height: 54,
    borderRadius: 9999,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  ctaText: { fontSize: 16, fontWeight: "700", color: "#ffffff" },
  hint: { fontSize: 12, lineHeight: 18, color: tw.gray500, textAlign: "center", marginTop: 16 },
  link: { fontSize: 12, fontWeight: "700", color: PINK, textDecorationLine: "underline" },
  support: { flexDirection: "row", alignItems: "center", alignSelf: "center", gap: 6, marginTop: 12 },
  supportText: { fontSize: 12, fontWeight: "600", color: PINK },
  footer: { width: "100%", aspectRatio: 478 / 192, marginTop: "auto" },
});
