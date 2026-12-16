import React, { useState, useEffect } from 'react';
import { useParams, Link } from 'react-router-dom';
import { api } from '../api/client';
import { AvailableSlot } from '@onceclic/shared';
import {
  Calendar,
  Clock,
  CheckCircle2,
  AlertTriangle,
  User,
  Mail,
  Phone,
  Sparkles,
  MapPin,
  UtensilsCrossed,
  Scissors,
  Stethoscope,
  ChevronRight,
  ShieldCheck,
  Building2,
} from 'lucide-react';

export const PublicBooking: React.FC = () => {
  const { orgSlug } = useParams<{ orgSlug: string }>();

  const [orgData, setOrgData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Form State
  const [selectedService, setSelectedService] = useState<string>('');
  const [selectedDate, setSelectedDate] = useState<string>(new Date().toISOString().split('T')[0]);
  const [availableSlots, setAvailableSlots] = useState<AvailableSlot[]>([]);
  const [selectedSlot, setSelectedSlot] = useState<string | null>(null);
  const [slotsLoading, setSlotsLoading] = useState(false);

  // Customer State
  const [customerName, setCustomerName] = useState('');
  const [customerEmail, setCustomerEmail] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [partySize, setPartySize] = useState<number>(2);
  const [notes, setNotes] = useState('');

  // Submit State
  const [submitting, setSubmitting] = useState(false);
  const [bookingSuccess, setBookingSuccess] = useState<any | null>(null);

  useEffect(() => {
    if (!orgSlug) return;
    loadOrg(orgSlug);
  }, [orgSlug]);

  const loadOrg = async (slug: string) => {
    setLoading(true);
    setError(null);
    try {
      const data = await api.getPublicOrg(slug);
      setOrgData(data);

      // Default service selection (active services only)
      const activeServices = Array.isArray(data?.services)
        ? data.services.filter((s: any) => s && s.isActive !== false)
        : [];
      if (activeServices.length > 0) {
        setSelectedService(activeServices[0].name);
      }
    } catch (err: any) {
      console.error('[PublicBooking] Failed to load org:', err);
      setError(err.message || 'Business profile not found.');
    } finally {
      setLoading(false);
    }
  };

  const loadSlots = async (
    slug: string,
    date: string,
    serviceName?: string,
    guests?: number
  ) => {
    setSlotsLoading(true);
    try {
      const slots = await api.getPublicAppointmentSlots(slug, date, {
        serviceName: serviceName || undefined,
        partySize: guests,
      });
      setAvailableSlots(slots);
      setSelectedSlot(null);
    } catch (err) {
      console.error('[PublicBooking] Failed to load slots:', err);
      setAvailableSlots([]);
    } finally {
      setSlotsLoading(false);
    }
  };

  useEffect(() => {
    if (!orgSlug || !selectedDate || !orgData) return;
    const bType = (orgData?.organization?.businessType || '').toLowerCase();
    const isRest =
      bType.includes('restaurant') || bType.includes('cafe') || bType.includes('dining') || bType.includes('food');
    loadSlots(orgSlug, selectedDate, selectedService || undefined, isRest ? partySize : undefined);
  }, [orgSlug, orgData, selectedDate, selectedService, partySize]);

  const handleBookingSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedSlot || !customerName || !customerEmail || !orgSlug) return;

    setSubmitting(true);
    try {
      const bType = (orgData?.organization?.businessType || '').toLowerCase();
      const isRestaurant =
        bType.includes('restaurant') || bType.includes('cafe') || bType.includes('dining') || bType.includes('food');
      const compiledNotes = isRestaurant
        ? `Party size: ${partySize} guests${notes ? ` | Notes: ${notes}` : ''}`
        : notes || undefined;

      const appt = await api.bookPublicAppointment({
        orgSlug,
        serviceName: selectedService || (isRestaurant ? 'Table Reservation' : 'Appointment'),
        customerName,
        customerEmail,
        customerPhone: customerPhone || undefined,
        startTime: selectedSlot,
        partySize: isRestaurant ? partySize : undefined,
        notes: compiledNotes,
      });

      setBookingSuccess(appt);
    } catch (err: any) {
      alert(err.message || 'Failed to complete booking.');
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-[#F8FAFC] flex items-center justify-center">
        <div className="w-8 h-8 border-2 border-[#6657F5] border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  if (error || !orgData) {
    return (
      <div className="min-h-screen bg-[#F8FAFC] flex flex-col items-center justify-center p-4 text-center">
        <AlertTriangle className="w-12 h-12 text-amber-500 mb-4" />
        <h2 className="text-xl font-bold text-[#080D1B] mb-2">Booking Page Unavailable</h2>
        <p className="text-xs text-[#64748B] max-w-sm mb-6">{error || 'Could not find business profile.'}</p>
        <Link to="/" className="oc-btn-primary px-5 py-2.5 text-xs">
          Return Home
        </Link>
      </div>
    );
  }

  const bType = (orgData.organization.businessType || 'services').toLowerCase();
  const isRestaurant = bType.includes('restaurant') || bType.includes('cafe') || bType.includes('dining') || bType.includes('food');
  const isSalon = bType.includes('salon') || bType.includes('spa') || bType.includes('beauty') || bType.includes('hair');
  const isClinic = bType.includes('clinic') || bType.includes('doctor') || bType.includes('medical') || bType.includes('dental');

  const selectedServiceObj = orgData.services?.find((s: any) => s.name === selectedService);
  const resSettings = orgData.reservationSettings;

  // Industry Terms
  const pageTitle = isRestaurant ? 'Reserve a Table' : isSalon ? 'Book a Service' : 'Book Appointment';
  const actionLabel = isRestaurant ? 'Confirm Reservation' : isSalon ? 'Confirm Booking' : 'Confirm Appointment';
  const nameLabel = isRestaurant ? 'Lead Guest Name' : isSalon ? 'Client Name' : isClinic ? 'Patient Name' : 'Full Name';
  const serviceLabel = isRestaurant ? 'Table & Seating Option' : isSalon ? 'Choose Service' : 'Choose Consultation / Service';

  let pricingBadge = 'Price: Contact Business';
  if (selectedServiceObj?.price !== undefined) {
    pricingBadge = selectedServiceObj.price === 0 ? 'Free' : `$${selectedServiceObj.price}`;
  } else if (resSettings?.reservationFee) {
    pricingBadge = `Fee: $${resSettings.reservationFee}`;
  } else if (resSettings?.minimumSpend) {
    pricingBadge = `Min Spend: $${resSettings.minimumSpend}`;
  } else if (resSettings?.depositAmount) {
    pricingBadge = `Deposit: $${resSettings.depositAmount}`;
  } else if (isRestaurant) {
    pricingBadge = 'Reservation: Free';
  }

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-[#080D1B] flex flex-col justify-between p-3 sm:p-6 lg:p-10">
      <div className="max-w-3xl w-full mx-auto space-y-6">
        {/* Business Header Card */}
        <div className="bg-[#080D1B] text-white border border-white/10 rounded-2xl p-5 sm:p-7 shadow-oc-elevated">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1.5 min-w-0">
              <div className="flex items-center space-x-2">
                <div className="w-8 h-8 rounded-xl bg-[#6657F5]/20 border border-[#6657F5]/30 flex items-center justify-center text-[#A5B4FC] shrink-0">
                  {isRestaurant ? (
                    <UtensilsCrossed className="w-4 h-4" />
                  ) : isSalon ? (
                    <Scissors className="w-4 h-4" />
                  ) : isClinic ? (
                    <Stethoscope className="w-4 h-4" />
                  ) : (
                    <Building2 className="w-4 h-4" />
                  )}
                </div>
                <span className="text-xs font-semibold uppercase tracking-wider text-[#22D3EE]">
                  {isRestaurant ? 'Restaurant & Dining' : isSalon ? 'Salon & Wellness' : isClinic ? 'Clinic & Healthcare' : 'Professional Service'}
                </span>
              </div>
              <h1 className="text-xl sm:text-2xl font-extrabold text-white tracking-tight truncate">
                {orgData.organization.name}
              </h1>
              {orgData.organization.address && (
                <p className="text-xs text-slate-400 flex items-center gap-1.5">
                  <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                  <span>{orgData.organization.address}</span>
                </p>
              )}
            </div>

            <Link
              to={`/chat/${orgData.organization.slug}`}
              className="oc-btn-secondary-dark px-4 py-2.5 text-xs shrink-0"
            >
              <Sparkles className="w-3.5 h-3.5 text-[#22D3EE]" />
              <span>Ask AI Receptionist</span>
            </Link>
          </div>
        </div>

        {/* Booking Process Container */}
        {bookingSuccess ? (
          <div className="oc-card-light p-6 sm:p-10 text-center space-y-6">
            <div className="w-16 h-16 rounded-full bg-[#6657F5]/10 border border-[#6657F5]/20 flex items-center justify-center text-[#6657F5] mx-auto">
              <CheckCircle2 className="w-9 h-9" />
            </div>

            <div className="space-y-2">
              <h2 className="text-xl sm:text-2xl font-bold text-[#080D1B]">
                {isRestaurant ? 'Table Reservation Confirmed!' : isSalon ? 'Service Booking Confirmed!' : 'Appointment Confirmed!'}
              </h2>
              <p className="text-xs sm:text-sm text-[#64748B] max-w-md mx-auto">
                A confirmation has been recorded and sent to <span className="text-[#080D1B] font-semibold">{bookingSuccess.customerEmail}</span>.
              </p>
            </div>

            {/* Booking Summary Box */}
            <div className="bg-[#F8FAFC] p-5 rounded-2xl border border-slate-200 max-w-md mx-auto text-left space-y-2.5 text-xs">
              <div className="flex justify-between border-b border-slate-200 pb-2">
                <span className="text-[#64748B]">{isRestaurant ? 'Reservation:' : 'Service:'}</span>
                <span className="text-[#080D1B] font-bold">{bookingSuccess.serviceName}</span>
              </div>
              <div className="flex justify-between border-b border-slate-200 pb-2">
                <span className="text-[#64748B]">Date:</span>
                <span className="text-[#080D1B] font-semibold">
                  {new Date(bookingSuccess.startTime).toLocaleDateString(undefined, { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })}
                </span>
              </div>
              <div className="flex justify-between border-b border-slate-200 pb-2">
                <span className="text-[#64748B]">Time:</span>
                <span className="text-[#6657F5] font-bold font-mono">
                  {new Date(bookingSuccess.startTime).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })} ({orgData.organization.timezone || 'UTC'})
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#64748B]">Reference:</span>
                <span className="text-[#64748B] font-mono text-[11px]">{bookingSuccess.id}</span>
              </div>
            </div>

            <div className="pt-2 flex flex-col sm:flex-row justify-center gap-3">
              <button
                onClick={() => {
                  setBookingSuccess(null);
                  setSelectedSlot(null);
                }}
                className="oc-btn-secondary-light px-5 py-2.5 text-xs"
              >
                Book Another
              </button>
              <Link
                to={`/chat/${orgData.organization.slug}`}
                className="oc-btn-primary px-5 py-2.5 text-xs"
              >
                Chat with Business
              </Link>
            </div>
          </div>
        ) : (
          <form onSubmit={handleBookingSubmit} className="space-y-6">
            {/* Step 1: Service or Reservation Selection */}
            <div className="oc-card-light p-5 sm:p-7 space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-sm sm:text-base font-bold text-[#080D1B] flex items-center gap-2">
                  <span className="w-6 h-6 rounded-full bg-[#6657F5]/10 text-[#6657F5] flex items-center justify-center text-xs font-bold">1</span>
                  <span>{serviceLabel}</span>
                </h2>
                <span className="text-xs font-bold text-[#6657F5] bg-[#6657F5]/10 px-2.5 py-1 rounded-lg border border-[#6657F5]/20">
                  {pricingBadge}
                </span>
              </div>

              {orgData.services && orgData.services.filter((s: any) => s && s.isActive !== false).length > 0 ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {orgData.services
                    .filter((s: any) => s && s.isActive !== false)
                    .map((srv: any) => {
                    const isSelected = selectedService === srv.name;
                    const priceFormatted = srv.price !== undefined ? (srv.price === 0 ? 'Free' : `$${srv.price}`) : '';

                    return (
                      <button
                        key={srv.id || srv.name}
                        type="button"
                        onClick={() => setSelectedService(srv.name)}
                        className={`p-4 rounded-xl text-left border transition flex flex-col justify-between gap-2 ${
                          isSelected
                            ? 'bg-[#6657F5]/5 border-[#6657F5] text-[#080D1B] ring-2 ring-[#6657F5]/15'
                            : 'bg-[#F8FAFC] border-slate-200 text-[#080D1B] hover:border-slate-300'
                        }`}
                      >
                        <div>
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-bold text-xs sm:text-sm text-[#080D1B]">{srv.name}</span>
                            {priceFormatted && (
                              <span className="text-xs font-bold text-[#6657F5] font-mono">{priceFormatted}</span>
                            )}
                          </div>
                          {srv.description && (
                            <p className="text-[11px] text-[#64748B] mt-1 line-clamp-2">{srv.description}</p>
                          )}
                        </div>
                        {srv.durationMinutes && (
                          <div className="text-[10px] text-[#64748B] font-mono flex items-center gap-1 mt-1">
                            <Clock className="w-3 h-3" />
                            <span>{srv.durationMinutes} min</span>
                          </div>
                        )}
                      </button>
                    );
                  })}
                </div>
              ) : (
                <p className="text-xs text-[#64748B] bg-[#F8FAFC] p-3 rounded-xl border border-slate-200">
                  Standard reservation / appointment availability.
                </p>
              )}

              {isRestaurant && (
                <div className="pt-2">
                  <label className="block text-xs font-semibold text-[#080D1B] mb-1.5">Number of Guests / Party Size</label>
                  <div className="flex flex-wrap items-center gap-2">
                    {[1, 2, 3, 4, 5, 6, 8].map((size) => (
                      <button
                        key={size}
                        type="button"
                        onClick={() => setPartySize(size)}
                        className={`px-3.5 py-2 rounded-xl text-xs font-bold border transition ${
                          partySize === size
                            ? 'bg-[#6657F5] text-white border-[#6657F5]'
                            : 'bg-[#F8FAFC] border-slate-200 text-[#64748B] hover:border-slate-300'
                        }`}
                      >
                        {size} {size === 1 ? 'Guest' : 'Guests'}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* Step 2: Choose Date & Time */}
            <div className="oc-card-light p-5 sm:p-7 space-y-4">
              <h2 className="text-sm sm:text-base font-bold text-[#080D1B] flex items-center gap-2">
                <span className="w-6 h-6 rounded-full bg-[#6657F5]/10 text-[#6657F5] flex items-center justify-center text-xs font-bold">2</span>
                <span>Choose Date &amp; Time</span>
              </h2>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="sm:col-span-1 space-y-1.5">
                  <label className="block text-xs font-semibold text-[#080D1B]">Date</label>
                  <input
                    type="date"
                    min={new Date().toISOString().split('T')[0]}
                    value={selectedDate}
                    onChange={(e) => setSelectedDate(e.target.value)}
                    className="w-full bg-[#F8FAFC] border border-slate-200 rounded-xl px-3.5 py-2.5 text-xs text-[#080D1B] focus:outline-none focus:border-[#6657F5]"
                  />
                </div>

                <div className="sm:col-span-2 space-y-1.5">
                  <label className="block text-xs font-semibold text-[#080D1B]">
                    Available Slots ({selectedDate})
                  </label>
                  {slotsLoading ? (
                    <div className="py-6 text-center text-xs text-[#64748B]">Loading available times...</div>
                  ) : availableSlots.filter((s) => s.available).length === 0 ? (
                    <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-800">
                      No open slots on this date. Please select a different day.
                    </div>
                  ) : (
                    <div className="grid grid-cols-3 sm:grid-cols-4 gap-2 max-h-48 overflow-y-auto p-1">
                      {availableSlots
                        .filter((s) => s.available)
                        .map((slot) => {
                          const isSelected = selectedSlot === slot.startTime;
                          const timeStr = new Date(slot.startTime).toLocaleTimeString([], {
                            hour: '2-digit',
                            minute: '2-digit',
                          });

                          return (
                            <button
                              key={slot.startTime}
                              type="button"
                              onClick={() => setSelectedSlot(slot.startTime)}
                              className={`p-2.5 rounded-xl text-xs font-mono font-medium border transition ${
                                isSelected
                                  ? 'bg-[#6657F5] text-white border-[#6657F5] font-bold shadow-sm'
                                  : 'bg-[#F8FAFC] border-slate-200 text-[#080D1B] hover:border-slate-300'
                              }`}
                            >
                              {timeStr}
                            </button>
                          );
                        })}
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* Step 3: Customer Information */}
            <div className="oc-card-light p-5 sm:p-7 space-y-4">
              <h2 className="text-sm sm:text-base font-bold text-[#080D1B] flex items-center gap-2">
                <span className="w-6 h-6 rounded-full bg-[#6657F5]/10 text-[#6657F5] flex items-center justify-center text-xs font-bold">3</span>
                <span>Customer &amp; Contact Details</span>
              </h2>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-xs font-semibold text-[#080D1B] mb-1">{nameLabel} *</label>
                  <div className="relative">
                    <User className="w-3.5 h-3.5 text-slate-400 absolute left-3.5 top-3" />
                    <input
                      type="text"
                      required
                      placeholder="Jane Doe"
                      value={customerName}
                      onChange={(e) => setCustomerName(e.target.value)}
                      className="w-full bg-[#F8FAFC] border border-slate-200 rounded-xl pl-9 pr-3 py-2.5 text-xs text-[#080D1B] focus:outline-none focus:border-[#6657F5] focus:bg-white"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#080D1B] mb-1">Email Address *</label>
                  <div className="relative">
                    <Mail className="w-3.5 h-3.5 text-slate-400 absolute left-3.5 top-3" />
                    <input
                      type="email"
                      required
                      placeholder="jane@email.com"
                      value={customerEmail}
                      onChange={(e) => setCustomerEmail(e.target.value)}
                      className="w-full bg-[#F8FAFC] border border-slate-200 rounded-xl pl-9 pr-3 py-2.5 text-xs text-[#080D1B] focus:outline-none focus:border-[#6657F5] focus:bg-white"
                    />
                  </div>
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-[#080D1B] mb-1">Phone Number (Optional)</label>
                  <div className="relative">
                    <Phone className="w-3.5 h-3.5 text-slate-400 absolute left-3.5 top-3" />
                    <input
                      type="tel"
                      placeholder="+1 (555) 000-0000"
                      value={customerPhone}
                      onChange={(e) => setCustomerPhone(e.target.value)}
                      className="w-full bg-[#F8FAFC] border border-slate-200 rounded-xl pl-9 pr-3 py-2.5 text-xs text-[#080D1B] focus:outline-none focus:border-[#6657F5] focus:bg-white"
                    />
                  </div>
                </div>
              </div>
            </div>

            {/* Step 4: Summary & Confirmation */}
            <div className="bg-[#080D1B] text-white border border-white/10 rounded-2xl p-5 sm:p-7 shadow-oc-elevated space-y-4">
              <div className="space-y-2">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400">Booking Summary</h3>
                <div className="bg-[#111A2D] p-4 rounded-xl border border-white/10 space-y-2 text-xs">
                  <div className="flex justify-between">
                    <span className="text-slate-400">{isRestaurant ? 'Reservation:' : 'Service:'}</span>
                    <span className="text-white font-bold">{selectedService || 'Standard'}</span>
                  </div>
                  {isRestaurant && (
                    <div className="flex justify-between">
                      <span className="text-slate-400">Party Size:</span>
                      <span className="text-white font-semibold">{partySize} Guests</span>
                    </div>
                  )}
                  <div className="flex justify-between">
                    <span className="text-slate-400">Selected Time:</span>
                    <span className="text-white font-mono">
                      {selectedSlot
                        ? `${new Date(selectedSlot).toLocaleDateString()} at ${new Date(selectedSlot).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`
                        : 'Please choose a slot above'}
                    </span>
                  </div>
                  <div className="flex justify-between border-t border-white/10 pt-2 text-sm">
                    <span className="text-slate-300 font-bold">
                      {isRestaurant ? 'Reservation Charge:' : isSalon ? 'Total Price:' : 'Appointment Price:'}
                    </span>
                    <span className="text-[#22D3EE] font-extrabold font-mono">{pricingBadge}</span>
                  </div>
                </div>
              </div>

              <button
                type="submit"
                disabled={!selectedSlot || !customerName || !customerEmail || submitting}
                className="oc-btn-primary w-full py-3.5 text-sm"
              >
                {submitting ? 'Processing Confirmation...' : actionLabel}
              </button>
            </div>
          </form>
        )}
      </div>

      <footer className="mt-12 text-center text-xs text-[#64748B]">
        Powered by <a href="https://onceclic.com" className="text-[#6657F5] hover:underline font-semibold">ONCEClic</a> &bull; AI Receptionist
      </footer>
    </div>
  );
};
