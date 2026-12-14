import mongoose from 'mongoose';
import { FoodDeliveryPartner } from '../models/deliveryPartner.model.js';
import { FoodOrder } from '../../orders/models/order.model.js';
import { ACTIVE_DELIVERY_ORDER_STATUSES } from './deliveryMultiOrderSettings.service.js';
import { ValidationError } from '../../../../core/auth/errors.js';

/**
 * Delivery partner time-slot (schedule) mode.
 *  - timeSlotEnabled = false  => normal manual flow, nothing here applies.
 *  - timeSlotEnabled = true   => partner may be online only inside today's slot.
 * All times are IST (UTC+5:30), "HH:mm" strings, one slot per weekday, no midnight crossing.
 */

export const MAX_SLOT_EDITS_PER_DAY = 2;
export const MIN_SLOT_MINUTES = 30;

const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;
const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;

export class TimeSlotError extends ValidationError {
    constructor(message, code) {
        super(message);
        this.name = 'TimeSlotError';
        this.code = code;
    }
}

// ---------- time helpers ----------
export function getIstParts(now = new Date()) {
    const ist = new Date(now.getTime() + IST_OFFSET_MS);
    const y = ist.getUTCFullYear();
    const m = String(ist.getUTCMonth() + 1).padStart(2, '0');
    const d = String(ist.getUTCDate()).padStart(2, '0');
    return {
        dateStr: `${y}-${m}-${d}`,
        day: ist.getUTCDay(),
        minutes: ist.getUTCHours() * 60 + ist.getUTCMinutes(),
    };
}

export function toMinutes(hhmm) {
    const match = TIME_RE.exec(String(hhmm || ''));
    if (!match) return null;
    return Number(match[1]) * 60 + Number(match[2]);
}

function validateRange(start, end) {
    const s = toMinutes(start);
    const e = toMinutes(end);
    if (s == null || e == null) {
        throw new TimeSlotError('Time must be in HH:mm format', 'INVALID_SLOT');
    }
    if (e <= s) {
        throw new TimeSlotError('Slot end time must be after start time', 'INVALID_SLOT');
    }
    if (e - s < MIN_SLOT_MINUTES) {
        throw new TimeSlotError(`Slot must be at least ${MIN_SLOT_MINUTES} minutes`, 'INVALID_SLOT');
    }
    return { s, e };
}

// ---------- effective slot ----------
/**
 * Slot that applies right now: today's override (if dated today) else the weekly slot of today's weekday.
 * Returns null when the partner has no slot today.
 */
export function getEffectiveSlot(partner, now = new Date()) {
    const { dateStr, day } = getIstParts(now);
    const override = partner?.slotOverride;
    if (override?.date === dateStr && override.start && override.end) {
        return {
            start: override.start,
            end: override.end,
            source: 'override',
            editCount: Number(override.editCount || 0),
        };
    }
    const weekly = (partner?.weeklySlots || []).find((slot) => Number(slot.day) === day);
    if (weekly) {
        return {
            start: weekly.start,
            end: weekly.end,
            source: 'weekly',
            editCount: override?.date === dateStr ? Number(override.editCount || 0) : 0,
        };
    }
    return null;
}

export function isWithinSlot(slot, now = new Date()) {
    if (!slot) return false;
    const { minutes } = getIstParts(now);
    const s = toMinutes(slot.start);
    const e = toMinutes(slot.end);
    if (s == null || e == null) return false;
    return minutes >= s && minutes < e;
}

/**
 * Can this partner receive orders / be online right now?
 * Slot mode off => always true (normal flow).
 */
export function isPartnerWithinSchedule(partner, now = new Date()) {
    if (!partner?.timeSlotEnabled) return true;
    return isWithinSlot(getEffectiveSlot(partner, now), now);
}

export async function partnerHasActiveOrder(partnerId) {
    if (!partnerId || !mongoose.Types.ObjectId.isValid(String(partnerId))) return false;
    const found = await FoodOrder.exists({
        'dispatch.deliveryPartnerId': new mongoose.Types.ObjectId(String(partnerId)),
        'dispatch.status': 'accepted',
        orderStatus: { $in: ACTIVE_DELIVERY_ORDER_STATUSES },
    });
    return Boolean(found);
}

