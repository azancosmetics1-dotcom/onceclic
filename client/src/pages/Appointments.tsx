import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { api } from '../api/client';
import { useAuth } from '../context/AuthContext';
import {
  Appointment,
  AppointmentStatus,
  AvailabilityRule,
  CalendarBlock,
  CalendarBlockType,
} from '@onceclic/shared';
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
  List,
  LayoutGrid,
  ChevronLeft,
  ChevronRight,
  Ban,
  Trash2,
  X,
  CalendarClock,
} from 'lucide-react';

interface ServiceOption {
  id?: string;
  name: string;
  durationMinutes: number;
  price?: number;
}

interface StaffOption {
  id: string;
  name: string;
  isActive: boolean;
}

type CalendarSubView = 'day' | 'week' | 'month';

const SYNTHETIC_GUEST_EMAIL_RE = /@(?:phone-guest|voice-visitor|phone-caller|public-visitor)\.onceclic\.com$/i;

function getYmdInTimezone(date: Date, timezone: string): string {
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: timezone || 'UTC',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(date);
  } catch {
    return date.toISOString().slice(0, 10);
  }
}

function getTodayInTimezone(timezone: string): string {
  return getYmdInTimezone(new Date(), timezone);
}

function addDaysYmd(ymd: string, days: number): string {
  const [y, m, d] = ymd.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days, 12, 0, 0));
  return dt.toISOString().slice(0, 10);
}

function getWeekdayOfYmd(ymd: string): number {
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d, 12, 0, 0)).getUTCDay();
}

