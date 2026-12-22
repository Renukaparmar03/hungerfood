// auth/Login.jsx on HungerAuthLayout (role "restaurant"): photo header, rounded pink card with the
// "Main Restaurant | Outlet" switch, pill inputs and button, Terms/Privacy, a Support link and the
// photo footer. Main restaurant: +91 phone, sends a login OTP and opens /otp. Outlet: email +
// password (web handleOutletLogin), straight into the panel.
import { Image } from "expo-image";
import { LinearGradient } from "expo-linear-gradient";
import { router } from "expo-router";
import { ArrowRight, ChevronDown, Headphones, Lock, Mail, Smartphone } from "lucide-react-native";
import { useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Keyboard,
  KeyboardAvoidingView,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import SupportDialog from "../../components/auth/SupportDialog";
import { onBrandSplashDone } from "../../components/shell/BrandSplash";
import { FlashIn, ScalePressable, Screen, Text, toast } from "../../components/ui";
import { useAuth } from "../../context/AuthContext";
import { fontFamilyByWeight, tw } from "../../theme/tokens";

const DEFAULT_COUNTRY_CODE = "+91";
const PINK = "#C9185F";
const HEADER = require("../../../assets/images/auth-header.jpg");
const FOOTER = require("../../../assets/images/auth-footer.jpg");

// sessionStorage.restaurantLoginPhone: the typed number survives leaving and re-opening Login.
// Cleared once sign-in succeeds (OtpScreen), so after logout the field starts empty.
let lastLoginPhone = "";
export const clearLastLoginPhone = () => {
  lastLoginPhone = "";
};

const validatePhone = (num) => {
  const digits = num.replace(/\D/g, "");
  if (digits.length !== 10) return false;
  return ["6", "7", "8", "9"].includes(digits[0]);
};

function HungerButton({ onPress, disabled, loading, loadingText, label }) {
  return (
    <ScalePressable
      scaleTo={0.98}
      onPress={onPress}
      disabled={disabled}
      style={[styles.ctaWrap, disabled ? styles.ctaDisabled : styles.ctaShadow]}
    >
      <LinearGradient colors={["#D01257", "#A80F4E"]} start={{ x: 0, y: 0.5 }} end={{ x: 1, y: 0.5 }} style={styles.cta}>
        {loading ? <ActivityIndicator size={20} color="#ffffff" /> : null}
        <Text style={styles.ctaText}>{loading ? loadingText : label}</Text>
        {loading ? null : <ArrowRight size={20} color="#ffffff" strokeWidth={2.5} />}
      </LinearGradient>
    </ScalePressable>
  );
}

export default function LoginScreen() {
  const { requestOtp, loginOutlet } = useAuth();
  const insets = useSafeAreaInsets();
  const [phone, setPhone] = useState(lastLoginPhone);
  const [loading, setLoading] = useState(false);
  const [focus, setFocus] = useState("");
  const [showSupportModal, setShowSupportModal] = useState(false);
  const submitting = useRef(false);
  // "restaurant" = main restaurant, mobile + OTP. "outlet" = outlet login, email + password.
  const [loginMode, setLoginMode] = useState("restaurant");
  const [outletForm, setOutletForm] = useState({ email: "", password: "" });
  const [outletLoading, setOutletLoading] = useState(false);
  const passwordRef = useRef(null);
  const phoneRef = useRef(null);
  const scrollRef = useRef(null);
  const cardY = useRef(0);

  // The phone field focuses itself only once the launch splash is gone, not underneath it.
  useEffect(() => {
    let timer;
    const off = onBrandSplashDone(() => {
      timer = setTimeout(() => phoneRef.current?.focus(), 150);
    });
    return () => {
      off();
      clearTimeout(timer);
    };
  }, []);

  // With the keyboard up the tall header photo pushes the inputs under it, so scroll the card up
  // to the top of the screen; scroll back when the keyboard goes away.
  useEffect(() => {
    let timer;
    const show = Keyboard.addListener("keyboardDidShow", () => {
      clearTimeout(timer);
      timer = setTimeout(() => scrollRef.current?.scrollTo({ y: cardY.current, animated: true }), 80);
    });
    const hide = Keyboard.addListener("keyboardDidHide", () => {
      clearTimeout(timer);
      scrollRef.current?.scrollTo({ y: 0, animated: true });
    });
    return () => {
      clearTimeout(timer);
      show.remove();
      hide.remove();
    };
  }, []);

  const isValidNumber = validatePhone(phone);
  const isOutlet = loginMode === "outlet";
  const outletReady = Boolean(outletForm.email.trim() && outletForm.password);

  const handleSendOTP = async () => {
    if (!validatePhone(phone)) {
      toast.error("Please enter a valid 10-digit mobile number");
      return;
    }
    if (submitting.current) return;
    submitting.current = true;
    setLoading(true);
    const fullPhone = `${DEFAULT_COUNTRY_CODE} ${phone}`.trim();
    try {
      await requestOtp(fullPhone);
      lastLoginPhone = phone;
      toast.success("Verification code sent!");
      router.push({ pathname: "/otp", params: { phone: fullPhone, isSignUp: "0" } });
    } catch (apiErr) {
      toast.error(apiErr?.message || "Failed to send OTP.");
    } finally {
      setLoading(false);
      submitting.current = false;
    }
  };

  const handleOutletLogin = async () => {
    const email = outletForm.email.trim();
    if (!email || !outletForm.password) {
      toast.error("Email and password are required");
      return;
    }
    if (submitting.current) return;
    submitting.current = true;
    setOutletLoading(true);
    try {
      await loginOutlet(email, outletForm.password);
      toast.success("Welcome back!");
      router.replace("/");
    } catch (apiErr) {
      toast.error(apiErr?.message || "Login failed.");
    } finally {
      setOutletLoading(false);
      submitting.current = false;
    }
  };

  const onChangePhone = (text) => {
    const val = text.replace(/\D/g, "").slice(0, 10);
    setPhone(val);
    lastLoginPhone = val;
  };

  return (
    <Screen edges={[]} background="#FDEFF4" statusBarStyle="light">
      <KeyboardAvoidingView behavior="padding" style={styles.flex}>
        <ScrollView
          ref={scrollRef}
          style={styles.flex}
          contentContainerStyle={styles.scroll}
          keyboardShouldPersistTaps="handled"
          bounces={false}
        >
          <View style={{ backgroundColor: "#6E0C35", paddingTop: insets.top }}>
            <Image source={HEADER} style={styles.header} contentFit="cover" accessibilityLabel="Hunger" />
          </View>

          <FlashIn style={styles.card} onLayout={(e) => (cardY.current = e.nativeEvent.layout.y)}>
            <LinearGradient colors={["#ffffff", "#FDEFF4"]} style={[StyleSheet.absoluteFill, styles.cardBg]} />
            <View style={styles.cardHead}>
              <Text style={styles.title}>{isOutlet ? "Login as Outlet" : "Login as Restaurant Partner"}</Text>
              <Text style={styles.subtitle}>
                {isOutlet ? "Enter your outlet email and password" : "Enter your mobile number"}
              </Text>
            </View>

            <View style={styles.modeSwitch}>
              {[
                { id: "restaurant", label: "Main Restaurant" },
                { id: "outlet", label: "Outlet" },
              ].map((m) => {
                const active = loginMode === m.id;
                return (
                  <Pressable
                    key={m.id}
                    onPress={() => setLoginMode(m.id)}
                    accessibilityRole="tab"
                    accessibilityState={{ selected: active }}
                    style={[styles.modeBtn, active && styles.modeBtnActive]}
                  >
                    <Text style={[styles.modeText, active && styles.modeTextActive]}>{m.label}</Text>
                  </Pressable>
                );
              })}
            </View>

            {isOutlet ? (
              <>
                <View style={[styles.inputWrap, focus === "email" && styles.inputFocused]}>
                  <Mail size={20} color={tw.gray400} />
                  <TextInput
                    value={outletForm.email}
                    onChangeText={(email) => setOutletForm((f) => ({ ...f, email }))}
                    onFocus={() => setFocus("email")}
                    onBlur={() => setFocus("")}
                    onSubmitEditing={() => passwordRef.current?.focus()}
                    returnKeyType="next"
                    keyboardType="email-address"
                    autoCapitalize="none"
                    autoCorrect={false}
                    autoComplete="email"
                    textContentType="username"
                    placeholder="outlet@email.com"
                    placeholderTextColor={tw.gray300}
                    selectionColor={PINK}
                    style={styles.textInput}
                  />
                </View>
                <View style={[styles.inputWrap, styles.fieldGap, focus === "password" && styles.inputFocused]}>
                  <Lock size={20} color={tw.gray400} />
                  <TextInput
                    ref={passwordRef}
                    value={outletForm.password}
                    onChangeText={(password) => setOutletForm((f) => ({ ...f, password }))}
                    onFocus={() => setFocus("password")}
                    onBlur={() => setFocus("")}
                    onSubmitEditing={handleOutletLogin}
                    returnKeyType="go"
                    secureTextEntry
                    autoCapitalize="none"
                    autoComplete="current-password"
                    textContentType="password"
                    placeholder="Password"
                    placeholderTextColor={tw.gray300}
                    selectionColor={PINK}
                    style={styles.textInput}
                  />
                </View>
                <HungerButton
                  onPress={handleOutletLogin}
                  disabled={outletLoading || !outletReady}
                  loading={outletLoading}
                  loadingText="Signing in..."
                  label="Login"
                />
                <Text style={styles.hint}>Outlet login is created by your main restaurant.</Text>
              </>
            ) : (
              <>
                <View style={[styles.inputWrap, focus === "phone" && styles.inputFocused]}>
                  <View style={styles.country}>
                    <Text style={styles.countryText}>IN</Text>
                    <ChevronDown size={16} color={tw.gray500} />
                  </View>
                  <View style={styles.divider} />
                  <Smartphone size={20} color={tw.gray400} />
                  <Text style={styles.prefixText}>+91</Text>
                  <TextInput
                    ref={phoneRef}
                    value={phone}
                    onChangeText={onChangePhone}
                    onFocus={() => setFocus("phone")}
                    onBlur={() => setFocus("")}
                    onSubmitEditing={handleSendOTP}
                    keyboardType="number-pad"
                    inputMode="numeric"
                    maxLength={10}
                    autoComplete="tel"
                    placeholder="98765 43210"
                    placeholderTextColor={tw.gray300}
                    selectionColor={PINK}
                    style={[styles.textInput, styles.phoneInput, !phone && styles.phonePlaceholder]}
                  />
                </View>
                <HungerButton
                  onPress={handleSendOTP}
                  disabled={loading || !isValidNumber}
                  loading={loading}
                  loadingText="Sending OTP..."
                  label="Send OTP"
                />
                <Text style={styles.hint}>
                  {"By continuing, you agree to our "}
                  <Text style={styles.link} onPress={() => router.push("/profile/terms")}>Terms</Text>
                  {" & "}
                  <Text style={styles.link} onPress={() => router.push("/profile/privacy")}>Privacy Policy</Text>
                </Text>
                <Pressable onPress={() => setShowSupportModal(true)} hitSlop={8} style={styles.support}>
                  <Headphones size={14} color={PINK} />
                  <Text style={styles.supportText}>Need help? Support</Text>
                </Pressable>
              </>
            )}
          </FlashIn>

          <Image source={FOOTER} style={[styles.footer, { marginBottom: insets.bottom }]} contentFit="cover" />
        </ScrollView>
      </KeyboardAvoidingView>

      <SupportDialog visible={showSupportModal} onClose={() => setShowSupportModal(false)} />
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
  modeSwitch: { flexDirection: "row", backgroundColor: tw.gray100, borderRadius: 9999, padding: 4, marginBottom: 16 },
  modeBtn: { flex: 1, paddingVertical: 8, borderRadius: 9999, alignItems: "center" },
  modeBtnActive: { backgroundColor: "#ffffff", boxShadow: "0px 1px 3px rgba(0,0,0,0.1)" },
  modeText: { fontSize: 13, fontWeight: "700", color: tw.gray500 },
  modeTextActive: { color: PINK },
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
  fieldGap: { marginTop: 12 },
  country: { flexDirection: "row", alignItems: "center", gap: 4 },
  countryText: { fontSize: 15, fontWeight: "700", color: "#111827" },
  divider: { height: 24, width: 1, backgroundColor: tw.gray200, marginHorizontal: 12 },
  prefixText: { fontSize: 15, fontWeight: "600", color: tw.gray700, marginLeft: 8 },
  textInput: {
    flex: 1,
    minWidth: 0,
    padding: 0,
    marginLeft: 8,
    fontSize: 15,
    color: "#111827",
    fontFamily: fontFamilyByWeight["600"],
  },
  phoneInput: { marginLeft: 6, fontSize: 16, letterSpacing: 0.8 },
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
