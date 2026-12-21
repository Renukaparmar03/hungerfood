// Port of pages/restaurant/HubOutlets.jsx (/hub-outlets, main restaurant only, from Explore):
// combined earnings of every branch, the main restaurant row, and one card per outlet with
// Open / Edit / Copy menu / Activate-Deactivate / Remove, plus the add / edit outlet sheet
// (address picked on a Google map, login email + password). "Open" switches the panel into the
// outlet (AuthContext.enterOutletSession); the navbar's "Admin" pill comes back.
import { router } from "expo-router";
import {
  ArrowLeft,
  Building2,
  Copy,
  ExternalLink,
  IndianRupee,
  Pencil,
  Plus,
  Power,
  Store,
  Trash2,
  X,
} from "lucide-react-native";
import { LinearGradient } from "expo-linear-gradient";
import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, StyleSheet, TextInput, View } from "react-native";
import { copyHubMenu, createOutlet, deleteOutlet, getHubEarnings, listOutlets, switchToOutlet, updateOutlet } from "../../api/hub";
import { confirmAsync } from "../../components/menu/common";
import OutletAddressPicker from "../../components/outlet/OutletAddressPicker";
import { useShellBottomInset } from "../../components/shell/BottomNavOrders";
import { BottomSheet, Text, toast } from "../../components/ui";
import { useScopedFont } from "../../components/ui/Text";
import { useAuth } from "../../context/AuthContext";
import { withProtected } from "../../navigation/Protected";
import { useAppBack, useBackOverride } from "../../navigation/back";
import { tw } from "../../theme/tokens";

const PRIMARY = "#B80B3D";

const EMPTY_FORM = {
  name: "",
  address: "",
  city: "",
  pincode: "",
  area: "",
  state: "",
  latitude: "",
  longitude: "",
  email: "",
  password: "",
  contactNumber: "",
};