function zonedLocalToUtcIso(dateStr: string, hhmm: string, timeZone: string): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const [hh, mm] = hhmm.split(':').map(Number);
  const utcGuess = Date.UTC(y, m - 1, d, hh, mm, 0, 0);
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: timeZone || 'UTC',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).formatToParts(new Date(utcGuess));
    const get = (type: string) => Number(parts.find((p) => p.type === type)?.value || 0);
    const localHour = get('hour') === 24 ? 0 : get('hour');
    const localAsUtc = Date.UTC(get('year'), get('month') - 1, get('day'), localHour, get('minute'), 0, 0);
    const offsetMs = localAsUtc - utcGuess;
    return new Date(utcGuess - offsetMs).toISOString();
  } catch {
    return new Date(utcGuess).toISOString();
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

function formatYmdLabel(ymd: string): string {
  const [y, m, d] = ymd.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
  return dt.toLocaleDateString('en-US', {
    timeZone: 'UTC',
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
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

function doesIntervalOverlapYmd(startIso: string, endIso: string, ymd: string, timezone: string): boolean {
  const dayStartMs = new Date(zonedLocalToUtcIso(ymd, '00:00', timezone)).getTime();
  const nextDayStartMs = new Date(zonedLocalToUtcIso(addDaysYmd(ymd, 1), '00:00', timezone)).getTime();
  const startMs = new Date(startIso).getTime();
  const endMs = new Date(endIso).getTime();
  if (isNaN(startMs) || isNaN(endMs)) return false;
  return startMs < nextDayStartMs && endMs > dayStartMs;
}

export const AppointmentsPage: React.FC = () => {
  const { organization } = useAuth();
  const orgTimezone = organization?.timezone || 'UTC';

  const [appointments, setAppointments] = useState<Appointment[]>([]);
  const [rules, setRules] = useState<AvailabilityRule[]>([]);
  const [blocks, setBlocks] = useState<CalendarBlock[]>([]);
  const [staffList, setStaffList] = useState<StaffOption[]>([]);
  const [serviceOptions, setServiceOptions] = useState<ServiceOption[]>([]);
  const [activeTab, setActiveTab] = useState<'list' | 'availability'>('list');
  const [viewMode, setViewMode] = useState<'calendar' | 'list'>('calendar');
  const [calendarSubView, setCalendarSubView] = useState<CalendarSubView>('week');
  const [cursorYmd, setCursorYmd] = useState<string>(() => getTodayInTimezone(orgTimezone));
  const [filterStatus, setFilterStatus] = useState<string>('ALL');
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [showAddModal, setShowAddModal] = useState(false);
  const [showBlockModal, setShowBlockModal] = useState(false);
  const [selectedAppointment, setSelectedAppointment] = useState<Appointment | null>(null);
  const [savingRules, setSavingRules] = useState(false);
  const [rulesSavedNotice, setRulesSavedNotice] = useState<string | null>(null);

  // Reschedule state inside Appointment Details modal
  const [rescheduleOpen, setRescheduleOpen] = useState(false);
  const [rescheduleDate, setRescheduleDate] = useState<string>(() => getTodayInTimezone(orgTimezone));
  const [rescheduleSlots, setRescheduleSlots] = useState<Array<{ startTime: string; endTime: string; available: boolean }>>([]);
  const [loadingRescheduleSlots, setLoadingRescheduleSlots] = useState(false);
  const [rescheduleStartTime, setRescheduleStartTime] = useState('');
  const [rescheduleSubmitting, setRescheduleSubmitting] = useState(false);
  const [rescheduleError, setRescheduleError] = useState<string | null>(null);

  // Calendar Block form state
  const [blockTitle, setBlockTitle] = useState('');
  const [blockType, setBlockType] = useState<CalendarBlockType>('BUSINESS_BLOCK');
  const [blockDate, setBlockDate] = useState<string>(() => getTodayInTimezone(orgTimezone));
  const [blockEndDate, setBlockEndDate] = useState<string>(() => getTodayInTimezone(orgTimezone));
  const [blockStartTime, setBlockStartTime] = useState('12:00');
  const [blockEndTime, setBlockEndTime] = useState('13:00');
  const [blockIsAllDay, setBlockIsAllDay] = useState(false);
  const [blockStaffId, setBlockStaffId] = useState('');
  const [blockNotes, setBlockNotes] = useState('');
  const [blockSubmitting, setBlockSubmitting] = useState(false);
  const [blockError, setBlockError] = useState<string | null>(null);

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
      const [appts, r, orgData, salonSvcs, loadedBlocks, loadedStaff] = await Promise.all([
        api.getAppointments(),
        api.getAvailabilityRules().catch(() => []),
        api.getOrgCurrent().catch(() => null),
        api.getSalonServices().catch(() => []),
        api.getCalendarBlocks().catch(() => []),
        api.getSalonStaff().catch(() => []),
      ]);
      setAppointments(appts);
      setRules(r);
      setBlocks(Array.isArray(loadedBlocks) ? loadedBlocks : []);
      setStaffList(Array.isArray(loadedStaff) ? loadedStaff : []);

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

  // Load available slots when rescheduling an existing appointment
  useEffect(() => {
    if (!rescheduleOpen || !selectedAppointment || !rescheduleDate) return;
    let cancelled = false;
    const fetchRescheduleSlots = async () => {
      setLoadingRescheduleSlots(true);
      setRescheduleError(null);
      setRescheduleStartTime('');
      try {
        const duration = computeDurationMinutes(selectedAppointment);
        const result = await api.getAppointmentSlots(
          rescheduleDate,
          duration,
          selectedAppointment.serviceName,
          selectedAppointment.serviceId,
          selectedAppointment.partySize
        );
        if (!cancelled) {
          setRescheduleSlots(Array.isArray(result) ? result : []);
        }
      } catch (err: any) {
        if (!cancelled) {
          setRescheduleSlots([]);
          setRescheduleError(err?.message || 'Could not load slots for selected reschedule date.');
        }
      } finally {
        if (!cancelled) {
          setLoadingRescheduleSlots(false);
        }
      }
    };
    fetchRescheduleSlots();
    return () => {
      cancelled = true;
    };
  }, [rescheduleOpen, selectedAppointment, rescheduleDate]);

  const openAddModal = (prefillDate?: string) => {
    setBookingError(null);
    setSelectedDate(prefillDate || getTodayInTimezone(orgTimezone));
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

  const openBlockModal = (prefillDate?: string) => {
    const targetDate = prefillDate || getTodayInTimezone(orgTimezone);
    setBlockError(null);
    setBlockTitle('');
    setBlockType('BUSINESS_BLOCK');
    setBlockDate(targetDate);
    setBlockEndDate(targetDate);
    setBlockStartTime('12:00');
    setBlockEndTime('13:00');
    setBlockIsAllDay(false);
    setBlockStaffId('');
    setBlockNotes('');
    setShowBlockModal(true);
  };

  const openAppointmentDetails = (appt: Appointment) => {
    setSelectedAppointment(appt);
    setRescheduleOpen(false);
    setRescheduleDate(getYmdInTimezone(new Date(appt.startTime), orgTimezone));
    setRescheduleStartTime('');
    setRescheduleError(null);
  };

  const handleStatusChange = async (id: string, newStatus: AppointmentStatus) => {
    setActionError(null);
    try {
      const updated = await api.updateAppointmentStatus(id, newStatus);
      if (selectedAppointment?.id === id) {
        setSelectedAppointment(updated);
      }
      await loadData();
    } catch (err: any) {
      console.error('[Appointments] Status update failed:', err);
      setActionError(err?.message || 'Failed to update appointment status.');
    }
  };

  const handleRescheduleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedAppointment || !rescheduleStartTime || rescheduleSubmitting) return;
    setRescheduleSubmitting(true);
    setRescheduleError(null);
    try {
      const updated = await api.rescheduleAppointment(selectedAppointment.id, rescheduleStartTime);
      setSelectedAppointment(updated);
      setRescheduleOpen(false);
      await loadData();
    } catch (err: any) {
      setRescheduleError(err?.message || 'Failed to reschedule appointment.');
    } finally {
      setRescheduleSubmitting(false);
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

  const handleCreateBlock = async (e: React.FormEvent) => {
    e.preventDefault();
    if (blockSubmitting) return;
    setBlockError(null);

    const title = blockTitle.trim();
    if (!title) {
      setBlockError('Please provide a title for this blocked period or holiday.');
      return;
    }
    if (!blockDate) {
      setBlockError('Start date is required.');
      return;
    }

    let startIso: string;
    let endIso: string;
    if (blockIsAllDay) {
      const endYmd = blockEndDate && blockEndDate >= blockDate ? blockEndDate : blockDate;
      startIso = zonedLocalToUtcIso(blockDate, '00:00', orgTimezone);
      endIso = zonedLocalToUtcIso(addDaysYmd(endYmd, 1), '00:00', orgTimezone);
    } else {
      startIso = zonedLocalToUtcIso(blockDate, blockStartTime, orgTimezone);
      endIso = zonedLocalToUtcIso(blockDate, blockEndTime, orgTimezone);
    }

    if (new Date(endIso).getTime() <= new Date(startIso).getTime()) {
      setBlockError('End time must be after start time.');
      return;
    }

    setBlockSubmitting(true);
    try {
      await api.createCalendarBlock({
        title,
        blockType,
        startTime: startIso,
        endTime: endIso,
        staffId: blockType === 'STAFF_TIME_OFF' && blockStaffId ? blockStaffId : undefined,
        isAllDay: blockIsAllDay,
        notes: blockNotes.trim() || undefined,
      });
      setShowBlockModal(false);
      await loadData();
    } catch (err: any) {
      setBlockError(err?.message || 'Failed to create calendar block.');
    } finally {
      setBlockSubmitting(false);
    }
  };

  const handleDeleteBlock = async (blockId: string) => {
    setActionError(null);
    try {
      await api.deleteCalendarBlock(blockId);
      await loadData();
    } catch (err: any) {
      setActionError(err?.message || 'Failed to delete calendar block.');
    }
  };

  const handleSaveRules = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingRules(true);
    setRulesSavedNotice(null);
    setActionError(null);
    try {
      // Normalize all 7 days cleanly so missing days are explicitly persisted
      const normalizedRules: AvailabilityRule[] = [0, 1, 2, 3, 4, 5, 6].map((dayIdx) => {
        const existing = rules.find((r) => r.dayOfWeek === dayIdx);
        return (
          existing || {
            id: `temp_${dayIdx}`,
            organizationId: organization?.id || '',
            dayOfWeek: dayIdx,
            startTime: '09:00',
            endTime: '17:00',
            slotDurationMinutes: 30,
            bufferMinutes: 10,
            isAvailable: dayIdx >= 1 && dayIdx <= 5,
            createdAt: '',
            updatedAt: '',
          }
        );
      });
      await api.updateAvailabilityRules(normalizedRules);
      setRulesSavedNotice('Availability rules, slot durations, and buffers saved cleanly.');
      await loadData();
    } catch (err: any) {
      console.error('[Appointments] Rules update failed:', err);
      setActionError(err?.message || 'Failed to save availability rules.');
    } finally {
      setSavingRules(false);
    }
  };

  const updateDayRule = (dayIdx: number, patch: Partial<AvailabilityRule>) => {
    setRules((prev) => {
      const updated = [...prev];
      const idx = updated.findIndex((r) => r.dayOfWeek === dayIdx);
      if (idx >= 0) {
        updated[idx] = { ...updated[idx], ...patch };
      } else {
        updated.push({
          id: `temp_${dayIdx}`,
          organizationId: organization?.id || '',
          dayOfWeek: dayIdx,
          startTime: '09:00',
          endTime: '17:00',
          slotDurationMinutes: 30,
          bufferMinutes: 10,
          isAvailable: dayIdx >= 1 && dayIdx <= 5,
          createdAt: '',
          updatedAt: '',
          ...patch,
        });
      }
      return updated;
    });
  };

  const daysOfWeek = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const shortDays = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

  const filteredAppointments =
    filterStatus === 'ALL'
      ? appointments
      : appointments.filter((a) => a.status === filterStatus);

  const availableSlots = slots.filter((s) => s.available);
  const availableRescheduleSlots = rescheduleSlots.filter((s) => s.available);

  // Calendar grid ranges in orgTimezone
  const weekDaysYmd = useMemo(() => {
    const weekday = getWeekdayOfYmd(cursorYmd);
    const mondayOffset = weekday === 0 ? -6 : 1 - weekday;
    const mondayYmd = addDaysYmd(cursorYmd, mondayOffset);
    return Array.from({ length: 7 }, (_, i) => addDaysYmd(mondayYmd, i));
  }, [cursorYmd]);

  const monthGridYmd = useMemo(() => {
    const [y, m] = cursorYmd.split('-').map(Number);
    const firstOfMonth = `${y}-${String(m).padStart(2, '0')}-01`;
    const firstWeekday = getWeekdayOfYmd(firstOfMonth);
    const gridStartOffset = firstWeekday === 0 ? -6 : 1 - firstWeekday;
    const gridStart = addDaysYmd(firstOfMonth, gridStartOffset);
    return Array.from({ length: 42 }, (_, i) => addDaysYmd(gridStart, i));
  }, [cursorYmd]);

  const currentMonthPrefix = cursorYmd.slice(0, 7);

  const handleNavigateCalendar = (dir: -1 | 1) => {
    if (calendarSubView === 'day') {
      setCursorYmd((prev) => addDaysYmd(prev, dir));
    } else if (calendarSubView === 'week') {
      setCursorYmd((prev) => addDaysYmd(prev, dir * 7));
    } else {
      const [y, m] = cursorYmd.split('-').map(Number);
      const nextDt = new Date(Date.UTC(y, m - 1 + dir, 1, 12, 0, 0));
      setCursorYmd(nextDt.toISOString().slice(0, 10));
    }
  };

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
              ? `Native reservation schedule, party sizes, blocks, and availability (${orgTimezone}).`
              : isClinic
              ? `Native appointment schedule, consultation slots, blocks, and availability (${orgTimezone}).`
              : `Native booking schedule, service slots, blocks, and availability (${orgTimezone}).`}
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
            <>
              <div className="flex rounded-xl bg-slate-900 border border-slate-800 p-1">
                <button
                  type="button"
                  onClick={() => setViewMode('calendar')}
                  className={`inline-flex items-center space-x-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold transition ${
                    viewMode === 'calendar' ? 'bg-slate-800 text-emerald-400' : 'text-slate-400 hover:text-white'
                  }`}
                >
                  <LayoutGrid className="w-3.5 h-3.5" />
                  <span>Calendar</span>
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode('list')}
                  className={`inline-flex items-center space-x-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold transition ${
                    viewMode === 'list' ? 'bg-slate-800 text-emerald-400' : 'text-slate-400 hover:text-white'
                  }`}
                >
                  <List className="w-3.5 h-3.5" />
                  <span>List</span>
                </button>
              </div>

              <button
                type="button"
                onClick={() => openBlockModal(cursorYmd)}
                className="inline-flex items-center space-x-1.5 px-3.5 py-2 bg-slate-800 hover:bg-slate-700 text-amber-300 border border-amber-500/30 font-semibold text-xs rounded-xl transition shrink-0"
              >
                <Ban className="w-3.5 h-3.5" />
                <span>Block Time / Holiday</span>
              </button>

              <button
                type="button"
                onClick={() => openAddModal(cursorYmd)}
                className="inline-flex items-center space-x-1.5 px-4 py-2 bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-xs rounded-xl transition shadow-md shadow-emerald-500/20 shrink-0"
              >
                <Plus className="w-4 h-4" />
                <span>Add {termBooking}</span>
              </button>
            </>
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
          ) : viewMode === 'calendar' ? (
            <div className="space-y-5">
              {/* Calendar Navigation Toolbar */}
              <div className="bg-slate-900 border border-slate-800 rounded-2xl p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-center space-x-2">
                  <button
                    type="button"
                    onClick={() => handleNavigateCalendar(-1)}
                    className="p-2 rounded-lg bg-slate-950 border border-slate-800 text-slate-300 hover:text-white"
                    aria-label="Previous period"
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setCursorYmd(getTodayInTimezone(orgTimezone))}
                    className="px-3 py-1.5 rounded-lg bg-slate-950 border border-slate-800 text-xs font-semibold text-emerald-400 hover:border-emerald-500/40"
                  >
                    Today
                  </button>
                  <button
                    type="button"
                    onClick={() => handleNavigateCalendar(1)}
                    className="p-2 rounded-lg bg-slate-950 border border-slate-800 text-slate-300 hover:text-white"
                    aria-label="Next period"
                  >
                    <ChevronRight className="w-4 h-4" />
                  </button>
                  <span className="text-xs sm:text-sm font-bold text-white ml-2">
                    {calendarSubView === 'day'
                      ? formatYmdLabel(cursorYmd)
                      : calendarSubView === 'week'
                      ? `${formatYmdLabel(weekDaysYmd[0])} – ${formatYmdLabel(weekDaysYmd[6])}`
                      : new Date(Date.UTC(Number(cursorYmd.slice(0, 4)), Number(cursorYmd.slice(5, 7)) - 1, 15)).toLocaleDateString('en-US', {
                          timeZone: 'UTC',
                          month: 'long',
                          year: 'numeric',
                        })}
                  </span>
                </div>

                <div className="flex rounded-xl bg-slate-950 border border-slate-800 p-1 self-start sm:self-auto">
                  {(['day', 'week', 'month'] as CalendarSubView[]).map((sub) => (
                    <button
                      key={sub}
                      type="button"
                      onClick={() => setCalendarSubView(sub)}
                      className={`px-3 py-1 rounded-lg text-xs font-semibold capitalize transition ${
                        calendarSubView === sub
                          ? 'bg-emerald-500 text-slate-950'
                          : 'text-slate-400 hover:text-white'
                      }`}
                    >
                      {sub}
                    </button>
                  ))}
                </div>
              </div>

              {/* DAY VIEW */}
              {calendarSubView === 'day' && (() => {
                const weekday = getWeekdayOfYmd(cursorYmd);
                const dayRule = rules.find((r) => r.dayOfWeek === weekday);
                const dayClosed = dayRule ? !dayRule.isAvailable : weekday === 0 || weekday === 6;
                const dayAppts = filteredAppointments.filter(
                  (a) => getYmdInTimezone(new Date(a.startTime), orgTimezone) === cursorYmd
                );
                const dayBlocks = blocks.filter((b) => doesIntervalOverlapYmd(b.startTime, b.endTime, cursorYmd, orgTimezone));

                return (
                  <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-800">
                      <div>
                        <h3 className="text-sm font-bold text-white">{formatYmdLabel(cursorYmd)}</h3>
                        <p className="text-[11px] text-slate-400">
                          {dayClosed
                            ? 'Closed per weekly availability rules'
                            : `Open ${dayRule?.startTime || '09:00'} – ${dayRule?.endTime || '17:00'} (${orgTimezone})`}
                        </p>
                      </div>
                      <div className="flex items-center space-x-2">
                        <button
                          type="button"
                          onClick={() => openBlockModal(cursorYmd)}
                          className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-amber-300 text-xs font-semibold"
                        >
                          Block Date/Time
                        </button>
                        <button
                          type="button"
                          onClick={() => openAddModal(cursorYmd)}
                          className="px-3 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-bold"
                        >
                          + Book on Day
                        </button>
                      </div>
                    </div>

                    {dayBlocks.length > 0 && (
                      <div className="space-y-2">
                        {dayBlocks.map((blk) => (
                          <div
                            key={blk.id}
                            className="flex items-center justify-between p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-xs"
                          >
                            <div className="flex items-center space-x-2.5">
                              <Ban className="w-4 h-4 text-amber-400 shrink-0" />
                              <div>
                                <span className="font-bold text-amber-200">{blk.title}</span>
                                <span className="ml-2 px-1.5 py-0.5 rounded bg-amber-500/20 text-[10px] font-semibold text-amber-300">
                                  {blk.blockType.replace(/_/g, ' ')}
                                </span>
                                <div className="text-[11px] text-amber-200/80 font-mono mt-0.5">
                                  {blk.isAllDay
                                    ? 'All Day'
                                    : `${formatTimeInTimezone(blk.startTime, orgTimezone)} – ${formatTimeInTimezone(blk.endTime, orgTimezone)}`}
                                </div>
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={() => handleDeleteBlock(blk.id)}
                              className="p-1.5 text-amber-300 hover:text-rose-400 transition"
                              title="Remove block"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        ))}
                      </div>
                    )}

                    {dayAppts.length === 0 ? (
                      <div className="text-center py-10 text-xs text-slate-400">
                        No {termBookings.toLowerCase()} scheduled on {formatYmdLabel(cursorYmd)}.
                      </div>
                    ) : (
                      <div className="space-y-2.5">
                        {dayAppts.map((appt) => {
                          const src = resolveBookingSource(appt);
                          return (
                            <button
                              key={appt.id}
                              type="button"
                              onClick={() => openAppointmentDetails(appt)}
                              className="w-full text-left p-3.5 rounded-xl bg-slate-950 border border-slate-800 hover:border-emerald-500/50 transition flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                            >
                              <div className="space-y-1">
                                <div className="flex items-center space-x-2 flex-wrap">
                                  <span className="font-mono text-xs font-bold text-emerald-400">
                                    {formatTimeInTimezone(appt.startTime, orgTimezone)} – {formatTimeInTimezone(appt.endTime, orgTimezone)}
                                  </span>
                                  <span className="text-sm font-bold text-white">{appt.customerName}</span>
                                </div>
                                <div className="text-xs text-slate-400">
                                  {appt.serviceName} &bull; {computeDurationMinutes(appt)} min
                                </div>
                              </div>
                              <div className="flex items-center space-x-2">
                                <span className="inline-flex items-center space-x-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-slate-800 text-slate-300 border border-slate-700">
                                  {src === 'AI' ? 'AI Receptionist' : src === 'MANUAL' ? 'Manual' : 'Legacy / Unknown'}
                                </span>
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
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })()}

              {/* WEEK VIEW */}
              {calendarSubView === 'week' && (
                <div className="grid grid-cols-1 md:grid-cols-7 gap-3">
                  {weekDaysYmd.map((ymd) => {
                    const weekday = getWeekdayOfYmd(ymd);
                    const dayRule = rules.find((r) => r.dayOfWeek === weekday);
                    const isClosed = dayRule ? !dayRule.isAvailable : weekday === 0 || weekday === 6;
                    const isToday = ymd === getTodayInTimezone(orgTimezone);
                    const dayAppts = filteredAppointments.filter(
                      (a) => getYmdInTimezone(new Date(a.startTime), orgTimezone) === ymd
                    );
                    const dayBlocks = blocks.filter((b) => doesIntervalOverlapYmd(b.startTime, b.endTime, ymd, orgTimezone));

                    return (
                      <div
                        key={ymd}
                        className={`bg-slate-900 border rounded-2xl p-3 flex flex-col min-h-[220px] ${
                          isToday ? 'border-emerald-500/60' : 'border-slate-800'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => {
                            setCursorYmd(ymd);
                            setCalendarSubView('day');
                          }}
                          className="text-left pb-2 mb-2 border-b border-slate-800/80 hover:opacity-90"
                        >
                          <div className="flex items-center justify-between">
                            <span className="text-[11px] font-bold uppercase text-slate-400">
                              {shortDays[weekday]}
                            </span>
                            {isClosed && (
                              <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-800 text-slate-400">
                                Closed
                              </span>
                            )}
                          </div>
                          <div className={`text-sm font-black mt-0.5 ${isToday ? 'text-emerald-400' : 'text-white'}`}>
                            {ymd.slice(5)}
                          </div>
                        </button>

                        <div className="space-y-1.5 flex-1">
                          {dayBlocks.map((blk) => (
                            <div
                              key={blk.id}
                              className="p-1.5 rounded-lg bg-amber-500/10 border border-amber-500/30 text-[10px] text-amber-200 flex items-center justify-between gap-1"
                              title={blk.title}
                            >
                              <span className="truncate font-semibold">{blk.title}</span>
                              <button
                                type="button"
                                onClick={() => handleDeleteBlock(blk.id)}
                                className="text-amber-300 hover:text-rose-400 shrink-0"
                                title="Delete block"
                              >
                                <X className="w-3 h-3" />
                              </button>
                            </div>
                          ))}

                          {dayAppts.map((appt) => {
                            const src = resolveBookingSource(appt);
                            return (
                              <button
                                key={appt.id}
                                type="button"
                                onClick={() => openAppointmentDetails(appt)}
                                className={`w-full text-left p-2 rounded-lg border text-[11px] transition ${
                                  appt.status === AppointmentStatus.CANCELED
                                    ? 'bg-rose-950/30 border-rose-800/40 text-rose-200 opacity-70'
                                    : 'bg-slate-950 border-slate-800 hover:border-emerald-500/50 text-slate-200'
                                }`}
                              >
                                <div className="font-mono font-bold text-emerald-400 text-[10px]">
                                  {formatTimeInTimezone(appt.startTime, orgTimezone)}
                                </div>
                                <div className="font-bold truncate">{appt.customerName}</div>
                                <div className="text-[10px] text-slate-400 truncate">{appt.serviceName}</div>
                                <div className="mt-1 flex items-center justify-between text-[9px] text-slate-400">
                                  <span>{appt.status}</span>
                                  <span>{src === 'AI' ? 'AI' : src === 'MANUAL' ? 'Manual' : '—'}</span>
                                </div>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {/* MONTH VIEW */}
              {calendarSubView === 'month' && (
                <div className="bg-slate-900 border border-slate-800 rounded-2xl p-3 sm:p-4 overflow-x-auto">
                  <div className="grid grid-cols-7 gap-1.5 min-w-[640px]">
                    {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d) => (
                      <div key={d} className="text-center text-[11px] font-bold uppercase text-slate-500 py-1.5">
                        {d}
                      </div>
                    ))}
                    {monthGridYmd.map((ymd) => {
                      const inMonth = ymd.startsWith(currentMonthPrefix);
                      const isToday = ymd === getTodayInTimezone(orgTimezone);
                      const dayAppts = filteredAppointments.filter(
                        (a) => getYmdInTimezone(new Date(a.startTime), orgTimezone) === ymd
                      );
                      const dayBlocks = blocks.filter((b) => doesIntervalOverlapYmd(b.startTime, b.endTime, ymd, orgTimezone));

                      return (
                        <button
                          key={ymd}
                          type="button"
                          onClick={() => {
                            setCursorYmd(ymd);
                            setCalendarSubView('day');
                          }}
                          className={`min-h-[86px] p-2 rounded-xl border text-left transition flex flex-col justify-between ${
                            isToday
                              ? 'border-emerald-500/60 bg-emerald-500/5'
                              : inMonth
                              ? 'border-slate-800 bg-slate-950/80 hover:border-slate-700'
                              : 'border-slate-900 bg-slate-950/30 opacity-50'
                          }`}
                        >
                          <div className="flex items-center justify-between w-full">
                            <span className={`text-xs font-bold ${isToday ? 'text-emerald-400' : 'text-slate-200'}`}>
                              {Number(ymd.slice(8))}
                            </span>
                            {dayBlocks.length > 0 && (
                              <span className="w-2 h-2 rounded-full bg-amber-400" title="Blocked / Holiday" />
                            )}
                          </div>
                          <div className="space-y-1 w-full mt-1">
                            {dayBlocks.slice(0, 1).map((b) => (
                              <div key={b.id} className="truncate px-1 py-0.5 rounded bg-amber-500/15 text-[9px] text-amber-300 font-semibold">
                                {b.title}
                              </div>
                            ))}
                            {dayAppts.slice(0, 2).map((a) => (
                              <div key={a.id} className="truncate px-1 py-0.5 rounded bg-emerald-500/15 text-[9px] text-emerald-300 font-medium">
                                {formatTimeInTimezone(a.startTime, orgTimezone)} {a.customerName}
                              </div>
                            ))}
                            {dayAppts.length > 2 && (
                              <div className="text-[9px] text-slate-400 font-semibold">
                                +{dayAppts.length - 2} more
                              </div>
                            )}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Active Calendar Blocks & Holidays List */}
              {blocks.length > 0 && (
                <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 sm:p-5 space-y-3">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400 flex items-center space-x-2">
                    <Ban className="w-3.5 h-3.5 text-amber-400" />
                    <span>Scheduled Blocks, Breaks &amp; Holidays ({blocks.length})</span>
                  </h3>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                    {blocks.map((blk) => (
                      <div
                        key={blk.id}
                        className="flex items-center justify-between p-3 rounded-xl bg-slate-950 border border-slate-800 text-xs"
                      >
                        <div className="min-w-0 pr-2">
                          <div className="flex items-center space-x-2">
                            <span className="font-bold text-white truncate">{blk.title}</span>
                            <span className="px-2 py-0.5 rounded-full bg-amber-500/15 border border-amber-500/30 text-[10px] font-semibold text-amber-300 shrink-0">
                              {blk.blockType.replace(/_/g, ' ')}
                            </span>
                          </div>
                          <div className="text-[11px] font-mono text-slate-400 mt-0.5">
                            {formatDateInTimezone(blk.startTime, orgTimezone)}{' '}
                            {blk.isAllDay
                              ? '(All Day)'
                              : `${formatTimeInTimezone(blk.startTime, orgTimezone)} – ${formatTimeInTimezone(blk.endTime, orgTimezone)}`}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleDeleteBlock(blk.id)}
                          className="p-1.5 text-slate-400 hover:text-rose-400 transition shrink-0"
                          title="Delete block"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}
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
                              <button
                                onClick={() => openAppointmentDetails(appt)}
                                className="px-2.5 py-1 bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 text-[11px] font-semibold rounded-lg transition"
                              >
                                Details
                              </button>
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
              Configure which days, operating hours, slot durations, and buffer minutes your business accepts appointments ({orgTimezone}).
            </p>
          </div>

          {rulesSavedNotice && (
            <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-xs text-emerald-300">
              {rulesSavedNotice}
            </div>
          )}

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
                  className="flex flex-col lg:flex-row lg:items-center justify-between p-3.5 bg-slate-950 border border-slate-850 rounded-2xl gap-3 min-w-0"
                >
                  <div className="flex items-center space-x-3 w-36">
                    <input
                      type="checkbox"
                      checked={rule.isAvailable}
                      onChange={(e) => updateDayRule(dayIdx, { isAvailable: e.target.checked })}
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
                          onChange={(e) => updateDayRule(dayIdx, { startTime: e.target.value })}
                          className="bg-slate-900 border border-slate-800 rounded-lg px-2.5 py-1 text-white text-xs"
                        />
                      </div>
                      <div className="flex items-center space-x-1.5">
                        <span className="text-slate-400">Close:</span>
                        <input
                          type="time"
                          value={rule.endTime}
                          onChange={(e) => updateDayRule(dayIdx, { endTime: e.target.value })}
                          className="bg-slate-900 border border-slate-800 rounded-lg px-2.5 py-1 text-white text-xs"
                        />
                      </div>
                      <div className="flex items-center space-x-1.5">
                        <span className="text-slate-400">Slot (min):</span>
                        <input
                          type="number"
                          min={5}
                          max={480}
                          step={5}
                          value={rule.slotDurationMinutes || 30}
                          onChange={(e) =>
                            updateDayRule(dayIdx, {
                              slotDurationMinutes: Math.max(5, parseInt(e.target.value, 10) || 30),
                            })
                          }
                          className="w-16 bg-slate-900 border border-slate-800 rounded-lg px-2 py-1 text-white text-xs"
                        />
                      </div>
                      <div className="flex items-center space-x-1.5">
                        <span className="text-slate-400">Buffer (min):</span>
                        <input
                          type="number"
                          min={0}
                          max={120}
                          step={5}
                          value={rule.bufferMinutes ?? 10}
                          onChange={(e) =>
                            updateDayRule(dayIdx, {
                              bufferMinutes: Math.max(0, parseInt(e.target.value, 10) || 0),
                            })
                          }
                          className="w-16 bg-slate-900 border border-slate-800 rounded-lg px-2 py-1 text-white text-xs"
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

      {/* Block Time / Holiday Modal */}
      {showBlockModal && (
        <div className="fixed inset-0 bg-slate-950/80 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-slate-800 rounded-3xl max-w-md w-full p-5 sm:p-7 space-y-5 shadow-2xl">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-bold text-white flex items-center space-x-2">
                <Ban className="w-5 h-5 text-amber-400" />
                <span>Block Time / Holiday</span>
              </h2>
              <button
                type="button"
                onClick={() => setShowBlockModal(false)}
                className="text-slate-400 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {blockError && (
              <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-300">
                {blockError}
              </div>
            )}

            <form onSubmit={handleCreateBlock} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">Title</label>
                <input
                  type="text"
                  required
                  placeholder="Lunch Break, Holiday Closure, or Staff Time Off"
                  value={blockTitle}
                  onChange={(e) => setBlockTitle(e.target.value)}
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl px-4 py-2 text-xs text-white focus:outline-none focus:border-emerald-500"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">Block Type</label>
                  <select
                    value={blockType}
                    onChange={(e) => setBlockType(e.target.value as CalendarBlockType)}
                    className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-emerald-500"
                  >
                    <option value="BUSINESS_BLOCK">Blocked Period / Break</option>
                    <option value="HOLIDAY">Holiday / Full Closure</option>
                    <option value="STAFF_TIME_OFF">Staff Time Off</option>
                  </select>
                </div>

                {blockType === 'STAFF_TIME_OFF' && staffList.length > 0 && (
                  <div>
                    <label className="block text-xs font-semibold text-slate-300 mb-1">Staff Member</label>
                    <select
                      value={blockStaffId}
                      onChange={(e) => setBlockStaffId(e.target.value)}
                      className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-emerald-500"
                    >
                      <option value="">All / Unspecified</option>
                      {staffList.map((st) => (
                        <option key={st.id} value={st.id}>
                          {st.name}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>

              <label className="flex items-center space-x-2 text-xs text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={blockIsAllDay}
                  onChange={(e) => setBlockIsAllDay(e.target.checked)}
                  className="w-4 h-4 rounded accent-emerald-500"
                />
                <span>All-day closure ({orgTimezone})</span>
              </label>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">
                    {blockIsAllDay ? 'Start Date' : 'Date'}
                  </label>
                  <input
                    type="date"
                    required
                    value={blockDate}
                    onChange={(e) => setBlockDate(e.target.value)}
                    className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white"
                  />
                </div>
                {blockIsAllDay ? (
                  <div>
                    <label className="block text-xs font-semibold text-slate-300 mb-1">End Date</label>
                    <input
                      type="date"
                      required
                      min={blockDate}
                      value={blockEndDate}
                      onChange={(e) => setBlockEndDate(e.target.value)}
                      className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white"
                    />
                  </div>
                ) : (
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block text-xs font-semibold text-slate-300 mb-1">Start</label>
                      <input
                        type="time"
                        required
                        value={blockStartTime}
                        onChange={(e) => setBlockStartTime(e.target.value)}
                        className="w-full bg-slate-950 border border-slate-800 rounded-xl px-2 py-2 text-xs text-white"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-300 mb-1">End</label>
                      <input
                        type="time"
                        required
                        value={blockEndTime}
                        onChange={(e) => setBlockEndTime(e.target.value)}
                        className="w-full bg-slate-950 border border-slate-800 rounded-xl px-2 py-2 text-xs text-white"
                      />
                    </div>
                  </div>
                )}
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">Notes (Optional)</label>
                <input
                  type="text"
                  value={blockNotes}
                  onChange={(e) => setBlockNotes(e.target.value)}
                  placeholder="Optional reason or internal note"
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white"
                />
              </div>

              <div className="flex items-center justify-end space-x-3 pt-2 border-t border-slate-800">
                <button
                  type="button"
                  onClick={() => setShowBlockModal(false)}
                  className="px-4 py-2 text-xs font-semibold text-slate-400 hover:text-white"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={blockSubmitting}
                  className="px-5 py-2 bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs rounded-xl transition disabled:opacity-50"
                >
                  {blockSubmitting ? 'Saving...' : 'Save Block'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Appointment Details & Reschedule Modal */}
      {selectedAppointment && (
        <div className="fixed inset-0 bg-slate-950/80 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-slate-800 rounded-3xl max-w-lg w-full p-5 sm:p-7 space-y-5 shadow-2xl max-h-[90vh] overflow-y-auto">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="text-lg font-bold text-white">{selectedAppointment.customerName}</h2>
                <p className="text-xs text-emerald-400 font-semibold mt-0.5">
                  {selectedAppointment.serviceName} &bull; {computeDurationMinutes(selectedAppointment)} min
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedAppointment(null)}
                className="text-slate-400 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="bg-slate-950 border border-slate-800 rounded-2xl p-4 space-y-2 text-xs">
              <div className="flex justify-between">
                <span className="text-slate-400">Date &amp; Time ({orgTimezone}):</span>
                <span className="font-mono font-semibold text-white">
                  {formatDateInTimezone(selectedAppointment.startTime, orgTimezone)}{' '}
                  {formatTimeInTimezone(selectedAppointment.startTime, orgTimezone)} –{' '}
                  {formatTimeInTimezone(selectedAppointment.endTime, orgTimezone)}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400">Status:</span>
                <Badge
                  variant={
                    selectedAppointment.status === AppointmentStatus.CONFIRMED
                      ? 'success'
                      : selectedAppointment.status === AppointmentStatus.REQUESTED
                      ? 'warning'
                      : selectedAppointment.status === AppointmentStatus.COMPLETED
                      ? 'info'
                      : 'danger'
                  }
                >
                  {selectedAppointment.status}
                </Badge>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400">Source:</span>
                <span className="text-slate-200 font-semibold">
                  {resolveBookingSource(selectedAppointment) === 'AI'
                    ? 'AI Receptionist'
                    : resolveBookingSource(selectedAppointment) === 'MANUAL'
                    ? 'Manual'
                    : 'Legacy / Unknown'}
                </span>
              </div>
              {selectedAppointment.customerPhone && (
                <div className="flex justify-between">
                  <span className="text-slate-400">Phone:</span>
                  <span className="font-mono text-slate-200">{selectedAppointment.customerPhone}</span>
                </div>
              )}
              {selectedAppointment.customerEmail &&
                !SYNTHETIC_GUEST_EMAIL_RE.test(selectedAppointment.customerEmail) && (
                  <div className="flex justify-between">
                    <span className="text-slate-400">Email:</span>
                    <span className="text-slate-200">{selectedAppointment.customerEmail}</span>
                  </div>
                )}
              {selectedAppointment.partySize && (
                <div className="flex justify-between">
                  <span className="text-slate-400">Party Size:</span>
                  <span className="text-slate-200">{selectedAppointment.partySize} guests</span>
                </div>
              )}
              {selectedAppointment.notes && (
                <div className="pt-2 border-t border-slate-800/80 text-slate-300">
                  <span className="text-slate-500 block text-[11px] mb-0.5">Notes:</span>
                  {selectedAppointment.notes}
                </div>
              )}
            </div>

            {selectedAppointment.status !== AppointmentStatus.CANCELED && (
              <div className="space-y-3">
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => setRescheduleOpen((v) => !v)}
                    className="inline-flex items-center space-x-1.5 px-3.5 py-2 bg-slate-800 hover:bg-slate-700 text-emerald-300 border border-emerald-500/30 rounded-xl text-xs font-semibold"
                  >
                    <CalendarClock className="w-3.5 h-3.5" />
                    <span>{rescheduleOpen ? 'Hide Reschedule' : 'Reschedule'}</span>
                  </button>
                  {selectedAppointment.status !== AppointmentStatus.CONFIRMED && (
                    <button
                      type="button"
                      onClick={() => handleStatusChange(selectedAppointment.id, AppointmentStatus.CONFIRMED)}
                      className="px-3 py-2 bg-emerald-500/15 text-emerald-400 border border-emerald-500/30 rounded-xl text-xs font-semibold"
                    >
                      Confirm
                    </button>
                  )}
                  {selectedAppointment.status === AppointmentStatus.CONFIRMED && (
                    <button
                      type="button"
                      onClick={() => handleStatusChange(selectedAppointment.id, AppointmentStatus.COMPLETED)}
                      className="px-3 py-2 bg-sky-500/15 text-sky-400 border border-sky-500/30 rounded-xl text-xs font-semibold"
                    >
                      Complete
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => handleStatusChange(selectedAppointment.id, AppointmentStatus.CANCELED)}
                    className="px-3 py-2 bg-rose-500/15 text-rose-400 border border-rose-500/30 rounded-xl text-xs font-semibold"
                  >
                    Cancel {termBooking}
                  </button>
                </div>

                {rescheduleOpen && (
                  <form onSubmit={handleRescheduleSubmit} className="bg-slate-950 border border-slate-800 rounded-2xl p-4 space-y-3">
                    <div className="text-xs font-bold text-white">Select New Date &amp; Time ({orgTimezone})</div>
                    {rescheduleError && (
                      <div className="p-2.5 rounded-lg bg-rose-500/10 border border-rose-500/30 text-xs text-rose-300">
                        {rescheduleError}
                      </div>
                    )}
                    <input
                      type="date"
                      min={getTodayInTimezone(orgTimezone)}
                      value={rescheduleDate}
                      onChange={(e) => setRescheduleDate(e.target.value)}
                      className="w-full bg-slate-900 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white"
                    />
                    {loadingRescheduleSlots ? (
                      <div className="text-xs text-slate-400">Loading available slots...</div>
                    ) : availableRescheduleSlots.length === 0 ? (
                      <div className="text-xs text-slate-400">No available slots on {rescheduleDate}.</div>
                    ) : (
                      <div className="grid grid-cols-3 gap-2 max-h-36 overflow-y-auto">
                        {availableRescheduleSlots.map((slot) => (
                          <button
                            key={slot.startTime}
                            type="button"
                            onClick={() => setRescheduleStartTime(slot.startTime)}
                            className={`px-2 py-1.5 rounded-lg text-xs font-semibold border transition ${
                              rescheduleStartTime === slot.startTime
                                ? 'bg-emerald-500 text-slate-950 border-emerald-400 font-bold'
                                : 'bg-slate-900 text-slate-200 border-slate-800 hover:border-emerald-500/50'
                            }`}
                          >
                            {formatTimeInTimezone(slot.startTime, orgTimezone)}
                          </button>
                        ))}
                      </div>
                    )}
                    <div className="flex justify-end">
                      <button
                        type="submit"
                        disabled={rescheduleSubmitting || !rescheduleStartTime}
                        className="px-4 py-2 bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-xs rounded-xl disabled:opacity-50"
                      >
                        {rescheduleSubmitting ? 'Rescheduling...' : 'Confirm Reschedule'}
                      </button>
                    </div>
                  </form>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
