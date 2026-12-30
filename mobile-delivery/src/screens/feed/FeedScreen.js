// Feed tab = DeliveryHomeV2 with tab="feed": the coloured top header + status strip, then either the
// live map (online) with its FABs and the "Location unavailable" card, or the offline hero.
// Going online follows the web: GPS fix (else "Please enable your GPS for current location") ->
// "Verify Identity" selfie + address -> PATCH availability (DeliveryContext.goOnline). Native adds the
// explain-then-ask step for background location before tracking starts (user decision A).
// Time slot mode (components/timeslot): the header pill, going online only inside today's slot
// (else OutsideSlotPopup), and going offline only once the server accepts it (no active order).
// The order panels (offer, pickup, drop, verification, summary) are shell overlays
// (components/shell/ShellOverlays). Not ported: the Play/simulation FAB, the SIM button and the
// "Navigation2" FAB (it only switched the web map to one-finger "greedy" gestures, native default).
import { Minus, Plus, RotateCw, Target } from "lucide-react-native";
import { useCallback, useEffect, useRef, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { getProfile } from "../../api/auth";
import { updateOnlineStatus } from "../../api/duty";
import { getEmergencyHelp } from "../../api/profile";
import Spinner from "../../components/content/Spinner";
import FeedHeader from "../../components/feed/FeedHeader";
import { EmergencySheet, NotificationsSheet } from "../../components/feed/FeedSheets";
import LiveMap from "../../components/feed/LiveMap";
import OfflineHero from "../../components/feed/OfflineHero";
import PhotoUploadModal from "../../components/feed/PhotoUploadModal";
import RescueHoldCard from "../../components/feed/RescueHoldCard";
import useNotificationInbox from "../../components/feed/useNotificationInbox";
import { setModalMinimized, useShellState } from "../../components/shell/shellStore";
import {
  OutsideSlotPopup,
  slotErrorCode,
  TimeSlotHeaderControl,
  TodaySlotModal,
  useTimeSlot,
  WeeklySlotModal,
} from "../../components/timeslot/TimeSlot";
import Screen from "../../components/ui/Screen";
import Text from "../../components/ui/Text";
import { toast } from "../../components/ui/Toast";
import { useDelivery } from "../../context/DeliveryContext";
import { recoverPendingShiftSelfie } from "../../lib/shift";
import { tw } from "../../theme/tokens";

const EMPTY_NUMBERS = { medicalEmergency: "", accidentHelpline: "", contactPolice: "", insurance: "", teamLeader: "" };

export default function FeedScreen() {
  const {
    isOnline,
    goingOnline,
    prepareGoOnline,
    goOnline,
    goOffline,
    locationError,
    activeOrder,
    visibleOffer,
    refreshAcceptedOrders,
    hydrateAvailableOrders,
    openAcceptedOrder,
    distanceToTarget,
    eta,
    cashLimitNotice,
    setActivePolyline,
  } = useDelivery();
  const { showVerification } = useShellState();
  const inbox = useNotificationInbox({ limit: 20 });
  const timeSlot = useTimeSlot();
  const [showWeeklySlot, setShowWeeklySlot] = useState(false);
  const [showTodaySlot, setShowTodaySlot] = useState(false);
  const [showOutsideSlot, setShowOutsideSlot] = useState(false);
  const [headerHeight, setHeaderHeight] = useState(0);

  const [profileImage, setProfileImage] = useState(null);
  const [emergencyNumbers, setEmergencyNumbers] = useState(EMPTY_NUMBERS);
  const [showEmergency, setShowEmergency] = useState(false);
  const [showNotifications, setShowNotifications] = useState(false);
  const [showPhotoModal, setShowPhotoModal] = useState(false);
  const [recoveredSelfie, setRecoveredSelfie] = useState(null); // D3: selfie taken before a restart
  const [checkingGps, setCheckingGps] = useState(false);
  const [zoom, setZoom] = useState(14);
  const [refreshing, setRefreshing] = useState(false);

  // Food Rescue: once the held food is sold, the buyer's order becomes this rider's trip.
  const handleRescueSold = useCallback(async () => {
    try {
      const orders = await refreshAcceptedOrders();
      if (!activeOrder && orders?.length > 0) openAcceptedOrder(orders[0]);
    } catch {
      /* the regular sync catches up */
    }
  }, [activeOrder, openAcceptedOrder, refreshAcceptedOrders]);
  const mapRef = useRef(null);

  // Emergency numbers + profile photo (web "Navbar Data Fetch").
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);
  const loadNavbarData = useCallback(
    () =>
      Promise.all([getEmergencyHelp(), getProfile()])
        .then(([emergencyRes, profileRes]) => {
          if (!mountedRef.current) return;
          if (emergencyRes?.success && emergencyRes.data) setEmergencyNumbers({ ...EMPTY_NUMBERS, ...emergencyRes.data });
          const profile = profileRes?.data?.profile;
          if (profileRes?.success && profile) setProfileImage(profile.profileImage?.url || profile.documents?.photo || null);
        })
        .catch(() => {}),
    [],
  );
  useEffect(() => {
    loadNavbarData();
  }, [loadNavbarData]);

  // Manual refresh (the map has no list to pull): orders + offers, time slot, inbox, navbar data.
  const handleRefresh = async () => {
    if (refreshing) return;
    setRefreshing(true);
    try {
      await Promise.all([
        isOnline ? hydrateAvailableOrders() : refreshAcceptedOrders().catch(() => {}),
        timeSlot.refresh(),
        Promise.resolve(inbox.refresh()).catch(() => {}),
        loadNavbarData(),
      ]);
    } finally {
      if (mountedRef.current) setRefreshing(false);
    }
  };

  // Bug D3: Android killed the app while the shift-selfie camera was open. Reopen "Verify Identity"
  // with the photo the rider took, so going online does not loop back to the camera.
  useEffect(() => {
    let alive = true;
    recoverPendingShiftSelfie().then((shot) => {
      if (!alive || !shot) return;
      setRecoveredSelfie(shot);
      setShowPhotoModal(true);
    });
    return () => {
      alive = false;
    };
  }, []);


  const handleToggle = async () => {
    if (checkingGps) return;
    if (isOnline) {
      // Going offline is allowed only with no active order: the server decides first.
      setCheckingGps(true);
      try {
        await updateOnlineStatus(false);
        await goOffline({ notifyServer: false });
      } catch (error) {
        toast.error(error?.message || "Complete your current order(s) before going offline.");
      } finally {
        setCheckingGps(false);
      }
      return;
    }
    setCheckingGps(true);
    try {
      // Time-slot check and GPS fix in parallel (they used to run one after the other).
      const [slotResult, fixResult] = await Promise.allSettled([timeSlot.refresh(), prepareGoOnline()]);
      const slotState = (slotResult.status === "fulfilled" && slotResult.value) || timeSlot.state;
      // Time-slot mode: cannot go online outside today's slot.
      if (slotState?.enabled && !slotState.canGoOnline) {
        setShowOutsideSlot(true);
        return;
      }
      if (fixResult.status === "rejected") throw fixResult.reason;
      setRecoveredSelfie(null);
      setShowPhotoModal(true);
    } catch (error) {
      toast.error(
        error?.code === "DISCLOSURE_DECLINED"
          ? "Location consent is needed to go online."
          : "Please enable your GPS for current location",
      );
    } finally {
      setCheckingGps(false);
    }
  };

  const handleUpload = async (base64, address, coords) => {
    try {
      await goOnline({ selfieBase64: base64, address, coords });
      setShowPhotoModal(false);
      setRecoveredSelfie(null);
    } catch (error) {
      const code = slotErrorCode(error);
      if (code === "OUTSIDE_TIME_SLOT" || code === "NO_SLOT_TODAY") {
        setShowPhotoModal(false);
        setShowOutsideSlot(true);
        timeSlot.refresh();
      } else {
        toast.error(error?.message || "Failed to start shift. Please try again.");
      }
    }
  };

  const handleMapClick = () => {
    if (activeOrder || visibleOffer || showVerification) setModalMinimized(true);
  };

  // Floating cards sit just below the header, whose height varies (safe area, time-slot row, cash alert).
  const overlayTop = headerHeight ? { top: headerHeight + 12 } : null;

  return (
    <Screen edges={[]} background="#ffffff" statusBarStyle="light">
      <View style={styles.body}>
        {isOnline ? (
          <>
            <LiveMap mapRef={mapRef} onMapClick={handleMapClick} onPolylineReceived={setActivePolyline} zoom={zoom} />

            {locationError ? (
              <View style={[styles.locError, overlayTop]}>
                <Text style={styles.locErrorTitle}>Location unavailable</Text>
                <Text style={styles.locErrorText}>{locationError}</Text>
              </View>
            ) : null}

            <RescueHoldCard style={[styles.rescueCard, overlayTop]} onSold={handleRescueSold} />

            <View style={styles.fabs}>
              <Pressable
                onPress={handleRefresh}
                disabled={refreshing}
                style={({ pressed }) => [styles.refreshFab, pressed && styles.pressed]}
                accessibilityLabel="Refresh"
              >
                {refreshing ? <Spinner size={20} color={tw.gray900} /> : <RotateCw size={20} color={tw.gray900} strokeWidth={2.5} />}
              </Pressable>
              <View style={styles.zoomBox}>
                <Pressable
                  onPress={() => setZoom((z) => Math.min(22, z + 1))}
                  style={({ pressed }) => [styles.zoomBtn, styles.zoomDivider, pressed && styles.pressed]}
                  accessibilityLabel="Zoom in"
                >
                  <Plus size={20} color={tw.gray900} strokeWidth={2.75} />
                </Pressable>
                <Pressable
                  onPress={() => setZoom((z) => Math.max(8, z - 1))}
                  style={({ pressed }) => [styles.zoomBtn, pressed && styles.pressed]}
                  accessibilityLabel="Zoom out"
                >
                  <Minus size={20} color={tw.gray900} strokeWidth={2.75} />
                </Pressable>
              </View>
              <Pressable
                onPress={() => mapRef.current?.centerOnRider()}
                style={({ pressed }) => [styles.fab, pressed && styles.pressed]}
                accessibilityLabel="Centre on my location"
              >
                <Target size={28} color={tw.gray900} />
              </Pressable>
            </View>
          </>
        ) : (
          <OfflineHero />
        )}
      </View>

      <FeedHeader
        profileImage={profileImage}
        isOnline={isOnline}
        onToggle={handleToggle}
        toggleBusy={checkingGps || goingOnline}
        unreadCount={inbox.unreadCount}
        onEmergency={() => setShowEmergency(true)}
        onNotifications={() => setShowNotifications(true)}
        activeOrder={activeOrder}
        distanceToTarget={distanceToTarget}
        eta={eta}
        teamLeader={emergencyNumbers.teamLeader}
        cashLimitNotice={cashLimitNotice}
        onLayout={(e) => setHeaderHeight(Math.round(e.nativeEvent.layout.height))}
        timeSlotControl={
          <TimeSlotHeaderControl
            timeSlot={timeSlot}
            onOpenWeekly={() => setShowWeeklySlot(true)}
            onOpenToday={() => setShowTodaySlot(true)}
          />
        }
      />

      <WeeklySlotModal
        isOpen={showWeeklySlot}
        onClose={() => setShowWeeklySlot(false)}
        state={timeSlot.state}
        onSaved={() => timeSlot.refresh()}
      />
      <TodaySlotModal
        isOpen={showTodaySlot}
        onClose={() => setShowTodaySlot(false)}
        state={timeSlot.state}
        onSaved={(data) => {
          if (data) timeSlot.setState(data);
          timeSlot.refresh();
        }}
      />
      <OutsideSlotPopup
        isOpen={showOutsideSlot}
        onClose={() => setShowOutsideSlot(false)}
        state={timeSlot.state}
        onEdit={() => {
          setShowOutsideSlot(false);
          if (timeSlot.state?.today) setShowTodaySlot(true);
          else setShowWeeklySlot(true);
        }}
      />

      <PhotoUploadModal
        isOpen={showPhotoModal}
        initialPhoto={recoveredSelfie}
        onClose={() => {
          setShowPhotoModal(false);
          setRecoveredSelfie(null);
        }}
        onUpload={handleUpload}
      />
      <EmergencySheet isOpen={showEmergency} onClose={() => setShowEmergency(false)} numbers={emergencyNumbers} />
      <NotificationsSheet isOpen={showNotifications} onClose={() => setShowNotifications(false)} inbox={inbox} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  body: { ...StyleSheet.absoluteFill },
  locError: {
    position: "absolute",
    top: 180,
    left: 16,
    right: 16,
    zIndex: 110,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: "#ffc9c9",
    backgroundColor: "rgba(255,255,255,0.95)",
    paddingHorizontal: 16,
    paddingVertical: 12,
    boxShadow: "0px 20px 25px -5px rgba(0,0,0,0.1)",
  },
  rescueCard: { position: "absolute", top: 170, left: 12, right: 12, zIndex: 115 },
  locErrorTitle: { fontSize: 10, fontWeight: "900", textTransform: "uppercase", letterSpacing: 1, color: "#e7000b" },
  locErrorText: { marginTop: 4, fontSize: 12, fontWeight: "600", color: tw.gray700 },
  fabs: { position: "absolute", right: 16, bottom: 112, gap: 16, zIndex: 120, alignItems: "flex-end" },
  zoomBox: {
    backgroundColor: "#ffffff",
    borderRadius: 16,
    borderWidth: 1,
    borderColor: tw.gray200,
    overflow: "hidden",
    boxShadow: "0px 25px 50px -12px rgba(0,0,0,0.25)",
  },
  zoomBtn: { padding: 12 },
  zoomDivider: { borderBottomWidth: 1, borderBottomColor: tw.gray100 },
  refreshFab: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: "#ffffff",
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: tw.gray200,
    boxShadow: "0px 25px 50px -12px rgba(0,0,0,0.25)",
  },
  fab: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: "#ffffff",
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: tw.gray100,
    boxShadow: "0px 25px 50px -12px rgba(0,0,0,0.25)",
  },
  pressed: { transform: [{ scale: 0.9 }] },
});
