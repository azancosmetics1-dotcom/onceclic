import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { api } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { Appointment, AppointmentStatus, AvailabilityRule } from '@onceclic/shared';
import { Badge } from '../components/Badge';
import {
  Calendar as CalendarIcon,
  Clock,
  Mail,
  Phone,
  Plus,
  AlertCircle,
  Bot,
  UserCheck,
  RefreshCw,
} from 'lucide-react';

interface ServiceOption {
  id?: string;
  name: string;
  durationMinutes: number;
  price?: number;
}

const SYNTHETIC_GUEST_EMAIL_RE = /@(?:phone-guest|voice-visitor|phone-caller|public-visitor)\.onceclic\.com$/i;

function getTodayInTimezone(timezone: string): string {
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: timezone || 'UTC',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date());
  } catch {
    return new Date().toISOString().slice(0, 10);
  }
}

function formatDateInTimezone(iso: string, timezone: string): string {
  try {
    return new Intl.DateTimeFormat('en-US', {
      timeZone: timezone || 'UTC',
      year: 'numeric',
      month: 'short',
      day: 'numeric',
    }).format(new Date(iso));
  } catch {
    return new Date(iso).toLocaleDateString();
  }
}

function formatTimeInTimezone(iso: string, timezone: string): string {
  try {
    return new Intl.DateTimeFormat('en-US', {
      timeZone: timezone || 'UTC',
      hour: 'numeric',
      minute: '2-digit',
    }).format(new Date(iso));
  } catch {
    return new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  }
}

function computeDurationMinutes(appt: Appointment): number {
  if (typeof appt.durationMinutes === 'number' && appt.durationMinutes > 0) {
    return appt.durationMinutes;
  }
  const start = new Date(appt.startTime).getTime();
  const end = new Date(appt.endTime).getTime();
  if (!isNaN(start) && !isNaN(end) && end > start) {
    return Math.max(1, Math.round((end - start) / 60000));
  }
  return 30;
}

function resolveBookingSource(appt: Appointment): 'AI' | 'MANUAL' | 'UNKNOWN' {
  if (appt.source === 'MANUAL' || appt.source === 'AI' || appt.source === 'UNKNOWN') {
    return appt.source;
  }
  return 'UNKNOWN';
}

