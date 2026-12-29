import { useState, useEffect, useRef } from "react";
import { BellRing, Info, Loader2, Pause, Play, Trash2, Upload } from "lucide-react";
import { getMediaUrl } from "@/shared/utils/media.js";
import { toast } from "sonner";
import { adminAPI } from "@food/api";
import { setCachedSettings } from "@food/utils/businessSettings";

const TOGGLE_LABELS = {
  onlinePaymentOnly: "Online payment only",
  maintenanceMode: "Maintenance mode",
  customerRegistration: "Customer registration",
  restaurantRegistration: "Restaurant registration",
  deliveryRegistration: "Delivery partner registration",
};

export default function ToggleManagement() {
  const [loading, setLoading] = useState(true);
  const [savingField, setSavingField] = useState(null);

  const [toggles, setToggles] = useState({
    onlinePaymentOnly: false,
    maxCodAmount: 0,
    maintenanceMode: false,
    customerRegistration: true,
    restaurantRegistration: true,
    deliveryRegistration: true,
  });

  const [orderRing, setOrderRing] = useState({ restaurant: [], delivery: [] });

  const codSaveTimerRef = useRef(null);

  useEffect(() => {
    fetchBusinessSettings();
    return () => {
      if (codSaveTimerRef.current) clearTimeout(codSaveTimerRef.current);
    };
  }, []);

  const fetchBusinessSettings = async () => {
    try {
      setLoading(true);
      const response = await adminAPI.getBusinessSettings();
      const settings = response?.data?.data || response?.data;

      if (settings) {
        setToggles((prev) => ({
          ...prev,
          onlinePaymentOnly: settings.onlinePaymentOnly || false,
          maxCodAmount: settings.maxCodAmount || 0,
          maintenanceMode: settings.maintenanceMode || false,
          customerRegistration: settings.customerRegistration !== false,
          restaurantRegistration: settings.restaurantRegistration !== false,
          deliveryRegistration: settings.deliveryRegistration !== false,
        }));
        setOrderRing({
          restaurant: ringsOf(settings, "restaurant"),
          delivery: ringsOf(settings, "delivery"),
        });
      }
    } catch (error) {
      toast.error(error?.response?.data?.message || "Failed to load toggle settings");
    } finally {
      setLoading(false);
    }
  };

  const persistToggles = async (patch, fieldKey) => {
    setSavingField(fieldKey || null);
    try {
      const response = await adminAPI.updateBusinessToggles(patch);
      const updated = response?.data?.data || response?.data;
      if (updated) {
        setCachedSettings(updated);
        window.dispatchEvent(new CustomEvent("businessSettingsUpdated"));
      }
      if (fieldKey && TOGGLE_LABELS[fieldKey]) {
        toast.success(`${TOGGLE_LABELS[fieldKey]} updated`);
      } else if (fieldKey === "maxCodAmount") {
        toast.success("Max COD amount updated");
      }
    } catch (error) {
      await fetchBusinessSettings();
      toast.error(error?.response?.data?.message || "Failed to save toggle settings");
      throw error;
    } finally {
      setSavingField(null);
    }
  };

  const handleToggleChange = async (field) => {
    const nextValue = !toggles[field];
    setToggles((prev) => ({ ...prev, [field]: nextValue }));
    try {
      await persistToggles({ [field]: nextValue }, field);
    } catch {
      // state reverted in persistToggles via fetchBusinessSettings
    }
  };

  const handleInputChange = (field, value) => {
    setToggles((prev) => ({
      ...prev,
      [field]: value,
    }));

    if (field !== "maxCodAmount") return;

    if (codSaveTimerRef.current) clearTimeout(codSaveTimerRef.current);
    codSaveTimerRef.current = setTimeout(async () => {
      try {
        await persistToggles({ maxCodAmount: Number(value) || 0 }, "maxCodAmount");
      } catch {
        // handled in persistToggles
      }
    }, 600);
  };
  if (loading) {
    return (
      <div className="p-4 lg:p-6 bg-slate-50 min-h-screen flex items-center justify-center">
        <Loader2 className="w-8 h-8 animate-spin text-blue-600" />
      </div>
    );
  }

  const isSaving = (field) => savingField === field;

  return (
    <div className="p-4 lg:p-6 bg-slate-50 min-h-screen">
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3 mb-4">
        <div>
          <h1 className="text-xl lg:text-2xl font-bold text-slate-900">Toggle Management</h1>
          <p className="text-xs lg:text-sm text-slate-500 mt-1">
            Enable or disable system modules and features dynamically.
          </p>
        </div>

        <div className="bg-amber-50 border border-amber-200 rounded-lg px-4 py-3 flex items-start gap-3 max-w-md">
          <div className="mt-0.5">
            <Info className="w-4 h-4 text-amber-500" />
          </div>
          <div className="text-xs lg:text-sm text-slate-700">
            <p className="font-semibold text-amber-700 mb-0.5">Note</p>
            <p>Toggles save instantly when you switch them. Max COD amount saves automatically after you stop typing.</p>
          </div>
        </div>
      </div>

      <div className="space-y-4">
        <OrderRingCard orderRing={orderRing} onChange={setOrderRing} />

        <div className="bg-white rounded-lg shadow-sm border border-slate-200">
          <div className="px-4 py-4 border-b border-slate-100">
            <h3 className="text-sm font-semibold text-slate-900 mb-4">System Features</h3>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <div className="flex items-center justify-between border border-slate-100 p-4 rounded-xl bg-slate-50/50">
                <div>
                  <p className="text-sm font-semibold text-slate-800">Online Payment Only</p>
                  <p className="text-xs text-slate-500 mt-0.5">Disable Cash on Delivery globally</p>
                </div>
                <button
                  type="button"
                  disabled={isSaving("onlinePaymentOnly")}
                  onClick={() => handleToggleChange("onlinePaymentOnly")}
                  className={`relative inline-flex h-6 w-11 flex-shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none disabled:opacity-60 ${
                    toggles.onlinePaymentOnly ? "bg-blue-600" : "bg-slate-200"
                  }`}
                >
                  {isSaving("onlinePaymentOnly") ? (
                    <Loader2 className="absolute inset-0 m-auto h-3.5 w-3.5 animate-spin text-white" />
                  ) : (
                    <span
                      className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow ring-0 transition duration-200 ease-in-out ${
                        toggles.onlinePaymentOnly ? "translate-x-5" : "translate-x-0"
                      }`}
                    />
                  )}
                </button>
              </div>

              {!toggles.onlinePaymentOnly && (
                <div className="flex items-center justify-between border border-slate-100 p-4 rounded-xl bg-slate-50/50">
                  <div>
                    <p className="text-sm font-semibold text-slate-800">Max COD Amount</p>
                    <p className="text-xs text-slate-500 mt-0.5">Disable COD if order exceeds this amount (0 for no limit)</p>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-semibold text-slate-700">₹</span>
                    <input
                      type="number"
                      min="0"
                      value={toggles.maxCodAmount}
                      onChange={(e) => handleInputChange("maxCodAmount", e.target.value)}
                      className="w-24 px-3 py-1.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                    {isSaving("maxCodAmount") && <Loader2 className="w-4 h-4 animate-spin text-blue-600" />}
                  </div>
                </div>
              )}

              <div className="flex items-center justify-between border border-slate-100 p-4 rounded-xl bg-slate-50/50">
                <div>
                  <p className="text-sm font-semibold text-slate-800">Maintenance Mode</p>
                  <p className="text-xs text-slate-500 mt-0.5">Suspend all customer ordering temporarily</p>
                </div>
                <button
                  type="button"
                  disabled={isSaving("maintenanceMode")}
                  onClick={() => handleToggleChange("maintenanceMode")}
                  className={`relative inline-flex h-6 w-11 flex-shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none disabled:opacity-60 ${
                    toggles.maintenanceMode ? "bg-blue-600" : "bg-slate-200"
                  }`}
                >
                  {isSaving("maintenanceMode") ? (
                    <Loader2 className="absolute inset-0 m-auto h-3.5 w-3.5 animate-spin text-white" />
                  ) : (
                    <span
                      className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow ring-0 transition duration-200 ease-in-out ${
                        toggles.maintenanceMode ? "translate-x-5" : "translate-x-0"
                      }`}
                    />
                  )}
                </button>
              </div>

              <div className="flex items-center justify-between border border-slate-100 p-4 rounded-xl bg-slate-50/50">
                <div>
                  <p className="text-sm font-semibold text-slate-800">Customer Registration</p>
                  <p className="text-xs text-slate-500 mt-0.5">Allow new customers to sign up</p>
                </div>
                <button
                  type="button"
                  disabled={isSaving("customerRegistration")}
                  onClick={() => handleToggleChange("customerRegistration")}
                  className={`relative inline-flex h-6 w-11 flex-shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none disabled:opacity-60 ${
                    toggles.customerRegistration ? "bg-blue-600" : "bg-slate-200"
                  }`}
                >
                  {isSaving("customerRegistration") ? (
                    <Loader2 className="absolute inset-0 m-auto h-3.5 w-3.5 animate-spin text-white" />
                  ) : (
                    <span
                      className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow ring-0 transition duration-200 ease-in-out ${
                        toggles.customerRegistration ? "translate-x-5" : "translate-x-0"
                      }`}
                    />
                  )}
                </button>
              </div>

              <div className="flex items-center justify-between border border-slate-100 p-4 rounded-xl bg-slate-50/50">
                <div>
                  <p className="text-sm font-semibold text-slate-800">Restaurant Registration</p>
                  <p className="text-xs text-slate-500 mt-0.5">Allow new restaurants to join</p>
                </div>
                <button
                  type="button"
                  disabled={isSaving("restaurantRegistration")}
                  onClick={() => handleToggleChange("restaurantRegistration")}
                  className={`relative inline-flex h-6 w-11 flex-shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none disabled:opacity-60 ${
                    toggles.restaurantRegistration ? "bg-blue-600" : "bg-slate-200"
                  }`}
                >
                  {isSaving("restaurantRegistration") ? (
                    <Loader2 className="absolute inset-0 m-auto h-3.5 w-3.5 animate-spin text-white" />
                  ) : (
                    <span
                      className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow ring-0 transition duration-200 ease-in-out ${
                        toggles.restaurantRegistration ? "translate-x-5" : "translate-x-0"
                      }`}
                    />
                  )}
                </button>
              </div>

              <div className="flex items-center justify-between border border-slate-100 p-4 rounded-xl bg-slate-50/50">
                <div>
                  <p className="text-sm font-semibold text-slate-800">Delivery Partner Registration</p>
                  <p className="text-xs text-slate-500 mt-0.5">Allow new delivery riders to join</p>
                </div>
                <button
                  type="button"
                  disabled={isSaving("deliveryRegistration")}
                  onClick={() => handleToggleChange("deliveryRegistration")}
                  className={`relative inline-flex h-6 w-11 flex-shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none disabled:opacity-60 ${
                    toggles.deliveryRegistration ? "bg-blue-600" : "bg-slate-200"
                  }`}
                >
                  {isSaving("deliveryRegistration") ? (
                    <Loader2 className="absolute inset-0 m-auto h-3.5 w-3.5 animate-spin text-white" />
                  ) : (
                    <span
                      className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow ring-0 transition duration-200 ease-in-out ${
                        toggles.deliveryRegistration ? "translate-x-5" : "translate-x-0"
                      }`}
                    />
                  )}
                </button>
              </div>
            </div>
          </div>
        </div>

      </div>
    </div>
  );
}


const MAX_RINGS = 5;

const RING_APPS = [
  { id: "restaurant", title: "Restaurant App", desc: "Plays when a new order reaches the restaurant" },
  { id: "delivery", title: "Delivery App", desc: "Plays when a new order request reaches the rider" },
];

// A single ring uploaded before lists existed shows up as the first one (same as the backend).
function ringsOf(settings, app) {
  const list = settings?.orderRings?.[app] || [];
  if (list.length) return list;
  const legacy = settings?.orderRing?.[app];
  return legacy?.url ? [{ id: "legacy", url: legacy.url, fileName: legacy.fileName }] : [];
}

// Up to 5 rings per app; each restaurant / delivery partner picks one in their profile.
function OrderRingCard({ orderRing, onChange }) {
  const [busy, setBusy] = useState(null);
  const [playing, setPlaying] = useState(null);
  const audioRef = useRef(null);
  const inputRefs = { restaurant: useRef(null), delivery: useRef(null) };

  useEffect(() => () => audioRef.current?.pause(), []);

  const applySettings = (response) => {
    const updated = response?.data?.data || response?.data;
    if (updated) {
      setCachedSettings(updated);
      onChange({ restaurant: ringsOf(updated, "restaurant"), delivery: ringsOf(updated, "delivery") });
    }
  };

  const stopPreview = () => {
    audioRef.current?.pause();
    audioRef.current = null;
    setPlaying(null);
  };

  const togglePreview = (app, ring) => {
    const key = `${app}:${ring.id}`;
    if (playing === key) return stopPreview();
    stopPreview();
    const audio = new Audio(getMediaUrl(ring.url));
    audio.onended = () => setPlaying(null);
    audio.play().then(() => setPlaying(key)).catch(() => toast.error("Could not play this sound"));
    audioRef.current = audio;
  };

  const handleFile = async (app, file) => {
    if (!file) return;
    if (file.size > 1024 * 1024) {
      toast.error("Sound file must be 1 MB or smaller");
      return;
    }
    stopPreview();
    setBusy(app);
    try {
      applySettings(await adminAPI.uploadOrderRing(app, file));
      toast.success("Ring added");
    } catch (error) {
      toast.error(error?.response?.data?.message || "Failed to upload ring sound");
    } finally {
      setBusy(null);
    }
  };

  const handleDelete = async (app, ring) => {
    if (!window.confirm(`Delete "${ring.fileName || "this ring"}"? Anyone using it will get the default ring.`)) return;
    stopPreview();
    setBusy(app);
    try {
      applySettings(await adminAPI.deleteOrderRing(app, ring.id));
      toast.success("Ring deleted");
    } catch (error) {
      toast.error(error?.response?.data?.message || "Failed to delete ring");
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="bg-white rounded-lg shadow-sm border border-slate-200">
      <div className="px-4 py-4">
        <h3 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
          <BellRing className="w-4 h-4 text-blue-600" />
          New Order Ring
        </h3>
        <p className="text-xs text-slate-500 mt-1 mb-4">
          Add up to {MAX_RINGS} MP3, WAV, OGG, M4A or AAC files (max 1 MB each) per app. Each restaurant and delivery partner picks one in their profile; until then the default ring plays.
        </p>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {RING_APPS.map(({ id, title, desc }) => {
            const rings = orderRing[id] || [];
            const full = rings.length >= MAX_RINGS;
            return (
              <div key={id} className="border border-slate-100 p-4 rounded-xl bg-slate-50/50">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-slate-800">{title}</p>
                    <p className="text-xs text-slate-500 mt-0.5">{desc}</p>
                  </div>
                  <span className="shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold bg-slate-100 text-slate-600">
                    {rings.length}/{MAX_RINGS}
                  </span>
                </div>
                <ul className="mt-3 space-y-2">
                  {rings.length === 0 && <li className="text-xs text-slate-600">Built-in app ring only</li>}
                  {rings.map((ring) => (
                    <li key={ring.id} className="flex items-center gap-2">
                      <span className="flex-1 min-w-0 truncate text-xs text-slate-700">{ring.fileName || "Ring"}</span>
                      <button
                        type="button"
                        onClick={() => togglePreview(id, ring)}
                        aria-label={playing === `${id}:${ring.id}` ? "Stop" : "Play"}
                        className="rounded-lg border border-slate-200 bg-white p-1.5 text-slate-700 hover:bg-slate-50"
                      >
                        {playing === `${id}:${ring.id}` ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                      </button>
                      <button
                        type="button"
                        disabled={busy === id}
                        onClick={() => handleDelete(id, ring)}
                        aria-label="Delete"
                        className="rounded-lg border border-slate-200 bg-white p-1.5 text-red-600 hover:bg-red-50 disabled:opacity-60"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </li>
                  ))}
                </ul>
                <input
                  ref={inputRefs[id]}
                  type="file"
                  accept="audio/*,.mp3,.wav,.ogg,.m4a,.aac"
                  className="hidden"
                  onChange={(e) => {
                    handleFile(id, e.target.files?.[0]);
                    e.target.value = "";
                  }}
                />
                <button
                  type="button"
                  disabled={busy === id || full}
                  onClick={() => inputRefs[id].current?.click()}
                  className="mt-3 inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-60"
                >
                  {busy === id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Upload className="h-3.5 w-3.5" />}
                  {full ? "Limit reached" : "Add ring"}
                </button>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
