import { useState, useEffect, useCallback } from "react";
import { ArrowLeft, Ticket, Plus, Trash2, X, Info } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { restaurantAPI } from "@food/api";
import { toast } from "sonner";
import OfferForm from "@food/components/offers/OfferForm";
import {
  TIER_OPTIONS,
  emptyOfferForm,
  buildOfferPayload,
  validateOfferForm,
  describeOfferValue,
  describeOfferConditions,
  tierMeta,
} from "@food/components/offers/offerHelpers";

const STATUS_STYLE = {
  pending: "bg-blue-100 text-blue-700",
  approved: "bg-green-100 text-green-700",
  rejected: "bg-red-100 text-red-700",
};

export default function Promocodes() {
  const navigate = useNavigate();
  const [offers, setOffers] = useState([]);
  const [legacy, setLegacy] = useState([]);
  const [loading, setLoading] = useState(true);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [form, setForm] = useState(emptyOfferForm("all"));
  const [items, setItems] = useState([]);
  const [categories, setCategories] = useState([]);

  const fetchAll = useCallback(async () => {
    try {
      setLoading(true);
      const [reqRes, legacyRes] = await Promise.all([
        restaurantAPI.getOfferRequests(),
        restaurantAPI.getPromocodes().catch(() => null),
      ]);
      setOffers(reqRes?.data?.data?.offers || []);
      const all = legacyRes?.data?.data?.promocodeList || [];
      // Older promo codes created before approval existed have no approvalStatus.
      setLegacy(all.filter((p) => !p.approvalStatus));
    } catch (err) {
      console.error("Error fetching offers:", err);
      toast.error("Failed to load offers");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchAll();
  }, [fetchAll]);

  // Menu items + categories for item / category based offers.
  useEffect(() => {
    restaurantAPI
      .getMenu()
      .then((res) => {
        const sections = res?.data?.data?.menu?.sections || [];
        const flat = [];
        const cats = [];
        sections.forEach((s) => {
          if (s.categoryId) cats.push({ id: String(s.categoryId), name: s.name });
          (s.items || []).forEach((i) =>
            flat.push({ id: String(i.id || i._id), name: i.name, price: i.price }),
          );
        });
        setItems(flat);
        setCategories(cats);
      })
      .catch(() => {});
  }, []);

  const openModal = () => {
    setForm(emptyOfferForm("all"));
    setIsModalOpen(true);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    const problem = validateOfferForm(form, { restaurantMode: true });
    if (problem) {
      toast.error(problem);
      return;
    }
    try {
      setIsSubmitting(true);
      await restaurantAPI.createOfferRequest(buildOfferPayload(form));
      toast.success("Request sent to admin. It goes live once approved.");
      setIsModalOpen(false);
      fetchAll();
    } catch (err) {
      toast.error(err?.response?.data?.message || "Failed to send request");
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleToggle = async (offer) => {
    try {
      await restaurantAPI.setOfferRequestStatus(offer.id, offer.status === "active" ? "paused" : "active");
      toast.success(offer.status === "active" ? "Offer paused" : "Offer resumed");
      fetchAll();
    } catch (err) {
      toast.error(err?.response?.data?.message || "Failed to update offer");
    }
  };

  const handleDelete = async (offer) => {
    if (!window.confirm("Delete this offer?")) return;
    try {
      await restaurantAPI.deleteOfferRequest(offer.id);
      toast.success("Offer deleted");
      fetchAll();
    } catch (err) {
      toast.error(err?.response?.data?.message || "Failed to delete offer");
    }
  };

  const handleLegacyToggle = async (p) => {
    try {
      await restaurantAPI.togglePromocodeStatus(p._id, !p.isActive);
      fetchAll();
    } catch {
      toast.error("Failed to update status");
    }
  };

  const handleLegacyDelete = async (p) => {
    if (!window.confirm("Delete this promo code?")) return;
    try {
      await restaurantAPI.deletePromocode(p._id);
      fetchAll();
    } catch {
      toast.error("Failed to delete promo code");
    }
  };

  const isEmpty = offers.length === 0 && legacy.length === 0;

  return (
    <div className="restaurant-page min-h-full bg-gray-50 pb-20">
      <div className="bg-primary px-4 py-4 sticky top-0 z-10 shadow-md">
        <div className="flex items-center gap-3">
          <button onClick={() => navigate(-1)} className="p-1.5 hover:bg-white/10 rounded-lg transition-colors">
            <ArrowLeft className="w-6 h-6 text-white" />
          </button>
          <h1 className="text-lg font-bold text-white flex-1">Offers & Promo Codes</h1>
        </div>
      </div>

      <div className={isModalOpen ? "hidden" : "p-4"}>
        <div className="flex items-start gap-2 bg-blue-50 border border-blue-100 rounded-xl p-3 mb-4 text-xs text-blue-800">
          <Info className="w-4 h-4 mt-0.5 shrink-0" />
          <span>
            New offers are sent to the admin for approval. Free items, BOGO, discounts and cashback on your offers are paid from your
            earnings for those orders.
          </span>
        </div>

        {loading ? (
          <div className="flex justify-center items-center py-20">
            <div className="w-8 h-8 border-4 border-primary border-t-transparent rounded-full animate-spin"></div>
          </div>
        ) : isEmpty ? (
          <div className="text-center py-16 bg-white rounded-2xl border border-gray-100 shadow-sm mt-4">
            <div className="w-16 h-16 bg-primary/10 rounded-full flex items-center justify-center mx-auto mb-4">
              <Ticket className="w-8 h-8 text-primary" />
            </div>
            <h2 className="text-xl font-bold text-gray-900 mb-2">No Offers Yet</h2>
            <p className="text-gray-500 text-sm mb-6 max-w-xs mx-auto">
              Ask the admin to run an offer on your items or categories to attract more customers.
            </p>
            <button onClick={openModal} className="bg-primary text-white px-6 py-3 rounded-xl font-semibold shadow-md active:scale-95 transition-transform inline-flex items-center gap-2">
              <Plus className="w-5 h-5" /> Request an offer
            </button>
          </div>
        ) : (
          <div className="space-y-3">
            {offers.map((o) => {
              const tier = tierMeta(o.tier);
              const conditions = describeOfferConditions(o);
              return (
                <div key={o.id} className="bg-white rounded-2xl border border-gray-100 shadow-sm p-4">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="font-mono font-bold text-primary">{o.couponCode}</div>
                      <div className="text-sm font-semibold text-gray-900">{describeOfferValue(o)}</div>
                    </div>
                    <span className={`px-2 py-0.5 rounded-full text-xs font-semibold capitalize ${STATUS_STYLE[o.approvalStatus] || ""}`}>
                      {o.approvalStatus === "approved" ? (o.status === "active" ? "Live" : o.status) : o.approvalStatus}
                    </span>
                  </div>
                  <div className="mt-2 flex flex-wrap gap-1.5 text-[11px]">
                    <span className={`px-2 py-0.5 rounded-full border ${tier.cls}`}>{tier.icon} {tier.label}</span>
                    {o.applyOn !== "order" && (
                      <span className="px-2 py-0.5 rounded-full bg-gray-100 text-gray-700">
                        {o.applyOn === "items" ? `${o.itemIds.length} item(s)` : `${o.categoryIds.length} categor${o.categoryIds.length === 1 ? "y" : "ies"}`}
                      </span>
                    )}
                    {conditions.map((c) => (
                      <span key={c} className="px-2 py-0.5 rounded-full bg-gray-100 text-gray-700">{c}</span>
                    ))}
                  </div>
                  {o.description && <p className="text-xs text-gray-500 mt-2">{o.description}</p>}
                  {o.approvalStatus === "rejected" && o.rejectionReason && (
                    <p className="text-xs text-red-600 mt-2">Rejected: {o.rejectionReason}</p>
                  )}
                  <div className="flex items-center justify-between mt-3 text-xs text-gray-500">
                    <span>Used {o.usedCount}{o.usageLimit ? ` / ${o.usageLimit}` : ""}</span>
                    <div className="flex gap-2">
                      {o.approvalStatus === "approved" && (
                        <button onClick={() => handleToggle(o)} className="px-3 py-1 rounded-lg border border-gray-300 text-gray-700 font-semibold">
                          {o.status === "active" ? "Pause" : "Resume"}
                        </button>
                      )}
                      {!(o.approvalStatus === "approved" && o.usedCount > 0) && (
                        <button onClick={() => handleDelete(o)} className="p-1.5 rounded-lg text-red-500 hover:bg-red-50">
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}

            {legacy.map((p) => (
              <div key={p._id} className="bg-white rounded-2xl border border-gray-100 shadow-sm p-4">
                <div className="flex items-start justify-between">
                  <div>
                    <div className="font-mono font-bold text-primary">{p.code}</div>
                    <div className="text-sm font-semibold text-gray-900">
                      {p.discountType === "PERCENTAGE" ? `${p.discountValue}% OFF` : `₹${p.discountValue} OFF`}
                    </div>
                  </div>
                  <span className={`px-2 py-0.5 rounded-full text-xs font-semibold ${p.isActive ? "bg-green-100 text-green-700" : "bg-gray-100 text-gray-600"}`}>
                    {p.isActive ? "Live" : "Off"}
                  </span>
                </div>
                {p.description && <p className="text-xs text-gray-500 mt-2">{p.description}</p>}
                <div className="flex items-center justify-between mt-3 text-xs text-gray-500">
                  <span>Used {p.usageCount || 0}{p.usageLimit ? ` / ${p.usageLimit}` : ""}</span>
                  <div className="flex gap-2">
                    <button onClick={() => handleLegacyToggle(p)} className="px-3 py-1 rounded-lg border border-gray-300 text-gray-700 font-semibold">
                      {p.isActive ? "Disable" : "Enable"}
                    </button>
                    <button onClick={() => handleLegacyDelete(p)} className="p-1.5 rounded-lg text-red-500 hover:bg-red-50">
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}

        {!loading && !isEmpty && (
          <button
            onClick={openModal}
            className="fixed bottom-6 right-6 bg-primary text-white w-14 h-14 rounded-full shadow-xl flex items-center justify-center active:scale-95 transition-transform"
            aria-label="Request an offer"
          >
            <Plus className="w-7 h-7" />
          </button>
        )}
      </div>

      {isModalOpen && (
        <div className="p-4">
          <form onSubmit={handleSubmit} className="bg-white rounded-2xl border border-gray-100 shadow-sm p-4">
            <div className="flex items-center justify-between mb-3">
              <h2 className="text-base font-bold text-gray-900">Request an offer</h2>
              <button type="button" onClick={() => setIsModalOpen(false)} className="p-1.5 rounded-lg hover:bg-gray-100">
                <X className="w-5 h-5" />
              </button>
            </div>

            <label className="block text-xs font-semibold text-slate-600 mb-1">Who is this offer for?</label>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mb-2">
              {TIER_OPTIONS.map((t) => (
                <button
                  key={t.value}
                  type="button"
                  onClick={() => setForm((p) => ({ ...p, tier: t.value }))}
                  className={`rounded-xl border p-2 text-left text-xs ${form.tier === t.value ? `${t.cls} ring-2 ring-primary` : "bg-white border-gray-200 text-gray-700"}`}
                >
                  <div className="text-lg">{t.icon}</div>
                  <div className="font-bold">{t.label}</div>
                </button>
              ))}
            </div>

            <OfferForm value={form} onChange={setForm} mode="restaurant" items={items} categories={categories} />

            <div className="mt-5 flex gap-2">
              <button type="button" onClick={() => setIsModalOpen(false)} className="flex-1 py-3 rounded-xl border border-gray-300 text-gray-700 font-semibold">
                Cancel
              </button>
              <button type="submit" disabled={isSubmitting} className="flex-1 py-3 rounded-xl bg-primary text-white font-semibold disabled:opacity-60">
                {isSubmitting ? "Sending..." : "Send for approval"}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
