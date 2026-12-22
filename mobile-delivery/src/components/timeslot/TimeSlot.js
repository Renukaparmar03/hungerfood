// DeliveryV2/components/TimeSlot.jsx: time slot (schedule) mode. useTimeSlot loads the state, refreshes
// every minute and takes the rider offline locally when the server already did (slot ended, no active
// order). SlotSwitch, WeeklySlotModal (Mon-Sun, one slot a day), TodaySlotModal (today's times only,
// max 2 edits a day), TimeSlotHeaderControl (feed header pill) and OutsideSlotPopup (go-online refused).
// The theme repaints the web's emerald accents with the primary, so they are pink here.
import DateTimePicker, { DateTimePickerAndroid } from "@react-native-community/datetimepicker";
import { Clock, X } from "lucide-react-native";
import { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, Animated, Platform, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { editTodayTimeSlot, getTimeSlot, saveTimeSlot } from "../../api/duty";
import { useDelivery } from "../../context/DeliveryContext";
import useLatest from "../../hooks/useLatest";
import { useTheme } from "../../theme/ThemeContext";
import { tw } from "../../theme/tokens";
import { BottomSheet } from "../ui/Sheet";
import Text from "../ui/Text";
import { toast } from "../ui/Toast";

// Monday first for display; value = JS weekday (0 = Sunday).
export const WEEK_DAYS = [
  { day: 1, label: "Monday" },
  { day: 2, label: "Tuesday" },
  { day: 3, label: "Wednesday" },
  { day: 4, label: "Thursday" },
  { day: 5, label: "Friday" },
  { day: 6, label: "Saturday" },
  { day: 0, label: "Sunday" },
];

const DEFAULT_START = "09:00";
const DEFAULT_END = "18:00";

export const formatSlotTime = (hhmm) => {
  const match = /^(\d{2}):(\d{2})$/.exec(hhmm || "");
  if (!match) return hhmm || "";
  let h = Number(match[1]);
  const suffix = h >= 12 ? "PM" : "AM";
  h = h % 12 || 12;
  return `${h}:${match[2]} ${suffix}`;
};

const toDate = (hhmm) => {
  const [h, m] = String(hhmm || DEFAULT_START).split(":").map(Number);
  const d = new Date();
  d.setHours(Number.isFinite(h) ? h : 9, Number.isFinite(m) ? m : 0, 0, 0);
  return d;
};
const toHHmm = (date) => `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;

/** Error code from an ApiError (OUTSIDE_TIME_SLOT, NO_SLOT_TODAY, ACTIVE_ORDER). */
export const slotErrorCode = (error) => error?.data?.code || null;

/**
 * Loads time-slot state, refreshes every minute and keeps the local online flag in sync when the
 * server took the rider offline (slot ended, no active order). {state, loading, refresh, setState}.
 */
export function useTimeSlot() {
  const { isOnline, goOffline } = useDelivery();
  const [state, setState] = useState(null);
  const [loading, setLoading] = useState(true);
  const mounted = useRef(true);
  const onlineRef = useLatest(isOnline);
  const goOfflineRef = useLatest(goOffline);

  const refresh = useCallback(async () => {
    try {
      const res = await getTimeSlot();
      const data = res?.data || null;
      if (!mounted.current) return data;
      setState(data);
      if (data?.enabled && onlineRef.current) {
        const serverOffline = data.availabilityStatus !== "online";
        const mustBeOffline = !data.withinSlot && !data.hasActiveOrder;
        if (serverOffline || mustBeOffline) goOfflineRef.current?.({ notifyServer: false });
      }
      return data;
    } catch {
      return null;
    } finally {
      if (mounted.current) setLoading(false);
    }
  }, [onlineRef, goOfflineRef]);

  useEffect(() => {
    mounted.current = true;
    refresh();
    const id = setInterval(refresh, 60 * 1000);
    return () => {
      mounted.current = false;
      clearInterval(id);
    };
  }, [refresh]);

  return { state, loading, refresh, setState };
}

function SlotSheet({ visible, title, onClose, children }) {
  return (
    <BottomSheet visible={visible} onClose={onClose} maxHeight="88%" style={styles.sheet}>
      <View style={styles.sheetHead}>
        <View style={styles.sheetTitleRow}>
          <Clock size={16} color={tw.gray900} />
          <Text style={styles.sheetTitle}>{title}</Text>
        </View>
        <Pressable onPress={onClose} hitSlop={8} style={styles.closeBtn} accessibilityLabel="Close">
          <X size={20} color={tw.gray600} />
        </Pressable>
      </View>
      <ScrollView contentContainerStyle={styles.sheetBody} keyboardShouldPersistTaps="handled">
        {children}
      </ScrollView>
    </BottomSheet>
  );
}

/** Small on/off switch used in the feed header and on Profile (w-11 h-6). */
export function SlotSwitch({ checked, onChange, disabled }) {
  const { colors } = useTheme();
  const [x] = useState(() => new Animated.Value(checked ? 1 : 0));
  useEffect(() => {
    Animated.timing(x, { toValue: checked ? 1 : 0, duration: 150, useNativeDriver: true }).start();
  }, [checked, x]);
  return (
    <Pressable
      accessibilityRole="switch"
      accessibilityState={{ checked: Boolean(checked), disabled }}
      disabled={disabled}
      onPress={() => onChange(!checked)}
      hitSlop={6}
      style={[styles.switch, { backgroundColor: checked ? colors.primary : tw.gray300 }, disabled && styles.dim]}
    >
      <Animated.View
        style={[styles.knob, { transform: [{ translateX: x.interpolate({ inputRange: [0, 1], outputRange: [0, 20] }) }] }]}
      />
    </Pressable>
  );
}

/** A time field (web <input type="time">): opens the system time picker. */
function TimeField({ value, onChange, large = false }) {
  const [iosOpen, setIosOpen] = useState(false);
  const open = () => {
    if (Platform.OS === "android") {
      DateTimePickerAndroid.open({
        value: toDate(value),
        mode: "time",
        is24Hour: false,
        onChange: (event, date) => {
          if (event.type === "set" && date) onChange(toHHmm(date));
        },
      });
    } else {
      setIosOpen((v) => !v);
    }
  };
  return (
    <View style={styles.flex1}>
      <Pressable onPress={open} style={[styles.timeField, large && styles.timeFieldLarge]}>
        <Text style={styles.timeText}>{formatSlotTime(value)}</Text>
      </Pressable>
      {iosOpen ? (
        <DateTimePicker
          value={toDate(value)}
          mode="time"
          display="spinner"
          onChange={(_e, date) => date && onChange(toHHmm(date))}
        />
      ) : null}
    </View>
  );
}

function PrimaryButton({ label, onPress, busy, disabled }) {
  const { colors } = useTheme();
  return (
    <Pressable
      onPress={onPress}
      disabled={busy || disabled}
      style={({ pressed }) => [
        styles.primaryBtn,
        { backgroundColor: colors.primary },
        (busy || disabled) && styles.dim,
        pressed && styles.pressed,
      ]}
    >
      {busy ? <ActivityIndicator size={16} color="#ffffff" /> : null}
      <Text style={styles.primaryBtnText}>{label}</Text>
    </Pressable>
  );
}

/** Mon–Sun weekly schedule editor (one slot per day). */
export function WeeklySlotModal({ isOpen, onClose, state, onSaved }) {
  const { colors } = useTheme();
  const [rows, setRows] = useState({});
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    const next = {};
    WEEK_DAYS.forEach(({ day }) => {
      const found = (state?.weeklySlots || []).find((s) => s.day === day);
      next[day] = found
        ? { on: true, start: found.start, end: found.end }
        : { on: false, start: DEFAULT_START, end: DEFAULT_END };
    });
    setRows(next);
  }, [isOpen, state]);

  const update = (day, patch) => setRows((r) => ({ ...r, [day]: { ...r[day], ...patch } }));

  const copyToAll = (day) => {
    const src = rows[day];
    setRows(() => {
      const next = {};
      WEEK_DAYS.forEach(({ day: d }) => {
        next[d] = { on: true, start: src.start, end: src.end };
      });
      return next;
    });
  };

  const save = async () => {
    const weeklySlots = WEEK_DAYS.filter(({ day }) => rows[day]?.on).map(({ day }) => ({
      day,
      start: rows[day].start,
      end: rows[day].end,
    }));
    for (const s of weeklySlots) {
      if (!s.start || !s.end || s.end <= s.start) {
        const label = WEEK_DAYS.find((d) => d.day === s.day)?.label;
        toast.error(`${label}: end time must be after start time`);
        return;
      }
    }
    try {
      setSaving(true);
      const res = await saveTimeSlot({ weeklySlots });
      toast.success("Time slots saved");
      onSaved?.(res?.data);
      onClose();
    } catch (error) {
      toast.error(error?.message || "Failed to save time slots");
    } finally {
      setSaving(false);
    }
  };

  return (
    <SlotSheet visible={isOpen} title="Weekly Time Slots" onClose={onClose}>
      <Text style={styles.note}>
        {"Set the time you will be online each day. Leave a day off if you don't want to work. Today's slot can't be changed from here — use \"Edit today's slot\"."}
      </Text>
      <View style={styles.dayList}>
        {WEEK_DAYS.map(({ day, label }) => {
          const row = rows[day];
          if (!row) return null;
          return (
            <View key={day} style={styles.dayCard}>
              <View style={styles.dayHead}>
                <Text style={styles.dayLabel}>{label}</Text>
                <SlotSwitch checked={row.on} onChange={(v) => update(day, { on: v })} />
              </View>
              {row.on ? (
                <View style={styles.timeRow}>
                  <TimeField value={row.start} onChange={(start) => update(day, { start })} />
                  <Text style={styles.to}>to</Text>
                  <TimeField value={row.end} onChange={(end) => update(day, { end })} />
                  <Pressable onPress={() => copyToAll(day)} hitSlop={6}>
                    <Text style={[styles.copyAll, { color: colors.primary }]}>Copy to all</Text>
                  </Pressable>
                </View>
              ) : null}
            </View>
          );
        })}
      </View>
      <PrimaryButton label="Save schedule" onPress={save} busy={saving} />
    </SlotSheet>
  );
}

/** Edit only the times of today's slot (max 2 times a day). */
export function TodaySlotModal({ isOpen, onClose, state, onSaved, reason }) {
  const [start, setStart] = useState(DEFAULT_START);
  const [end, setEnd] = useState(DEFAULT_END);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (isOpen && state?.today) {
      setStart(state.today.start);
      setEnd(state.today.end);
    }
  }, [isOpen, state]);

  const editsLeft = state?.editsLeft ?? 0;
  const maxEdits = state?.maxEditsPerDay ?? 2;
  const hasToday = Boolean(state?.today);

  const save = async () => {
    if (!start || !end || end <= start) {
      toast.error("End time must be after start time");
      return;
    }
    try {
      setSaving(true);
      const res = await editTodayTimeSlot(start, end);
      toast.success("Today's slot updated");
      onSaved?.(res?.data);
      onClose();
    } catch (error) {
      toast.error(error?.message || "Failed to update slot");
    } finally {
      setSaving(false);
    }
  };

  return (
    <SlotSheet visible={isOpen} title="Edit today's time slot" onClose={onClose}>
      {reason ? <Text style={styles.reason}>{reason}</Text> : null}
      {!hasToday ? (
        <Text style={styles.body}>
          {"You have no slot set for today. Add today's day in your weekly Time Slot schedule (Profile → Time Slot)."}
        </Text>
      ) : editsLeft <= 0 ? (
        <Text style={styles.body}>
          You have used all {maxEdits} edits for today. Your next slot starts on your next scheduled day.
        </Text>
      ) : (
        <>
          <Text style={styles.note}>
            Change the time only. Edits left today: <Text style={styles.bold}>{editsLeft}</Text> of {maxEdits}. This
            change applies to today only.
          </Text>
          <View style={styles.timeRow}>
            <TimeField value={start} onChange={setStart} large />
            <Text style={styles.to}>to</Text>
            <TimeField value={end} onChange={setEnd} large />
          </View>
          <PrimaryButton label="Update slot" onPress={save} busy={saving} />
        </>
      )}
    </SlotSheet>
  );
}

/** Compact control for the feed header: switch + today's slot (tap to edit). */
export function TimeSlotHeaderControl({ timeSlot, onOpenWeekly, onOpenToday }) {
  const { state, refresh, setState } = timeSlot;
  const [busy, setBusy] = useState(false);
  if (!state) return null;

  const toggle = async (next) => {
    if (next && !(state.weeklySlots || []).length) {
      onOpenWeekly?.();
      return;
    }
    try {
      setBusy(true);
      const res = await saveTimeSlot({ enabled: next });
      setState((prev) => ({ ...prev, ...(res?.data || {}) }));
      await refresh();
    } catch (error) {
      toast.error(error?.message || "Failed to update time slot mode");
    } finally {
      setBusy(false);
    }
  };

  const label = !state.enabled
    ? "Time Slot"
    : state.today
      ? `${formatSlotTime(state.today.start)} - ${formatSlotTime(state.today.end)}`
      : "No slot today";

  return (
    <View style={styles.headerPill}>
      <Pressable
        onPress={() => (state.enabled ? onOpenToday?.() : onOpenWeekly?.())}
        style={styles.headerPillBtn}
        hitSlop={6}
      >
        <Clock size={12} color="#ffffff" />
        <Text style={styles.headerPillText}>{label}</Text>
      </Pressable>
      <SlotSwitch checked={state.enabled} onChange={toggle} disabled={busy} />
    </View>
  );
}

/** Popup shown when the rider tries to go online outside the slot. */
export function OutsideSlotPopup({ isOpen, onClose, state, onEdit }) {
  const today = state?.today;
  return (
    <SlotSheet visible={isOpen} title="Outside your time slot" onClose={onClose}>
      <Text style={styles.body}>
        {today
          ? `Your time slot today is ${formatSlotTime(today.start)} - ${formatSlotTime(today.end)}. You can go online only inside your slot.`
          : "You have no time slot set for today, so you can't go online."}
      </Text>
      <PrimaryButton label={today ? "Edit your current time slot" : "Set your time slot"} onPress={onEdit} />
    </SlotSheet>
  );
}

const styles = StyleSheet.create({
  flex1: { flex: 1 },
  dim: { opacity: 0.6 },
  pressed: { transform: [{ scale: 0.98 }] },
  sheet: { borderTopLeftRadius: 24, borderTopRightRadius: 24, overflow: "hidden" },
  sheetHead: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 20,
    paddingVertical: 16,
    borderBottomWidth: 1,
    borderBottomColor: tw.gray100,
  },
  sheetTitleRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  sheetTitle: { fontSize: 16, fontWeight: "900", color: tw.gray900 },
  closeBtn: { padding: 6, borderRadius: 9999 },
  sheetBody: { padding: 20 },
  note: { fontSize: 12, lineHeight: 17, color: tw.gray500, marginBottom: 16 },
  body: { fontSize: 14, lineHeight: 20, color: tw.gray700 },
  bold: { fontSize: 12, fontWeight: "700", color: tw.gray700 },
  reason: {
    fontSize: 14,
    lineHeight: 20,
    color: "#b45309",
    backgroundColor: "#fffbeb",
    borderRadius: 12,
    padding: 12,
    marginBottom: 16,
  },
  dayList: { gap: 12 },
  dayCard: { borderRadius: 16, borderWidth: 1, borderColor: tw.gray200, padding: 12 },
  dayHead: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  dayLabel: { fontSize: 14, fontWeight: "700", color: tw.gray900 },
  timeRow: { marginTop: 12, flexDirection: "row", alignItems: "center", gap: 8 },
  timeField: {
    borderWidth: 1,
    borderColor: tw.gray300,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 8,
    backgroundColor: "#ffffff",
  },
  timeFieldLarge: { paddingVertical: 10 },
  timeText: { fontSize: 14, color: tw.gray900 },
  to: { fontSize: 12, color: tw.gray400 },
  copyAll: { fontSize: 10, fontWeight: "700", textDecorationLine: "underline" },
  primaryBtn: {
    marginTop: 20,
    paddingVertical: 12,
    borderRadius: 16,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  primaryBtnText: { fontSize: 14, fontWeight: "900", color: "#ffffff" },
  switch: { width: 44, height: 24, borderRadius: 9999, padding: 2, justifyContent: "center" },
  knob: {
    width: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: "#ffffff",
    boxShadow: "0px 1px 3px rgba(0,0,0,0.2)",
  },
  headerPill: {
    alignSelf: "flex-start",
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: "rgba(255,255,255,0.15)",
    borderRadius: 9999,
    paddingLeft: 12,
    paddingRight: 8,
    paddingVertical: 4,
  },
  headerPillBtn: { flexDirection: "row", alignItems: "center", gap: 4 },
  headerPillText: { fontSize: 10, fontWeight: "900", textTransform: "uppercase", letterSpacing: 0.25, color: "#ffffff" },
});