// ---------- API shapes ----------
function buildState(partner, now = new Date()) {
    const slot = getEffectiveSlot(partner, now);
    const enabled = Boolean(partner.timeSlotEnabled);
    const within = enabled ? isWithinSlot(slot, now) : true;
    const editCount = slot?.editCount ?? 0;
    return {
        enabled,
        weeklySlots: (partner.weeklySlots || [])
            .map((s) => ({ day: s.day, start: s.start, end: s.end }))
            .sort((a, b) => a.day - b.day),
        today: slot
            ? { start: slot.start, end: slot.end, source: slot.source, editCount }
            : null,
        withinSlot: within,
        canGoOnline: !enabled || within,
        editsLeft: Math.max(0, MAX_SLOT_EDITS_PER_DAY - editCount),
        maxEditsPerDay: MAX_SLOT_EDITS_PER_DAY,
        availabilityStatus: partner.availabilityStatus,
    };
}

async function loadPartner(partnerId) {
    const partner = await FoodDeliveryPartner.findById(partnerId);
    if (!partner) throw new ValidationError('Delivery partner not found');
    return partner;
}

export async function getTimeSlotState(partnerId) {
    const partner = await loadPartner(partnerId);
    const hasActiveOrder = await partnerHasActiveOrder(partner._id);
    return { ...buildState(partner), hasActiveOrder };
}

/**
 * Save the toggle and the weekly schedule (Mon–Sun, one slot per day).
 * payload: { enabled?: boolean, weeklySlots?: [{ day, start, end }] }
 */
export async function saveTimeSlotSettings(partnerId, payload = {}) {
    const partner = await loadPartner(partnerId);
    const now = new Date();
    const { dateStr, day: todayDay } = getIstParts(now);

    if (Array.isArray(payload.weeklySlots)) {
        const seen = new Set();
        const next = [];
        for (const raw of payload.weeklySlots) {
            const day = Number(raw?.day);
            if (!Number.isInteger(day) || day < 0 || day > 6) {
                throw new TimeSlotError('Invalid day', 'INVALID_SLOT');
            }
            if (seen.has(day)) {
                throw new TimeSlotError('Only one slot per day is allowed', 'INVALID_SLOT');
            }
            validateRange(raw?.start, raw?.end);
            seen.add(day);
            next.push({ day, start: String(raw.start), end: String(raw.end) });
        }

        // The weekly editor must not become an unlimited way to extend today's slot:
        // if today already had a slot, freeze it for today (the 2-edit rule governs today's changes).
        const prevToday = getEffectiveSlot(partner, now);
        const nextToday = next.find((s) => s.day === todayDay) || null;
        const changedToday =
            (prevToday && !nextToday) ||
            (prevToday && nextToday && (prevToday.start !== nextToday.start || prevToday.end !== nextToday.end));
        if (prevToday && changedToday && partner.slotOverride?.date !== dateStr) {
            partner.slotOverride = {
                date: dateStr,
                start: prevToday.start,
                end: prevToday.end,
                editCount: 0,
            };
        }
        partner.weeklySlots = next;
    }

    if (typeof payload.enabled === 'boolean') {
        if (payload.enabled && partner.weeklySlots.length === 0) {
            throw new TimeSlotError('Add at least one day slot before turning on Time Slot', 'NO_SLOTS');
        }
        partner.timeSlotEnabled = payload.enabled;
    }

    await partner.save();
    return { ...buildState(partner), hasActiveOrder: await partnerHasActiveOrder(partner._id) };
}

/**
 * Edit only the times of today's slot (max 2 per day, effective immediately).
 * payload: { start, end }
 */
export async function editTodaySlot(partnerId, payload = {}) {
    const partner = await loadPartner(partnerId);
    if (!partner.timeSlotEnabled) {
        throw new TimeSlotError('Turn on Time Slot first', 'SLOT_MODE_OFF');
    }
    const now = new Date();
    const { dateStr, minutes } = getIstParts(now);
    const current = getEffectiveSlot(partner, now);
    if (!current) {
        throw new TimeSlotError('No slot is set for today. Add it from your profile first.', 'NO_SLOT_TODAY');
    }
    if (current.editCount >= MAX_SLOT_EDITS_PER_DAY) {
        throw new TimeSlotError(
            `You can edit today's slot only ${MAX_SLOT_EDITS_PER_DAY} times a day`,
            'EDIT_LIMIT_REACHED'
        );
    }

    const { e } = validateRange(payload.start, payload.end);
    if (e <= minutes) {
        throw new TimeSlotError('End time must be later than the current time', 'INVALID_SLOT');
    }

    partner.slotOverride = {
        date: dateStr,
        start: String(payload.start),
        end: String(payload.end),
        editCount: current.editCount + 1,
    };
    // A new window may need fresh reminders.
    partner.slotNotified = { startDate: partner.slotNotified?.startDate, endDate: undefined };
    await partner.save();
    return { ...buildState(partner), hasActiveOrder: await partnerHasActiveOrder(partner._id) };
}