const money = (n) =>
  `₹${Number(n || 0).toLocaleString("en-IN", { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;

const apiMessage = (err, fallback) => err?.message || fallback;

function FieldLabel({ children, optional }) {
  return (
    <Text style={styles.fieldLabel}>
      {children}
      {optional ? <Text style={styles.optional}> (optional)</Text> : null}
    </Text>
  );
}

function FormInput(props) {
  const font = useScopedFont("400");
  return (
    <TextInput
      placeholderTextColor={tw.gray400}
      selectionColor={PRIMARY}
      {...props}
      style={[styles.input, font, props.style]}
    />
  );
}

function OutletFormSheet({ open, outlet, onClose, onSaved }) {
  const isEdit = Boolean(outlet);
  const [form, setForm] = useState(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [scrollEnabled, setScrollEnabled] = useState(true);

  useEffect(() => {
    if (!open) return;
    if (outlet) {
      const loc = outlet.location || {};
      setForm({
        name: outlet.restaurantName || "",
        address: loc.formattedAddress || loc.address || outlet.addressLine1 || "",
        city: loc.city || outlet.city || "",
        pincode: loc.pincode || "",
        area: loc.area || "",
        state: loc.state || "",
        latitude: loc.latitude ?? "",
        longitude: loc.longitude ?? "",
        email: outlet.franchiseLoginId || outlet.ownerEmail || "",
        password: "",
        contactNumber: outlet.ownerPhone || outlet.primaryContactNumber || "",
      });
    } else {
      setForm(EMPTY_FORM);
    }
  }, [open, outlet]);

  const set = (key) => (value) => setForm((f) => ({ ...f, [key]: value }));

  // Typing only changes the text; a suggestion / pin also sends coordinates and parts.
  const onAddressChange = (next) => {
    setForm((f) => {
      const typedOnly = Object.keys(next).length === 1 && "address" in next;
      return {
        ...f,
        ...Object.fromEntries(Object.entries(next).filter(([, v]) => v !== "" && v !== undefined)),
        address: next.address ?? f.address,
        // Hand-edited text no longer matches the pinned point.
        ...(typedOnly ? { latitude: "", longitude: "" } : {}),
      };
    });
  };

  const submit = async () => {
    if (!form.name.trim()) return toast.error("Outlet name is required");
    if (!form.address.trim()) return toast.error("Outlet address is required");
    if (form.latitude === "" || form.longitude === "") {
      return toast.error("Pick the address from Google suggestions or pin it on the map");
    }
    if (!/^\S+@\S+\.\S+$/.test(form.email.trim())) return toast.error("Enter a valid email");
    if (!isEdit && form.password.length < 6) return toast.error("Password must be at least 6 characters");
    if (isEdit && form.password && form.password.length < 6) return toast.error("Password must be at least 6 characters");
    const phoneDigits = String(form.contactNumber || "").replace(/\D/g, "");
    if (phoneDigits && phoneDigits.length !== 10) return toast.error("Enter a valid 10 digit contact number");

    const body = {
      name: form.name.trim(),
      formattedAddress: form.address.trim(),
      addressLine1: form.address.trim(),
      city: form.city.trim(),
      pincode: String(form.pincode).trim(),
      area: String(form.area || "").trim(),
      state: String(form.state || "").trim(),
      latitude: form.latitude === "" ? undefined : Number(form.latitude),
      longitude: form.longitude === "" ? undefined : Number(form.longitude),
      email: form.email.trim().toLowerCase(),
      contactNumber: form.contactNumber,
    };
    if (form.password) body.password = form.password;

    setSaving(true);
    try {
      let created = null;
      if (isEdit) {
        await updateOutlet(outlet._id, body);
        toast.success(outlet.status === "rejected" ? "Outlet resubmitted for admin approval" : "Outlet updated");
      } else {
        const res = await createOutlet(body);
        created = res?.data?.outlet || null;
        toast.success("Outlet sent to admin for approval");
      }
      onClose();
      onSaved(created);
    } catch (err) {
      toast.error(apiMessage(err, "Could not save outlet"));
    } finally {
      setSaving(false);
    }
    return undefined;
  };

  return (
    <BottomSheet visible={open} onClose={onClose} maxHeight="92%">
      <View style={styles.sheetHeader}>
        <Text style={styles.sheetTitle}>{isEdit ? "Edit outlet" : "Add outlet"}</Text>
        <Pressable onPress={onClose} style={styles.closeBtn} accessibilityLabel="Close" hitSlop={4}>
          <X size={20} color={tw.gray700} />
        </Pressable>
      </View>
      <ScrollView
        contentContainerStyle={styles.sheetBody}
        keyboardShouldPersistTaps="handled"
        scrollEnabled={scrollEnabled}
      >
        <View>
          <FieldLabel>Outlet name</FieldLabel>
          <FormInput value={form.name} onChangeText={set("name")} placeholder="e.g. Pizza Hut – Indiranagar" />
        </View>
        <View>
          <FieldLabel>Address</FieldLabel>
          <OutletAddressPicker
            address={form.address}
            latitude={form.latitude}
            longitude={form.longitude}
            onChange={onAddressChange}
            onMapTouch={(active) => setScrollEnabled(!active)}
          />
        </View>
        <View style={styles.twoCol}>
          <View style={styles.col}>
            <FieldLabel>City</FieldLabel>
            <FormInput value={form.city} onChangeText={set("city")} />
          </View>
          <View style={styles.col}>
            <FieldLabel>Pincode</FieldLabel>
            <FormInput value={String(form.pincode)} onChangeText={set("pincode")} keyboardType="number-pad" />
          </View>
        </View>
        <View>
          <FieldLabel optional>Contact number</FieldLabel>
          <FormInput
            value={form.contactNumber}
            onChangeText={(v) => set("contactNumber")(v.replace(/\D/g, "").slice(0, 10))}
            keyboardType="number-pad"
            maxLength={10}
            placeholder="10 digit mobile number"
          />
        </View>
        <View>
          <FieldLabel>Login email</FieldLabel>
          <FormInput
            value={form.email}
            onChangeText={set("email")}
            keyboardType="email-address"
            autoCapitalize="none"
            autoCorrect={false}
            autoComplete="off"
            placeholder="outlet@email.com"
          />
        </View>
        <View>
          <FieldLabel>{isEdit ? "New password (leave blank to keep current)" : "Password"}</FieldLabel>
          <FormInput
            value={form.password}
            onChangeText={set("password")}
            secureTextEntry
            autoCapitalize="none"
            autoComplete="new-password"
            placeholder="Minimum 6 characters"
          />
        </View>

        <Pressable onPress={submit} disabled={saving} style={[styles.submit, saving && styles.disabled]}>
          {saving ? <ActivityIndicator size={16} color="#ffffff" /> : null}
          <Text style={styles.submitText}>{isEdit ? "Save changes" : "Create outlet"}</Text>
        </Pressable>
      </ScrollView>
    </BottomSheet>
  );
}

function ActionButton({ icon: Icon, label, onPress, disabled, variant = "outline", busy }) {
  const solid = variant === "solid";
  const danger = variant === "danger";
  const color = solid ? "#ffffff" : danger ? tw.red600 : tw.gray700;
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      style={({ pressed }) => [
        styles.action,
        solid ? styles.actionSolid : danger ? styles.actionDanger : styles.actionOutline,
        (disabled || pressed) && styles.disabled,
      ]}
    >
      {busy ? <ActivityIndicator size={14} color={color} /> : <Icon size={14} color={color} />}
      <Text style={[styles.actionText, { color }]}>{label}</Text>
    </Pressable>
  );
}

function HubOutletsScreen() {
  const goBack = useAppBack();
  const bottomInset = useShellBottomInset();
  const { enterOutletSession } = useAuth();
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [outlets, setOutlets] = useState([]);
  const [earnings, setEarnings] = useState(null);
  const [modal, setModal] = useState({ open: false, outlet: null });
  const [busyId, setBusyId] = useState("");

  const closeModal = useCallback(() => setModal({ open: false, outlet: null }), []);
  useBackOverride(() => {
    if (!modal.open) return false;
    closeModal();
    return true;
  });

  const load = useCallback(async ({ silent = false } = {}) => {
    if (!silent) setLoading(true);
    try {
      const [listRes, earnRes] = await Promise.all([listOutlets(), getHubEarnings()]);
      setOutlets(listRes?.data?.outlets || []);
      setEarnings(earnRes?.data || null);
    } catch (err) {
      toast.error(apiMessage(err, "Could not load outlets"));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const onRefresh = async () => {
    setRefreshing(true);
    await load({ silent: true });
    setRefreshing(false);
  };

  const earningFor = (id) => earnings?.restaurants?.find((r) => r.restaurantId === String(id));

  const openOutlet = async (outlet) => {
    setBusyId(outlet._id);
    try {
      const res = await switchToOutlet(outlet._id);
      await enterOutletSession(res?.data || res);
      // The protected tree remounts on the outlet session; land on its Orders.
      router.replace("/");
    } catch (err) {
      toast.error(apiMessage(err, "Could not open outlet"));
      setBusyId("");
    }
  };

  const toggleActive = async (outlet) => {
    setBusyId(outlet._id);
    try {
      await updateOutlet(outlet._id, { isActive: outlet.isActive === false });
      toast.success(outlet.isActive === false ? "Outlet activated" : "Outlet deactivated");
      await load({ silent: true });
    } catch (err) {
      toast.error(apiMessage(err, "Could not update outlet"));
    } finally {
      setBusyId("");
    }
  };

  const copyMenu = async (outlet, { ask = true } = {}) => {
    if (
      ask &&
      !(await confirmAsync(
        `Copy your menu into "${outlet.restaurantName}"? Items it already has (same name) are skipped. After copying, the two menus are independent.`,
      ))
    ) {
      return;
    }
    setBusyId(outlet._id);
    try {
      const res = await copyHubMenu(outlet._id);
      const r = res?.data || {};
      toast.success(`Menu copied: ${r.itemsCopied || 0} items, ${r.addonsCopied || 0} add-ons`);
    } catch (err) {
      toast.error(apiMessage(err, "Could not copy menu"));
    } finally {
      setBusyId("");
    }
  };

  const onOutletSaved = async (created) => {
    await load({ silent: true });
    if (
      created?._id &&
      (await confirmAsync(`Copy your menu into "${created.restaurantName}" now? You can also do this later.`))
    ) {
      await copyMenu(created, { ask: false });
    }
  };

  const removeOutlet = async (outlet) => {
    if (
      !(await confirmAsync(
        `Remove "${outlet.restaurantName}"? Its past orders and earnings are kept, but it can no longer log in or take orders.`,
      ))
    ) {
      return;
    }
    setBusyId(outlet._id);
    try {
      await deleteOutlet(outlet._id);
      toast.success("Outlet removed");
      await load({ silent: true });
    } catch (err) {
      toast.error(apiMessage(err, "Could not remove outlet"));
    } finally {
      setBusyId("");
    }
  };

  const total = earnings?.total;
  const main = earnings?.restaurants?.find((r) => r.isMain);

  return (
    <View style={styles.page}>
      <View style={styles.header}>
        <Pressable
          onPress={goBack}
          style={({ pressed }) => [styles.backBtn, pressed && { backgroundColor: tw.gray100 }]}
          accessibilityLabel="Back"
        >
          <ArrowLeft size={20} color={tw.gray900} />
        </Pressable>
        <Text style={styles.title} numberOfLines={1}>
          Hub & franchise outlets
        </Text>
        <Pressable onPress={() => setModal({ open: true, outlet: null })} style={styles.addBtn}>
          <Plus size={16} color="#ffffff" />
          <Text style={styles.addText}>Add outlet</Text>
        </Pressable>
      </View>

      <ScrollView
        contentContainerStyle={[styles.content, { paddingBottom: 16 + bottomInset }]}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} colors={[PRIMARY]} />}
      >
        {/* Combined earnings */}
        <LinearGradient colors={["#B80B3D", "#66001D"]} start={{ x: 0, y: 0.5 }} end={{ x: 1, y: 0.5 }} style={styles.earnCard}>
          <View style={styles.earnLabelRow}>
            <IndianRupee size={16} color="rgba(255,255,255,0.8)" />
            <Text style={styles.earnLabel}>Combined earnings (all branches)</Text>
          </View>
          <Text style={styles.earnTotal}>{money(total?.earned)}</Text>
          <View style={styles.earnGrid}>
            {[
              [total?.available, "Available"],
              [total?.pendingWithdrawals, "Pending payout"],
              [total?.withdrawn, "Withdrawn"],
            ].map(([value, label]) => (
              <View key={label} style={styles.earnCell}>
                <Text style={styles.earnCellValue}>{money(value)}</Text>
                <Text style={styles.earnCellLabel}>{label}</Text>
              </View>
            ))}
          </View>
        </LinearGradient>

        {loading ? (
          <View style={styles.loading}>
            <ActivityIndicator size={24} color={tw.gray500} />
          </View>
        ) : (
          <>
            {/* Main restaurant row */}
            <View style={[styles.card, styles.mainRow]}>
              <View style={[styles.iconBox, { backgroundColor: "rgba(184,11,61,0.1)" }]}>
                <Building2 size={20} color={PRIMARY} />
              </View>
              <View style={styles.flex}>
                <Text style={styles.cardName} numberOfLines={1}>
                  {main?.name || "Main restaurant"}
                </Text>
                <Text style={styles.cardSub}>Main restaurant (you)</Text>
              </View>
              <View style={styles.earnRight}>
                <Text style={styles.earnRightValue}>{money(main?.earned)}</Text>
                <Text style={styles.earnRightLabel}>earned</Text>
              </View>
            </View>

            {outlets.length === 0 ? (
              <View style={styles.emptyCard}>
                <Store size={32} color={tw.gray400} />
                <Text style={styles.emptyTitle}>No outlets yet</Text>
                <Text style={styles.emptyText}>
                  Add an outlet to let it take its own orders. You can open and manage it from here.
                </Text>
              </View>
            ) : null}

            {outlets.map((outlet) => {
              const inactive = outlet.isActive === false;
              const pending = outlet.status === "pending";
              const rejected = outlet.status === "rejected";
              const earn = earningFor(outlet._id);
              const busy = busyId === outlet._id;
              const badge = pending
                ? { label: "PENDING APPROVAL", bg: "#fffbeb", fg: "#bb4d00" }
                : rejected
                  ? { label: "REJECTED", bg: tw.red50, fg: tw.red700 }
                  : inactive
                    ? { label: "INACTIVE", bg: tw.gray100, fg: tw.gray600 }
                    : { label: "ACTIVE", bg: "#ecfdf5", fg: "#007a55" };
              return (
                <View key={outlet._id} style={[styles.card, inactive && styles.inactive]}>
                  <View style={styles.outletTop}>
                    <View style={[styles.iconBox, { backgroundColor: "#eef2ff" }]}>
                      <Store size={20} color="#4f39f6" />
                    </View>
                    <View style={styles.flex}>
                      <View style={styles.nameRow}>
                        <Text style={[styles.cardName, styles.flexShrink]} numberOfLines={1}>
                          {outlet.restaurantName}
                        </Text>
                        <View style={[styles.badge, { backgroundColor: badge.bg }]}>
                          <Text style={[styles.badgeText, { color: badge.fg }]}>{badge.label}</Text>
                        </View>
                      </View>
                      <Text style={styles.cardSub} numberOfLines={2}>
                        {outlet.location?.formattedAddress || outlet.addressLine1 || "No address"}
                      </Text>
                      <Text style={styles.cardSub} numberOfLines={1}>
                        {[outlet.franchiseLoginId || outlet.ownerEmail, outlet.ownerPhone || outlet.primaryContactNumber]
                          .filter(Boolean)
                          .join(" · ")}
                      </Text>
                    </View>
                    <View style={styles.earnRight}>
                      <Text style={styles.earnRightValue}>{money(earn?.earned)}</Text>
                      <Text style={styles.earnRightLabel}>earned</Text>
                    </View>
                  </View>

                  {pending ? (
                    <Text style={[styles.note, { backgroundColor: "#fffbeb", color: "#973c00" }]}>
                      Waiting for admin approval. The outlet cannot log in or receive orders until it is approved. You can
                      still open it to set up the menu and timings.
                    </Text>
                  ) : null}
                  {rejected ? (
                    <Text style={[styles.note, { backgroundColor: tw.red50, color: "#9f0712" }]}>
                      Rejected by admin{outlet.rejectionReason ? `: ${outlet.rejectionReason}` : "."} Edit the outlet details
                      to resubmit it for approval.
                    </Text>
                  ) : null}

                  <View style={styles.actions}>
                    <ActionButton
                      variant="solid"
                      icon={ExternalLink}
                      label="Open"
                      busy={busy}
                      disabled={busy || inactive || rejected}
                      onPress={() => openOutlet(outlet)}
                    />
                    <ActionButton
                      icon={Pencil}
                      label="Edit"
                      disabled={busy}
                      onPress={() => setModal({ open: true, outlet })}
                    />
                    <ActionButton icon={Copy} label="Copy menu" disabled={busy} onPress={() => copyMenu(outlet)} />
                    <ActionButton
                      icon={Power}
                      label={inactive ? "Activate" : "Deactivate"}
                      disabled={busy}
                      onPress={() => toggleActive(outlet)}
                    />
                    <ActionButton
                      variant="danger"
                      icon={Trash2}
                      label="Remove"
                      disabled={busy}
                      onPress={() => removeOutlet(outlet)}
                    />
                  </View>
                </View>
              );
            })}
          </>
        )}
      </ScrollView>

      <OutletFormSheet open={modal.open} outlet={modal.outlet} onClose={closeModal} onSaved={onOutletSaved} />
    </View>
  );
}

export default withProtected(HubOutletsScreen);

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: tw.gray100 },
  flex: { flex: 1, minWidth: 0 },
  flexShrink: { flexShrink: 1 },
  header: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 16,
    paddingVertical: 12,
    backgroundColor: "#ffffff",
    boxShadow: "0px 1px 2px rgba(0,0,0,0.05)",
  },
  backBtn: { padding: 6, borderRadius: 9999 },
  title: { flex: 1, fontSize: 16, fontWeight: "700", color: tw.gray900 },
  addBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 9999,
    backgroundColor: PRIMARY,
  },
  addText: { fontSize: 12, fontWeight: "700", color: "#ffffff" },
  content: { padding: 16, gap: 16 },
  earnCard: { borderRadius: 24, padding: 20, boxShadow: "0px 10px 15px -3px rgba(0,0,0,0.1)" },
  earnLabelRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  earnLabel: { fontSize: 12, fontWeight: "600", color: "rgba(255,255,255,0.8)" },
  earnTotal: { marginTop: 4, fontSize: 30, fontWeight: "900", color: "#ffffff" },
  earnGrid: { marginTop: 12, flexDirection: "row", gap: 8 },
  earnCell: { flex: 1, alignItems: "center", paddingVertical: 8, borderRadius: 12, backgroundColor: "rgba(255,255,255,0.15)" },
  earnCellValue: { fontSize: 11, fontWeight: "700", color: "#ffffff" },
  earnCellLabel: { fontSize: 11, color: "rgba(255,255,255,0.75)" },
  loading: { alignItems: "center", paddingVertical: 40 },
  card: { borderRadius: 16, padding: 16, backgroundColor: "#ffffff", boxShadow: "0px 1px 2px rgba(0,0,0,0.05)" },
  inactive: { opacity: 0.7 },
  mainRow: { flexDirection: "row", alignItems: "center", gap: 12 },
  iconBox: { padding: 10, borderRadius: 12 },
  cardName: { fontSize: 14, fontWeight: "700", color: tw.gray900 },
  cardSub: { marginTop: 2, fontSize: 11, lineHeight: 15, color: tw.gray500 },
  earnRight: { alignItems: "flex-end" },
  earnRightValue: { fontSize: 14, fontWeight: "700", color: tw.gray900 },
  earnRightLabel: { fontSize: 10, color: tw.gray500 },
  emptyCard: {
    alignItems: "center",
    padding: 32,
    borderRadius: 16,
    borderWidth: 1,
    borderStyle: "dashed",
    borderColor: tw.gray300,
    backgroundColor: "#ffffff",
  },
  emptyTitle: { marginTop: 8, fontSize: 14, fontWeight: "600", color: tw.gray700 },
  emptyText: { marginTop: 4, fontSize: 12, color: tw.gray500, textAlign: "center" },
  outletTop: { flexDirection: "row", alignItems: "flex-start", gap: 12 },
  nameRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  badge: { paddingHorizontal: 8, paddingVertical: 2, borderRadius: 9999 },
  badgeText: { fontSize: 9, fontWeight: "900" },
  note: { marginTop: 12, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 12, fontSize: 11, lineHeight: 16 },
  actions: { marginTop: 12, flexDirection: "row", flexWrap: "wrap", gap: 8 },
  action: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 9999,
    borderWidth: 1,
  },
  actionSolid: { backgroundColor: PRIMARY, borderColor: PRIMARY },
  actionOutline: { borderColor: tw.gray300 },
  actionDanger: { borderColor: "#ffc9c9" },
  actionText: { fontSize: 12, fontWeight: "700" },
  disabled: { opacity: 0.5 },
  sheetHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 20,
    paddingTop: 20,
    paddingBottom: 8,
  },
  sheetTitle: { fontSize: 18, fontWeight: "700", color: tw.gray900 },
  closeBtn: { padding: 6, borderRadius: 9999 },
  sheetBody: { paddingHorizontal: 20, paddingBottom: 20, gap: 12 },
  fieldLabel: { marginBottom: 4, fontSize: 12, fontWeight: "600", color: tw.gray600 },
  optional: { fontSize: 12, fontWeight: "400", color: tw.gray400 },
  input: {
    width: "100%",
    borderRadius: 12,
    borderWidth: 1,
    borderColor: tw.gray300,
    backgroundColor: "#ffffff",
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
    color: tw.gray900,
  },
  twoCol: { flexDirection: "row", gap: 12 },
  col: { flex: 1 },
  submit: {
    marginTop: 8,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    paddingVertical: 12,
    borderRadius: 16,
    backgroundColor: PRIMARY,
  },
  submitText: { fontSize: 14, fontWeight: "700", color: "#ffffff" },
});
