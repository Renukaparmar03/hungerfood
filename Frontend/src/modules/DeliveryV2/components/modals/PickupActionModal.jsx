import React, { useState, useRef } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { 
  ChefHat, MapPin, Phone, 
  ChevronDown, ChevronUp, Package, 
  Navigation, CheckCircle2, Camera, Loader2, Undo2
} from 'lucide-react';
import { ActionSlider } from '@/modules/DeliveryV2/components/ui/ActionSlider';
import { toast } from 'sonner';
import { openCamera } from '@food/utils/imageUploadUtils';

import { parseLatLng } from '@/modules/DeliveryV2/hooks/proximity.utils';

/**
 * PickupActionModal - Unified White/Green Theme with Slider Actions.
 * Includes Bill Upload feature prior to pickup.
 */
export const PickupActionModal = ({ 
  order, 
  status, 
  isWithinRange, 
  distanceToTarget,
  eta,
  onReachedPickup, 
  onPickedUp,
  onMarkDelivered,
  onReleaseOrder,
  onMinimize
}) => {
  const [showItems, setShowItems] = useState(false);
  const [pickupPhotoUrl, setPickupPhotoUrl] = useState('');
  const [pickupPhotoPreview, setPickupPhotoPreview] = useState('');
  const [isUploadingPhoto, setIsUploadingPhoto] = useState(false);
  const [showRelease, setShowRelease] = useState(false);
  const [releaseReason, setReleaseReason] = useState('');
  const [releaseNote, setReleaseNote] = useState('');
  const [isReleasing, setIsReleasing] = useState(false);

  const uploadPickupPhoto = async (file) => {
    if (!file) return;
    const previewUrl = URL.createObjectURL(file);
    setPickupPhotoPreview(previewUrl);
    setPickupPhotoUrl('');
    setIsUploadingPhoto(true);
    try {
      const { uploadAPI } = await import('@food/api');
      const res = await uploadAPI.uploadMedia(file, { folder: 'food/delivery/pickup-proof' });
      const url = res?.data?.data?.url || res?.data?.url || '';
      if (!url) throw new Error('Upload failed');
      setPickupPhotoUrl(url);
    } catch (err) {
      setPickupPhotoPreview('');
      toast.error(err?.response?.data?.message || 'Photo upload failed. Please try again.');
    } finally {
      setIsUploadingPhoto(false);
    }
  };

  const finalReleaseReason = releaseReason === 'Other' ? releaseNote.trim() : releaseReason;

  const submitRelease = async () => {
    if (!finalReleaseReason || isReleasing) return;
    setIsReleasing(true);
    try {
      await onReleaseOrder?.(order, finalReleaseReason);
      setShowRelease(false);
    } finally {
      setIsReleasing(false);
    }
  };

  const handleClickPickupPhoto = () => {
    openCamera({ onSelectFile: uploadPickupPhoto, fileNamePrefix: 'pickup-proof' });
  };

  if (!order) return null;

  const isAtPickup = status === 'REACHED_PICKUP';
  const restaurantName = order.restaurantName || order.restaurant_name || order.restaurantId?.restaurantName || order.restaurant?.restaurantName || 'Restaurant';
  const restaurantAddress = order.restaurantAddress || order.restaurant_address || order.restaurantLocation?.address || order.restaurantId?.address || 'Address not available';
  const restaurantPhone = order.restaurantPhone || order.restaurant_phone || order.restaurantId?.phone || '';
  const restaurantCoords =
    parseLatLng(order.restaurantLocation) ||
    parseLatLng(order.restaurantId?.location) ||
    parseLatLng(order.restaurant_location);

  const openRestaurantInMaps = () => {
    if (restaurantCoords) {
      const { lat, lng } = restaurantCoords;
      window.open(
        `https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}&travelmode=driving`,
        '_blank',
      );
      return;
    }
    window.open(
      `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(restaurantAddress)}`,
      '_blank',
    );
  };

  const distanceLabel = Number.isFinite(distanceToTarget)
    ? `${(distanceToTarget / 1000).toFixed(1)} km • ${eta || '--'} min to Store`
    : 'Locating your position...';
  const items = order.items || [];
  const restaurantLogo = order.restaurantImage || order.restaurant?.logo || order.restaurant?.profileImage || order.restaurantId?.profileImage || order.restaurantId?.logo || 'https://cdn-icons-png.flaticon.com/512/3170/3170733.png';

  return (
    <div className="fixed inset-0 z-110 p-0 sm:p-4 flex items-end justify-center">
      {/* Background Dim */}
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        className="absolute inset-0 bg-black/40 -z-10"
      />

      <motion.div
        initial={{ y: '100%' }}
        animate={{ y: 0 }}
        className="w-full max-w-md sm:max-w-lg bg-white rounded-t-3xl sm:rounded-t-[2.5rem] shadow-[0_-20px_60px_rgba(0,0,0,0.3)] p-4 sm:p-6 pb-6 sm:pb-12 max-h-[84vh] overflow-y-auto"
      >
        {/* Handle / Minimize */}
        <div className="w-full flex justify-center pb-2 sm:pb-4 pt-1">
          <button onClick={onMinimize} className="p-1 hover:bg-gray-100 active:scale-95 transition-all rounded-full flex flex-col items-center">
             <ChevronDown className="w-6 h-6 text-gray-400 stroke-3" />
          </button>
        </div>

        {/* Restaurant Header */}
        <div className="flex items-start justify-between mb-5 sm:mb-8 pb-3 sm:pb-4 border-b border-gray-50">
          <div className="flex gap-3 sm:gap-4">
            <div className="w-14 h-14 bg-white rounded-2xl flex items-center justify-center shadow-lg shadow-black/5 overflow-hidden border border-gray-100">
              <img src={restaurantLogo} alt="Logo" className="w-full h-full object-cover" />
            </div>
            <div>
              <h3 className="text-gray-950 text-lg sm:text-xl font-bold">{restaurantName}</h3>
              <p className="text-blue-600 text-[11px] font-black uppercase tracking-widest mt-0.5">
                ORDER #{order.order_id || order.orderId || order._id}
              </p>
              <p className="text-gray-500 text-[10px] font-bold uppercase tracking-widest flex items-center gap-1 mt-1.5">
                {isAtPickup ? (
                  <span className="text-green-600">Reached Location √</span>
                ) : (
                  <span className="text-orange-500">
                    {distanceLabel}
                  </span>
                )}
              </p>
            </div>
          </div>

          <div className="flex gap-2">
            {restaurantPhone && (
              <button
                onClick={() => window.location.href = `tel:${restaurantPhone}`}
                className="w-10 h-10 rounded-full bg-green-50 flex items-center justify-center text-green-600 border border-green-100"
              >
                <Phone className="w-5 h-5" />
              </button>
            )}
            <button 
              onClick={openRestaurantInMaps}
              className="w-10 h-10 rounded-full bg-gray-900 flex items-center justify-center text-white shadow-lg"
            >
              <Navigation className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Action Sliders */}
          <div className="space-y-4 sm:space-y-6">
          {!isAtPickup ? (
            <div>
              <p className={`text-center text-[10px] font-bold uppercase tracking-widest mb-3 transition-colors ${
                isWithinRange ? 'text-green-600' : 'text-orange-500 animate-pulse'
              }`}>
                {isWithinRange ? 'Ready - Swipe to confirm arrival' : 'Get closer to restaurant'}
              </p>
              <ActionSlider 
                key="action-reach"
                label="Slide to Reach" 
                successLabel="Reached!"
                disabled={!isWithinRange}
                onConfirm={onReachedPickup}
                color="bg-green-600"
              />
              <div className="pt-2">
                <button
                  type="button"
                  onClick={() => onMarkDelivered?.(order)}
                  className="w-full flex items-center justify-center gap-2 py-3 px-4 rounded-2xl border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 font-bold text-xs uppercase tracking-wider active:scale-95 transition-all shadow-xs"
                >
                  <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                  <span>Mark as Delivered</span>
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              <div>
                <p className="text-center text-[10px] font-bold uppercase tracking-widest mb-3 text-green-600">
                  {pickupPhotoUrl
                    ? "Photo added — Swipe to pick up"
                    : "Click a photo of the food parcel"}
                </p>

                {/* Step 1: Click pickup photo */}
                {pickupPhotoPreview ? (
                  <div className="relative mb-3 rounded-2xl overflow-hidden border border-gray-200">
                    <img src={pickupPhotoPreview} alt="Pickup" className="w-full h-44 object-cover" />
                    {isUploadingPhoto && (
                      <div className="absolute inset-0 bg-black/40 flex items-center justify-center gap-2 text-white text-xs font-bold uppercase tracking-widest">
                        <Loader2 className="w-5 h-5 animate-spin" /> Uploading...
                      </div>
                    )}
                    {!isUploadingPhoto && (
                      <button
                        type="button"
                        onClick={handleClickPickupPhoto}
                        className="absolute bottom-2 right-2 flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white/95 text-gray-900 text-[11px] font-black uppercase tracking-wider shadow active:scale-95"
                      >
                        <Camera className="w-4 h-4" /> Retake
                      </button>
                    )}
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={handleClickPickupPhoto}
                    disabled={isUploadingPhoto}
                    className="w-full mb-3 flex flex-col items-center justify-center gap-2 py-6 rounded-2xl border-2 border-dashed border-orange-300 bg-orange-50 text-orange-700 font-black text-xs uppercase tracking-widest active:scale-95 transition-all disabled:opacity-60"
                  >
                    <Camera className="w-7 h-7" />
                    <span>Click Photo</span>
                  </button>
                )}

                {/* Step 2: Slider unlocks once the photo is uploaded */}
                <ActionSlider
                  key="action-pickup"
                  label="Slide to Pick Up"
                  successLabel="Picked Up!"
                  disabled={!pickupPhotoUrl || isUploadingPhoto}
                  onConfirm={() => onPickedUp(pickupPhotoUrl, 'SKIP')}
                  color="bg-orange-500"
                />

                <div className="pt-2">
                  <button
                    type="button"
                    onClick={() => onMarkDelivered?.(order)}
                    className="w-full flex items-center justify-center gap-2 py-3 px-4 rounded-2xl border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 font-bold text-xs uppercase tracking-wider active:scale-95 transition-all shadow-xs"
                  >
                    <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                    <span>Mark as Delivered</span>
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Release: give the order back before pickup (e.g. the food is taking too long) */}
          {onReleaseOrder && (
            <button
              type="button"
              onClick={() => setShowRelease(true)}
              className="w-full flex items-center justify-center gap-2 py-2.5 text-red-600 font-bold text-[11px] uppercase tracking-wider active:scale-95 transition-all"
            >
              <Undo2 className="w-4 h-4" />
              <span>Can't wait? Release this order</span>
            </button>
          )}

          {/* Delivery Instructions (User Note) */}
          {order?.note && (
            <div className="bg-orange-50 border border-orange-100 rounded-2xl p-3.5 sm:p-4 flex gap-3 items-start">
              <ChefHat className="w-5 h-5 text-orange-500 mt-0.5 shrink-0" />
              <div>
                <p className="text-[10px] font-bold text-orange-600 uppercase tracking-widest mb-1.5">User Instructions</p>
                <p className="text-sm font-bold text-gray-800 leading-snug">"{order.note}"</p>
              </div>
            </div>
          )}

          {/* Collapsible Order Summary */}
          <button 
            onClick={() => setShowItems(!showItems)}
            className="w-full flex items-center justify-between p-3.5 sm:p-4 bg-gray-50 rounded-2xl hover:bg-gray-100 transition-colors"
          >
            <div className="flex items-center gap-3 text-gray-900 font-bold text-xs uppercase tracking-widest">
              <Package className="w-5 h-5 text-gray-400" />
              <span>Order Details ({items.length || 0})</span>
            </div>
            {showItems ? <ChevronDown className="w-4 h-4" /> : <ChevronUp className="w-4 h-4" />}
          </button>

          {showItems && (
            <div className="overflow-hidden space-y-2 px-1">
              {items.map((item, idx) => (
                <div key={idx} className="flex justify-between items-center p-3 border-b border-gray-50 last:border-0">
                  <span className="text-gray-700 text-sm font-bold">{item.name || 'Item Name'}</span>
                  <span className="text-green-600 font-bold bg-green-50 px-2.5 py-1 rounded-lg text-xs">x{item.quantity || 1}</span>
                </div>
              ))}
            </div>
          )}


        </div>
      </motion.div>

      <AnimatePresence>
        {showRelease && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[130] bg-black/50 flex items-end sm:items-center justify-center"
            onClick={() => !isReleasing && setShowRelease(false)}
          >
            <motion.div
              initial={{ y: 40 }}
              animate={{ y: 0 }}
              exit={{ y: 40 }}
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-md bg-white rounded-t-3xl sm:rounded-3xl p-5 pb-8"
            >
              <h4 className="text-gray-950 text-lg font-bold">Release this order?</h4>
              <p className="text-gray-500 text-sm mt-1 mb-4">
                It will be sent to other delivery partners when the food is ready. You will not get paid for it.
              </p>
              <div className="space-y-2">
                {RELEASE_REASONS.map((reason) => (
                  <button
                    key={reason}
                    type="button"
                    onClick={() => setReleaseReason(reason)}
                    className={`w-full text-left px-4 py-3 rounded-2xl border text-sm font-semibold transition-colors ${
                      releaseReason === reason
                        ? 'border-red-500 bg-red-50 text-red-700'
                        : 'border-gray-200 text-gray-800'
                    }`}
                  >
                    {reason}
                  </button>
                ))}
              </div>
              {releaseReason === 'Other' && (
                <textarea
                  value={releaseNote}
                  onChange={(e) => setReleaseNote(e.target.value.slice(0, 300))}
                  placeholder="Tell us the reason"
                  rows={2}
                  className="w-full mt-3 px-4 py-3 rounded-2xl border border-gray-200 text-sm outline-none focus:border-red-400"
                />
              )}
              <div className="flex gap-3 mt-5">
                <button
                  type="button"
                  disabled={isReleasing}
                  onClick={() => setShowRelease(false)}
                  className="flex-1 py-3 rounded-2xl border border-gray-200 text-gray-800 font-bold text-sm"
                >
                  Keep order
                </button>
                <button
                  type="button"
                  disabled={!finalReleaseReason || isReleasing}
                  onClick={submitRelease}
                  className="flex-1 py-3 rounded-2xl bg-red-600 text-white font-bold text-sm disabled:opacity-50 flex items-center justify-center gap-2"
                >
                  {isReleasing && <Loader2 className="w-4 h-4 animate-spin" />}
                  Release order
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};

const RELEASE_REASONS = [
  'Food is taking too long',
  'I got another order',
  'Vehicle or personal problem',
  'Other',
];

export default PickupActionModal;