// ---------- guards used by availability API ----------
export function assertCanGoOnline(partner, now = new Date()) {
    if (!partner?.timeSlotEnabled) return;
    const slot = getEffectiveSlot(partner, now);
    if (!slot) {
        throw new TimeSlotError(
            'You have no time slot set for today. Set your time slot to go online.',
            'NO_SLOT_TODAY'
        );
    }
    if (!isWithinSlot(slot, now)) {
        throw new TimeSlotError(
            `Your current time slot is ${slot.start} - ${slot.end}. Edit your time slot to go online.`,
            'OUTSIDE_TIME_SLOT'
        );
    }
}

export async function assertCanGoOffline(partnerId) {
    if (await partnerHasActiveOrder(partnerId)) {
        throw new TimeSlotError('Complete your current order(s) before going offline.', 'ACTIVE_ORDER');
    }
}

// ---------- scheduler sweep (run every minute) ----------
const START_REMINDER_WINDOW_MIN = 10;

/**
 * State-based (safe to miss ticks / run on several instances):
 *  - online partner outside slot, no active order  -> set offline + notify
 *  - offline partner whose slot just started       -> "go online" reminder (once per day)
 * Partners with an active order stay online until it is finished; dispatch already stops new orders.
 */
export async function runTimeSlotSweep(now = new Date()) {
    const { notifyOwnerSafely } = await import('../../../../core/notifications/firebase.service.js');
    const { dateStr, minutes } = getIstParts(now);

    const partners = await FoodDeliveryPartner.find({ timeSlotEnabled: true, status: 'approved' })
        .select('_id availabilityStatus timeSlotEnabled weeklySlots slotOverride slotNotified')
        .lean();

    let wentOffline = 0;
    let reminded = 0;

    for (const partner of partners) {
        try {
            const slot = getEffectiveSlot(partner, now);
            const within = isWithinSlot(slot, now);

            if (partner.availabilityStatus === 'online' && !within) {
                if (await partnerHasActiveOrder(partner._id)) continue;
                const res = await FoodDeliveryPartner.updateOne(
                    { _id: partner._id, availabilityStatus: 'online' },
                    { $set: { availabilityStatus: 'offline', 'slotNotified.endDate': dateStr } }
                );
                if (res.modifiedCount > 0) {
                    wentOffline += 1;
                    if (partner.slotNotified?.endDate !== dateStr) {
                        await notifyOwnerSafely(
                            { ownerType: 'DELIVERY_PARTNER', ownerId: partner._id },
                            {
                                title: 'Time slot ended',
                                body: 'Your time slot has ended and you are now offline. Edit your slot if you want to keep working.',
                                data: { type: 'time_slot_ended' },
                            }
                        );
                    }
                }
                continue;
            }

            if (partner.availabilityStatus !== 'online' && within && slot) {
                const startMin = toMinutes(slot.start);
                const sinceStart = minutes - startMin;
                if (
                    sinceStart >= 0 &&
                    sinceStart < START_REMINDER_WINDOW_MIN &&
                    partner.slotNotified?.startDate !== dateStr
                ) {
                    const marked = await FoodDeliveryPartner.updateOne(
                        { _id: partner._id, 'slotNotified.startDate': { $ne: dateStr } },
                        { $set: { 'slotNotified.startDate': dateStr } }
                    );
                    if (marked.modifiedCount > 0) {
                        reminded += 1;
                        await notifyOwnerSafely(
                            { ownerType: 'DELIVERY_PARTNER', ownerId: partner._id },
                            {
                                title: 'Your time slot has started',
                                body: `Your slot ${slot.start} - ${slot.end} is live. Go online to start receiving orders.`,
                                data: { type: 'time_slot_started' },
                            }
                        );
                    }
                }
            }
        } catch (err) {
            console.error('Time slot sweep failed for partner', String(partner._id), err?.message);
        }
    }

    return { checked: partners.length, wentOffline, reminded };
}