export const AppointmentsPage: React.FC = () => {
  const { organization } = useAuth();
  const orgTimezone = organization?.timezone || 'UTC';

  const [appointments, setAppointments] = useState<Appointment[]>([]);
  const [rules, setRules] = useState<AvailabilityRule[]>([]);
  const [serviceOptions, setServiceOptions] = useState<ServiceOption[]>([]);
  const [activeTab, setActiveTab] = useState<'list' | 'availability'>('list');
  const [filterStatus, setFilterStatus] = useState<string>('ALL');
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [showAddModal, setShowAddModal] = useState(false);
  const [savingRules, setSavingRules] = useState(false);

  // Industry-specific terminology based on businessType
  const bType = (organization?.businessType || '').toLowerCase();
  const isRestaurant =
    bType.includes('restaurant') || bType.includes('cafe') || bType.includes('food') || bType.includes('dining') || bType.includes('bar');
  const isClinic =
    bType.includes('clinic') || bType.includes('doctor') || bType.includes('medical') || bType.includes('dental') || bType.includes('health');
  const isSalon =
    bType.includes('salon') || bType.includes('spa') || bType.includes('beauty') || bType.includes('hair') || bType.includes('barber');

  const termBooking = isRestaurant ? 'Reservation' : isClinic ? 'Appointment' : isSalon ? 'Booking' : 'Appointment';
  const termBookings = isRestaurant ? 'Reservations' : isClinic ? 'Appointments' : isSalon ? 'Bookings' : 'Appointments';
  const termCustomer = isRestaurant ? 'Guest' : isClinic ? 'Patient' : isSalon ? 'Client' : 'Customer';
  const defaultService = isRestaurant
    ? 'Table Reservation'
    : isClinic
    ? 'General Consultation'
    : isSalon
    ? 'General Service'
    : 'General Consultation';

  // Manual booking form state
  const [selectedServiceName, setSelectedServiceName] = useState<string>(defaultService);
  const [selectedServiceId, setSelectedServiceId] = useState<string | undefined>(undefined);
  const [selectedDate, setSelectedDate] = useState<string>(() => getTodayInTimezone(orgTimezone));
  const [slots, setSlots] = useState<Array<{ startTime: string; endTime: string; available: boolean }>>([]);
  const [loadingSlots, setLoadingSlots] = useState(false);
  const [slotsError, setSlotsError] = useState<string | null>(null);
  const [selectedStartTime, setSelectedStartTime] = useState<string>('');
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [customerEmail, setCustomerEmail] = useState('');
  const [notes, setNotes] = useState('');
  const [partySize, setPartySize] = useState<number>(2);
  const [bookingSubmitting, setBookingSubmitting] = useState(false);
  const [bookingError, setBookingError] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const [appts, r, orgData, salonSvcs] = await Promise.all([
        api.getAppointments(),
        api.getAvailabilityRules().catch(() => []),
        api.getOrgCurrent().catch(() => null),
        api.getSalonServices().catch(() => []),
      ]);
      setAppointments(appts);
      setRules(r);

      const merged: ServiceOption[] = [];
      const seenNames = new Set<string>();

      const settingsServices = orgData?.settings?.services;
      if (Array.isArray(settingsServices)) {
        for (const s of settingsServices) {
          if ((s as any)?.isActive === false) continue;
          const name = String((s as any)?.name || (s as any)?.title || '').trim();
          if (name && !seenNames.has(name.toLowerCase())) {
            merged.push({
              id: (s as any)?.id,
              name,
              durationMinutes: Number((s as any)?.durationMinutes) > 0 ? Math.round(Number((s as any).durationMinutes)) : 30,
              price: (s as any)?.price !== undefined ? Number((s as any).price) : undefined,
            });
            seenNames.add(name.toLowerCase());
          }
        }
      }

      if (Array.isArray(salonSvcs)) {
        for (const s of salonSvcs) {
          if (s.isActive === false) continue;
          const name = String(s.name || '').trim();
          if (name && !seenNames.has(name.toLowerCase())) {
            merged.push({
              id: s.id,
              name,
              durationMinutes: Number(s.durationMinutes) > 0 ? Math.round(Number(s.durationMinutes)) : 30,
              price: s.price !== undefined ? Number(s.price) : undefined,
            });
            seenNames.add(name.toLowerCase());
          }
        }
      }

      setServiceOptions(merged);
      if (merged.length > 0) {
        setSelectedServiceName((prev) =>
          merged.some((m) => m.name === prev) ? prev : merged[0].name
        );
        setSelectedServiceId((prev) => {
          const match = merged.find((m) => m.id === prev);
          return match ? match.id : merged[0].id;
        });
      }
    } catch (err: any) {
      console.error('[Appointments] Failed to load:', err);
      setLoadError(err?.message || 'Failed to load appointments.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const activeServiceOption = useMemo(
    () =>
      serviceOptions.find(
        (s) => (selectedServiceId && s.id === selectedServiceId) || s.name === selectedServiceName
      ),
    [serviceOptions, selectedServiceId, selectedServiceName]
  );

  // Load real available slots whenever modal opens or service/date changes
  useEffect(() => {
    if (!showAddModal || !selectedDate) return;
    let cancelled = false;

    const fetchSlots = async () => {
      setLoadingSlots(true);
      setSlotsError(null);
      setSelectedStartTime('');
      try {
        const duration = activeServiceOption?.durationMinutes || 30;
        const result = await api.getAppointmentSlots(
          selectedDate,
          duration,
          selectedServiceName || undefined,
          selectedServiceId,
          isRestaurant ? partySize : undefined
        );
        if (!cancelled) {
          setSlots(Array.isArray(result) ? result : []);
        }
      } catch (err: any) {
        if (!cancelled) {
          setSlots([]);
          setSlotsError(err?.message || 'Could not load available slots for this date.');
        }
      } finally {
        if (!cancelled) {
          setLoadingSlots(false);
        }
      }
    };

    fetchSlots();
    return () => {
      cancelled = true;
    };
  }, [showAddModal, selectedDate, selectedServiceName, selectedServiceId, activeServiceOption?.durationMinutes, isRestaurant, partySize]);

  const openAddModal = () => {
    setBookingError(null);
    setSelectedDate(getTodayInTimezone(orgTimezone));
    setSelectedStartTime('');
    setCustomerName('');
    setCustomerPhone('');
    setCustomerEmail('');
    setNotes('');
    if (serviceOptions.length > 0) {
      setSelectedServiceName(serviceOptions[0].name);
      setSelectedServiceId(serviceOptions[0].id);
    } else {
      setSelectedServiceName(defaultService);
      setSelectedServiceId(undefined);
    }
    setShowAddModal(true);
  };

  const handleStatusChange = async (id: string, newStatus: AppointmentStatus) => {
    setActionError(null);
    try {
      await api.updateAppointmentStatus(id, newStatus);
      await loadData();
    } catch (err: any) {
      console.error('[Appointments] Status update failed:', err);
      setActionError(err?.message || 'Failed to update appointment status.');
    }
  };

  const handleCreateAppointment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (bookingSubmitting) return;
    setBookingError(null);

    const cleanName = customerName.trim();
    const cleanPhone = customerPhone.trim();
    const cleanEmail = customerEmail.trim();
    const cleanService = selectedServiceName.trim();

    if (!cleanService) {
      setBookingError('Please select or enter a service.');
      return;
    }
    if (!cleanName) {
      setBookingError(`Please enter the ${termCustomer.toLowerCase()} full name.`);
      return;
    }
    if (!cleanPhone && !cleanEmail) {
      setBookingError('Please provide a customer phone number or email address.');
      return;
    }
    if (!selectedStartTime) {
      setBookingError('Please select an available time slot.');
      return;
    }

    setBookingSubmitting(true);
    try {
      await api.bookAppointment({
        serviceId: selectedServiceId,
        serviceName: cleanService,
        customerName: cleanName,
        customerPhone: cleanPhone || undefined,
        customerEmail: cleanEmail || undefined,
        startTime: selectedStartTime,
        partySize: isRestaurant ? partySize : undefined,
        notes: notes.trim() || undefined,
      });
      setShowAddModal(false);
      await loadData();
    } catch (err: any) {
      setBookingError(err?.message || 'Failed to book appointment.');
    } finally {
      setBookingSubmitting(false);
    }
  };

  const handleSaveRules = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingRules(true);
    try {
      await api.updateAvailabilityRules(rules);
      alert('Availability rules updated successfully.');
    } catch (err) {
      console.error('[Appointments] Rules update failed:', err);
    } finally {
      setSavingRules(false);
    }
  };

  const daysOfWeek = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

  const filteredAppointments =
    filterStatus === 'ALL'
      ? appointments
      : appointments.filter((a) => a.status === filterStatus);

  const availableSlots = slots.filter((s) => s.available);

  return (
    <div className="space-y-6 sm:space-y-8 max-w-6xl min-w-0">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-black text-white flex items-center space-x-2 tracking-tight">
            <CalendarIcon className="w-6 h-6 text-emerald-400 shrink-0" />
            <span>{termBookings} &amp; Scheduling</span>
          </h1>
          <p className="text-xs text-slate-400 mt-1">
            {isRestaurant
              ? `Real-time reservation schedule, party sizes, and availability (${orgTimezone}).`
              : isClinic
              ? `Real-time appointment schedule, consultation slots, and availability (${orgTimezone}).`
              : `Real-time booking schedule, service slots, and availability (${orgTimezone}).`}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 sm:gap-3">
          <div className="flex rounded-xl bg-slate-900 border border-slate-800 p-1">
            <button
              onClick={() => setActiveTab('list')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition ${
                activeTab === 'list' ? 'bg-emerald-500 text-slate-950 shadow-sm' : 'text-slate-400 hover:text-white'
              }`}
            >
              {termBookings} ({appointments.length})
            </button>
            <button
              onClick={() => setActiveTab('availability')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition ${
                activeTab === 'availability' ? 'bg-emerald-500 text-slate-950 shadow-sm' : 'text-slate-400 hover:text-white'
              }`}
            >
              Availability Rules
            </button>
          </div>

          {activeTab === 'list' && (
            <button
              onClick={openAddModal}
              className="inline-flex items-center space-x-1.5 px-4 py-2 bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-xs rounded-xl transition shadow-md shadow-emerald-500/20 shrink-0"
            >
              <Plus className="w-4 h-4" />
              <span>Add {termBooking}</span>
            </button>
          )}
        </div>
      </div>

      {actionError && (
        <div className="flex items-center justify-between gap-3 p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-300">
          <span className="flex items-center space-x-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{actionError}</span>
          </span>
          <button onClick={() => setActionError(null)} className="text-rose-200 hover:text-white font-semibold">
            Dismiss
          </button>
        </div>
      )}

      {activeTab === 'list' && (
        <div className="space-y-4 min-w-0">
          {/* Status Filter */}
          <div className="flex items-center space-x-2 overflow-x-auto pb-1 text-xs max-w-full">
            {['ALL', 'CONFIRMED', 'REQUESTED', 'COMPLETED', 'CANCELED', 'NO_SHOW'].map((st) => (
              <button
                key={st}
                onClick={() => setFilterStatus(st)}
                className={`px-3 py-1.5 rounded-lg font-medium border transition shrink-0 ${
                  filterStatus === st
                    ? 'bg-slate-800 border-emerald-500/50 text-emerald-400 font-bold'
                    : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200'
                }`}
              >
                {st}
              </button>
            ))}
          </div>

          {/* Appointment List / Error / Empty */}
          {loading ? (
            <div className="flex justify-center py-20">
              <div className="w-8 h-8 border-2 border-emerald-500 border-t-transparent rounded-full animate-spin" />
            </div>
          ) : loadError ? (
            <div className="bg-slate-900 border border-rose-500/30 rounded-3xl p-8 text-center space-y-3">
              <AlertCircle className="w-8 h-8 text-rose-400 mx-auto" />
              <h3 className="text-sm font-bold text-white">Unable to load {termBookings.toLowerCase()}</h3>
              <p className="text-xs text-rose-300">{loadError}</p>
              <button
                onClick={loadData}
                className="inline-flex items-center space-x-1.5 px-4 py-2 bg-slate-800 hover:bg-slate-700 text-white text-xs font-semibold rounded-xl transition"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Retry</span>
              </button>
            </div>
          ) : filteredAppointments.length === 0 ? (
            <div className="bg-slate-900 border border-slate-800 rounded-3xl p-8 sm:p-12 text-center space-y-3">
              <CalendarIcon className="w-10 h-10 text-slate-600 mx-auto" />
              <h3 className="text-sm font-bold text-white">No {termBookings.toLowerCase()} found</h3>
              <p className="text-xs text-slate-400">
                {isRestaurant
                  ? 'Customers can reserve tables through your AI receptionist, or you can add a manual reservation above.'
                  : isClinic
                  ? 'Patients can book appointments through your AI receptionist, or you can add a manual appointment above.'
                  : 'Clients can book services through your AI receptionist, or you can add a manual booking above.'}
              </p>
            </div>
          ) : (
            <div className="bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-800 bg-slate-950/60 text-[11px] font-bold uppercase tracking-wider text-slate-400">
                      <th className="py-3 px-4">{termCustomer} / ID</th>
                      <th className="py-3 px-4">Contact</th>
                      <th className="py-3 px-4">Service &amp; Duration</th>
                      <th className="py-3 px-4">Date &amp; Time</th>
                      <th className="py-3 px-4">Status</th>
                      <th className="py-3 px-4">Source</th>
                      <th className="py-3 px-4">Created</th>
                      <th className="py-3 px-4 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/80 text-xs">
                    {filteredAppointments.map((appt) => {
                      const durationMin = computeDurationMinutes(appt);
                      const source = resolveBookingSource(appt);
                      const displayEmail =
                        appt.customerEmail && !SYNTHETIC_GUEST_EMAIL_RE.test(appt.customerEmail)
                          ? appt.customerEmail
                          : null;

                      return (
                        <tr key={appt.id} className="hover:bg-slate-800/30 transition align-top">
                          <td className="py-3.5 px-4">
                            <div className="font-bold text-white">{appt.customerName}</div>
                            <div className="text-[11px] font-mono text-slate-500 mt-0.5" title={appt.id}>
                              ID: {appt.id}
                            </div>
                            {appt.notes && (
                              <p className="text-[11px] text-slate-400 mt-1 max-w-xs break-words">
                                {appt.notes}
                              </p>
                            )}
                          </td>
                          <td className="py-3.5 px-4 text-slate-300 space-y-1">
                            {displayEmail && (
                              <div className="flex items-center space-x-1.5">
                                <Mail className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                                <span className="truncate max-w-[180px]">{displayEmail}</span>
                              </div>
                            )}
                            {appt.customerPhone && (
                              <div className="flex items-center space-x-1.5 font-mono">
                                <Phone className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                                <span>{appt.customerPhone}</span>
                              </div>
                            )}
                            {!displayEmail && !appt.customerPhone && (
                              <span className="text-slate-500">—</span>
                            )}
                          </td>
                          <td className="py-3.5 px-4">
                            <div className="font-semibold text-emerald-400">{appt.serviceName}</div>
                            <div className="text-[11px] text-slate-400 mt-0.5 flex items-center space-x-1">
                              <Clock className="w-3 h-3 text-slate-500" />
                              <span>{durationMin} min</span>
                            </div>
                          </td>
                          <td className="py-3.5 px-4 font-mono text-slate-200 whitespace-nowrap">
                            <div>{formatDateInTimezone(appt.startTime, orgTimezone)}</div>
                            <div className="text-slate-400 text-[11px] mt-0.5">
                              {formatTimeInTimezone(appt.startTime, orgTimezone)} –{' '}
                              {formatTimeInTimezone(appt.endTime, orgTimezone)}
                            </div>
                          </td>
                          <td className="py-3.5 px-4">
                            <Badge
                              variant={
                                appt.status === AppointmentStatus.CONFIRMED
                                  ? 'success'
                                  : appt.status === AppointmentStatus.REQUESTED
                                  ? 'warning'
                                  : appt.status === AppointmentStatus.COMPLETED
                                  ? 'info'
                                  : 'danger'
                              }
                            >
                              {appt.status}
                            </Badge>
                          </td>
                          <td className="py-3.5 px-4">
                            {source === 'AI' ? (
                              <span className="inline-flex items-center space-x-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-sky-500/15 text-sky-300 border border-sky-500/30 whitespace-nowrap">
                                <Bot className="w-3 h-3" />
                                <span>AI Receptionist</span>
                              </span>
                            ) : source === 'MANUAL' ? (
                              <span className="inline-flex items-center space-x-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-amber-500/15 text-amber-300 border border-amber-500/30 whitespace-nowrap">
                                <UserCheck className="w-3 h-3" />
                                <span>Manual</span>
                              </span>
                            ) : (
                              <span className="inline-flex items-center space-x-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-slate-800 text-slate-300 border border-slate-700 whitespace-nowrap">
                                <span>Legacy / Unknown</span>
                              </span>
                            )}
                          </td>
                          <td className="py-3.5 px-4 text-[11px] text-slate-400 whitespace-nowrap font-mono">
                            {formatDateInTimezone(appt.createdAt, orgTimezone)}
                          </td>
                          <td className="py-3.5 px-4 text-right">
                            <div className="inline-flex flex-wrap justify-end gap-1.5">
                              {appt.status !== AppointmentStatus.CONFIRMED && (
                                <button
                                  onClick={() => handleStatusChange(appt.id, AppointmentStatus.CONFIRMED)}
                                  className="px-2.5 py-1 bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-400 border border-emerald-500/20 text-[11px] font-semibold rounded-lg transition"
                                >
                                  Confirm
                                </button>
                              )}
                              {appt.status === AppointmentStatus.CONFIRMED && (
                                <button
                                  onClick={() => handleStatusChange(appt.id, AppointmentStatus.COMPLETED)}
                                  className="px-2.5 py-1 bg-sky-500/10 hover:bg-sky-500/20 text-sky-400 border border-sky-500/20 text-[11px] font-semibold rounded-lg transition"
                                >
                                  Complete
                                </button>
                              )}
                              {appt.status !== AppointmentStatus.CANCELED && (
                                <button
                                  onClick={() => handleStatusChange(appt.id, AppointmentStatus.CANCELED)}
                                  className="px-2.5 py-1 bg-rose-500/10 hover:bg-rose-500/20 text-rose-400 border border-rose-500/20 text-[11px] font-semibold rounded-lg transition"
                                >
                                  Cancel
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Availability Rules Tab */}
      {activeTab === 'availability' && (
        <form onSubmit={handleSaveRules} className="bg-slate-900 border border-slate-800 rounded-3xl p-5 sm:p-8 space-y-6 min-w-0">
          <div>
            <h3 className="text-base font-bold text-white flex items-center space-x-2">
              <Clock className="w-5 h-5 text-emerald-400 shrink-0" />
              <span>Weekly Availability Rules</span>
            </h3>
            <p className="text-xs text-slate-400 mt-1">
              Configure which days and hours your business accepts appointments ({orgTimezone}).
            </p>
          </div>

          <div className="space-y-3 min-w-0">
            {[0, 1, 2, 3, 4, 5, 6].map((dayIdx) => {
              const rule =
                rules.find((r) => r.dayOfWeek === dayIdx) || {
                  id: `temp_${dayIdx}`,
                  organizationId: '',
                  dayOfWeek: dayIdx,
                  startTime: '09:00',
                  endTime: '17:00',
                  slotDurationMinutes: 30,
                  bufferMinutes: 10,
                  isAvailable: dayIdx >= 1 && dayIdx <= 5,
                  createdAt: '',
                  updatedAt: '',
                };

              return (
                <div
                  key={dayIdx}
                  className="flex flex-col sm:flex-row sm:items-center justify-between p-3.5 bg-slate-950 border border-slate-850 rounded-2xl gap-3 min-w-0"
                >
                  <div className="flex items-center space-x-3 w-36">
                    <input
                      type="checkbox"
                      checked={rule.isAvailable}
                      onChange={(e) => {
                        const updated = [...rules];
                        const idx = updated.findIndex((r) => r.dayOfWeek === dayIdx);
                        if (idx >= 0) {
                          updated[idx] = { ...updated[idx], isAvailable: e.target.checked };
                        } else {
                          updated.push({ ...rule, isAvailable: e.target.checked });
                        }
                        setRules(updated);
                      }}
                      className="w-4 h-4 rounded text-emerald-500 accent-emerald-500"
                    />
                    <span className="text-xs font-bold text-white">{daysOfWeek[dayIdx]}</span>
                  </div>

                  {rule.isAvailable ? (
                    <div className="flex flex-wrap items-center gap-2 sm:gap-3 text-xs">
                      <div className="flex items-center space-x-1.5">
                        <span className="text-slate-400">Open:</span>
                        <input
                          type="time"
                          value={rule.startTime}
                          onChange={(e) => {
                            const updated = [...rules];
                            const idx = updated.findIndex((r) => r.dayOfWeek === dayIdx);
                            if (idx >= 0) updated[idx] = { ...updated[idx], startTime: e.target.value };
                            else updated.push({ ...rule, startTime: e.target.value });
                            setRules(updated);
                          }}
                          className="bg-slate-900 border border-slate-800 rounded-lg px-2.5 py-1 text-white text-xs"
                        />
                      </div>
                      <div className="flex items-center space-x-1.5">
                        <span className="text-slate-400">Close:</span>
                        <input
                          type="time"
                          value={rule.endTime}
                          onChange={(e) => {
                            const updated = [...rules];
                            const idx = updated.findIndex((r) => r.dayOfWeek === dayIdx);
                            if (idx >= 0) updated[idx] = { ...updated[idx], endTime: e.target.value };
                            else updated.push({ ...rule, endTime: e.target.value });
                            setRules(updated);
                          }}
                          className="bg-slate-900 border border-slate-800 rounded-lg px-2.5 py-1 text-white text-xs"
                        />
                      </div>
                    </div>
                  ) : (
                    <span className="text-xs text-slate-500 italic">Closed</span>
                  )}
                </div>
              );
            })}
          </div>

          <div className="pt-4 border-t border-slate-800 flex justify-end">
            <button
              type="submit"
              disabled={savingRules}
              className="w-full sm:w-auto px-6 py-2.5 bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-xs rounded-xl transition shadow-md shadow-emerald-500/20 disabled:opacity-50"
            >
              {savingRules ? 'Saving...' : 'Save Availability Rules'}
            </button>
          </div>
        </form>
      )}

      {/* Manual Booking Modal */}
      {showAddModal && (
        <div className="fixed inset-0 bg-slate-950/80 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-slate-800 rounded-3xl max-w-lg w-full p-5 sm:p-8 space-y-5 shadow-2xl max-h-[90vh] overflow-y-auto">
            <div>
              <h2 className="text-lg font-bold text-white flex items-center space-x-2">
                <CalendarIcon className="w-5 h-5 text-emerald-400" />
                <span>Add {termBooking}</span>
              </h2>
              <p className="text-[11px] text-slate-400 mt-1">
                Books directly into your verified schedule ({orgTimezone}) with real-time conflict and calendar protection.
              </p>
            </div>

            {bookingError && (
              <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-300 flex items-start space-x-2">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{bookingError}</span>
              </div>
            )}

            <form onSubmit={handleCreateAppointment} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">
                  {isRestaurant ? 'Reservation Type' : 'Configured Service'}
                </label>
                {serviceOptions.length > 0 ? (
                  <select
                    value={selectedServiceName}
                    onChange={(e) => {
                      const val = e.target.value;
                      setSelectedServiceName(val);
                      const matched = serviceOptions.find((s) => s.name === val);
                      setSelectedServiceId(matched?.id);
                    }}
                    className="w-full bg-slate-950 border border-slate-800 rounded-xl px-4 py-2.5 text-xs text-white focus:outline-none focus:border-emerald-500"
                  >
                    {serviceOptions.map((srv) => (
                      <option key={srv.id || srv.name} value={srv.name}>
                        {srv.name} ({srv.durationMinutes} min{srv.price !== undefined ? ` • $${srv.price}` : ''})
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    type="text"
                    required
                    value={selectedServiceName}
                    onChange={(e) => setSelectedServiceName(e.target.value)}
                    placeholder={defaultService}
                    className="w-full bg-slate-950 border border-slate-800 rounded-xl px-4 py-2 text-xs text-white focus:outline-none focus:border-emerald-500"
                  />
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">Date</label>
                  <input
                    type="date"
                    required
                    min={getTodayInTimezone(orgTimezone)}
                    value={selectedDate}
                    onChange={(e) => setSelectedDate(e.target.value)}
                    className="w-full bg-slate-950 border border-slate-800 rounded-xl px-4 py-2 text-xs text-white focus:outline-none focus:border-emerald-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">
                    {termCustomer} Full Name
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="John Doe"
                    value={customerName}
                    onChange={(e) => setCustomerName(e.target.value)}
                    className="w-full bg-slate-950 border border-slate-800 rounded-xl px-4 py-2 text-xs text-white focus:outline-none focus:border-emerald-500"
                  />
                </div>
              </div>

              {isRestaurant && (
                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">Party Size (Guests)</label>
                  <input
                    type="number"
                    min={1}
                    max={50}
                    value={partySize}
                    onChange={(e) => setPartySize(Math.max(1, parseInt(e.target.value, 10) || 1))}
                    className="w-full bg-slate-950 border border-slate-800 rounded-xl px-4 py-2 text-xs text-white focus:outline-none focus:border-emerald-500"
                  />
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                  Available Time Slots ({orgTimezone})
                </label>
                {loadingSlots ? (
                  <div className="p-4 bg-slate-950 border border-slate-800 rounded-xl text-xs text-slate-400">
                    Checking availability...
                  </div>
                ) : slotsError ? (
                  <div className="p-3 bg-rose-500/10 border border-rose-500/30 rounded-xl text-xs text-rose-300">
                    {slotsError}
                  </div>
                ) : availableSlots.length === 0 ? (
                  <div className="p-3 bg-slate-950 border border-slate-800 rounded-xl text-xs text-slate-400">
                    No open slots on {selectedDate}. Try another date or adjust Availability Rules.
                  </div>
                ) : (
                  <div className="grid grid-cols-3 sm:grid-cols-4 gap-2 max-h-40 overflow-y-auto p-2 bg-slate-950 border border-slate-800 rounded-xl">
                    {availableSlots.map((slot) => {
                      const active = selectedStartTime === slot.startTime;
                      return (
                        <button
                          key={slot.startTime}
                          type="button"
                          onClick={() => setSelectedStartTime(slot.startTime)}
                          className={`px-2 py-2 rounded-lg text-xs font-semibold transition border ${
                            active
                              ? 'bg-emerald-500 text-slate-950 border-emerald-400 font-bold'
                              : 'bg-slate-900 text-slate-200 border-slate-800 hover:border-emerald-500/50'
                          }`}
                        >
                          {formatTimeInTimezone(slot.startTime, orgTimezone)}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">
                    Phone <span className="text-slate-500 font-normal">(Phone or Email required)</span>
                  </label>
                  <input
                    type="tel"
                    placeholder="+1 555-0199"
                    value={customerPhone}
                    onChange={(e) => setCustomerPhone(e.target.value)}
                    className="w-full bg-slate-950 border border-slate-800 rounded-xl px-4 py-2 text-xs text-white focus:outline-none focus:border-emerald-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">
                    Email <span className="text-slate-500 font-normal">(Optional if phone set)</span>
                  </label>
                  <input
                    type="email"
                    placeholder="john@example.com"
                    value={customerEmail}
                    onChange={(e) => setCustomerEmail(e.target.value)}
                    className="w-full bg-slate-950 border border-slate-800 rounded-xl px-4 py-2 text-xs text-white focus:outline-none focus:border-emerald-500"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">Notes</label>
                <textarea
                  rows={2}
                  placeholder="Optional appointment notes..."
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl px-4 py-2 text-xs text-white focus:outline-none focus:border-emerald-500 resize-none"
                />
              </div>

              <div className="flex items-center justify-end space-x-3 pt-3 border-t border-slate-800">
                <button
                  type="button"
                  onClick={() => setShowAddModal(false)}
                  className="px-4 py-2 text-xs font-semibold text-slate-400 hover:text-white transition"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={bookingSubmitting || !selectedStartTime}
                  className="px-5 py-2 bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-xs rounded-xl transition shadow-md shadow-emerald-500/20 disabled:opacity-50"
                >
                  {bookingSubmitting ? 'Booking...' : `Confirm ${termBooking}`}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
