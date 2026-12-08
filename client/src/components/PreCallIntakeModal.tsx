import React, { useEffect, useRef, useState } from 'react';
import {
  PreCallIntakeInput,
  ServiceItem,
  WidgetSettings,
  validatePreCallIntakeForm,
} from '@onceclic/shared';
import { X, Volume2, ShieldCheck, AlertCircle, Calendar, Clock } from 'lucide-react';

export interface PreCallIntakeModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSubmitIntake: (intake: PreCallIntakeInput) => Promise<void>;
  businessName: string;
  agentName?: string;
  services: ServiceItem[];
  timezone?: string;
  widgetSettings?: Partial<WidgetSettings>;
  initialName?: string;
  initialPhone?: string;
  initialEmail?: string;
}

function getTodayYmdInTimezone(tz?: string): string {
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: tz || 'UTC',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date());
  } catch {
    return new Date().toISOString().split('T')[0];
  }
}

export const PreCallIntakeModal: React.FC<PreCallIntakeModalProps> = ({
  isOpen,
  onClose,
  onSubmitIntake,
  businessName,
  agentName = 'Luna',
  services,
  timezone,
  widgetSettings,
  initialName = '',
  initialPhone = '',
  initialEmail = '',
}) => {
  const [customerName, setCustomerName] = useState(initialName);
  const [customerPhone, setCustomerPhone] = useState(initialPhone);
  const [customerEmail, setCustomerEmail] = useState(initialEmail);
  const [serviceId, setServiceId] = useState('');
  const [preferredDate, setPreferredDate] = useState('');
  const [preferredTime, setPreferredTime] = useState('');
  const [consentAccepted, setConsentAccepted] = useState(false);

  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const submittingRef = useRef(false);

  useEffect(() => {
    if (isOpen) {
      if (initialName && !customerName) setCustomerName(initialName);
      if (initialPhone && !customerPhone) setCustomerPhone(initialPhone);
      if (initialEmail && !customerEmail) setCustomerEmail(initialEmail);
      setFieldErrors({});
      setSubmitError(null);
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const activeServices = (Array.isArray(services) ? services : []).filter(
    (s) => s && s.isActive !== false && typeof s.id === 'string' && s.id.trim().length > 0 && !/^cfg_/i.test(s.id)
  );
  const selectedServiceObj = activeServices.find((s) => s.id === serviceId);
  const todayIso = getTodayYmdInTimezone(timezone);

  const themePrimary = widgetSettings?.primaryColor || '#10b981';
  const themeSecondary = widgetSettings?.secondaryColor || '#059669';
  const themeBackground = widgetSettings?.backgroundColor || '#0f172a';
  const themeText = widgetSettings?.textColor || '#f8fafc';
  const themeButton = widgetSettings?.buttonColor || themePrimary;
  const themeAccent = widgetSettings?.accentColor || '#34d399';
  const themeLogoUrl = widgetSettings?.logoUrl || '';

  const handleFormSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submittingRef.current || submitting) return;

    const validation = validatePreCallIntakeForm(
      {
        customerName,
        customerPhone,
        customerEmail,
        serviceId,
        serviceName: selectedServiceObj?.name,
        preferredDate: preferredDate || undefined,
        preferredTime: preferredTime || undefined,
        consentAccepted,
      },
      { todayIso }
    );

    if (!validation.valid || !validation.normalized) {
      setFieldErrors(validation.errors);
      setSubmitError(Object.values(validation.errors)[0] || 'Please fix the highlighted fields.');
      return;
    }

    if (!selectedServiceObj) {
      setFieldErrors({ serviceId: 'Please choose an active service for this business.' });
      setSubmitError('Please choose an active service for this business.');
      return;
    }

    setFieldErrors({});
    setSubmitError(null);
    setSubmitting(true);
    submittingRef.current = true;

    try {
      await onSubmitIntake(validation.normalized);
    } catch (err: any) {
      setSubmitError(err?.message || 'Unable to start voice session. Please review your details and try again.');
      if (err?.fieldErrors && typeof err.fieldErrors === 'object') {
        setFieldErrors(err.fieldErrors);
      }
    } finally {
      setSubmitting(false);
      submittingRef.current = false;
    }
  };

  return (
    <div
      className="fixed inset-0 bg-slate-950/80 backdrop-blur-sm z-50 flex items-center justify-center p-3 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="precall-intake-title"
    >
      <div
        className="w-full max-w-md rounded-2xl border shadow-2xl relative max-h-[92dvh] overflow-y-auto p-4 sm:p-6 space-y-4"
        style={{
          backgroundColor: themeBackground,
          color: themeText,
          borderColor: `${themeAccent}44`,
        }}
      >
        <button
          type="button"
          onClick={onClose}
          disabled={submitting}
          aria-label="Close pre-call form"
          className="absolute top-3.5 right-3.5 p-1.5 rounded-lg opacity-70 hover:opacity-100 transition disabled:opacity-30"
          style={{ color: themeText }}
        >
          <X className="w-4 h-4" />
        </button>

        {/* Header */}
        <div className="flex items-center space-x-3 pr-7">
          <div
            className="w-10 h-10 rounded-xl flex items-center justify-center text-white shrink-0 overflow-hidden shadow-md"
            style={{ background: `linear-gradient(135deg, ${themeSecondary}, ${themePrimary})` }}
          >
            {themeLogoUrl ? (
              <img src={themeLogoUrl} alt={businessName} className="w-full h-full object-cover" />
            ) : (
              <Volume2 className="w-5 h-5" />
            )}
          </div>
          <div className="min-w-0">
            <h3 id="precall-intake-title" className="text-sm sm:text-base font-bold truncate">
              Before you talk to {agentName}
            </h3>
            <p className="text-[11px] opacity-75 truncate">
              {businessName} &bull; Share your details to start instant voice booking
            </p>
          </div>
        </div>

        {submitError && (
          <div
            className="p-2.5 rounded-xl bg-rose-500/15 border border-rose-500/40 text-rose-200 text-xs flex items-start space-x-2"
            role="alert"
          >
            <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
            <span>{submitError}</span>
          </div>
        )}

        {activeServices.length === 0 ? (
          <div className="p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-200 text-xs space-y-2">
            <p className="font-semibold">No bookable services are currently available for voice scheduling.</p>
            <p className="opacity-80">Please send a message in chat or contact {businessName} directly.</p>
            <button
              type="button"
              onClick={onClose}
              className="mt-1 px-3 py-1.5 rounded-lg bg-slate-800 text-white text-xs font-semibold"
            >
              Close
            </button>
          </div>
        ) : (
          <form onSubmit={handleFormSubmit} noValidate className="space-y-3.5">
            {/* Full Name */}
            <div>
              <label htmlFor="intake-full-name" className="block text-xs font-semibold mb-1">
                Full Name <span className="text-rose-400">*</span>
              </label>
              <input
                id="intake-full-name"
                type="text"
                required
                placeholder="e.g. Kamran Ali"
                value={customerName}
                onChange={(e) => {
                  setCustomerName(e.target.value);
                  if (fieldErrors.customerName) {
                    setFieldErrors((prev) => ({ ...prev, customerName: '' }));
                  }
                }}
                disabled={submitting}
                className="w-full bg-slate-950/80 border border-slate-700/80 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-emerald-400"
              />
              {fieldErrors.customerName && (
                <p className="text-[11px] text-rose-400 mt-1">{fieldErrors.customerName}</p>
              )}
            </div>

            {/* Phone + Email (at least one required) */}
            <div className="space-y-1.5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <label htmlFor="intake-phone" className="block text-xs font-semibold mb-1">
                    Phone Number {!customerEmail.trim() && <span className="text-rose-400">*</span>}
                  </label>
                  <input
                    id="intake-phone"
                    type="tel"
                    placeholder="+1 555 234 5678"
                    value={customerPhone}
                    onChange={(e) => {
                      setCustomerPhone(e.target.value);
                      if (fieldErrors.customerPhone || fieldErrors.contact) {
                        setFieldErrors((prev) => ({ ...prev, customerPhone: '', contact: '' }));
                      }
                    }}
                    disabled={submitting}
                    className="w-full bg-slate-950/80 border border-slate-700/80 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-emerald-400"
                  />
                  {fieldErrors.customerPhone && (
                    <p className="text-[11px] text-rose-400 mt-1">{fieldErrors.customerPhone}</p>
                  )}
                </div>

                <div>
                  <label htmlFor="intake-email" className="block text-xs font-semibold mb-1">
                    Email Address {!customerPhone.trim() && <span className="text-rose-400">*</span>}
                  </label>
                  <input
                    id="intake-email"
                    type="email"
                    placeholder="you@example.com"
                    value={customerEmail}
                    onChange={(e) => {
                      setCustomerEmail(e.target.value);
                      if (fieldErrors.customerEmail || fieldErrors.contact) {
                        setFieldErrors((prev) => ({ ...prev, customerEmail: '', contact: '' }));
                      }
                    }}
                    disabled={submitting}
                    className="w-full bg-slate-950/80 border border-slate-700/80 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-emerald-400"
                  />
                  {fieldErrors.customerEmail && (
                    <p className="text-[11px] text-rose-400 mt-1">{fieldErrors.customerEmail}</p>
                  )}
                </div>
              </div>
              <p className="text-[10px] opacity-70">
                Provide at least a phone number or email address for confirmation and follow-up.
              </p>
              {fieldErrors.contact && (
                <p className="text-[11px] text-rose-400">{fieldErrors.contact}</p>
              )}
            </div>

            {/* Desired Service (MANDATORY) */}
            <div>
              <label htmlFor="intake-service" className="block text-xs font-semibold mb-1">
                Desired Service <span className="text-rose-400">*</span>
              </label>
              <select
                id="intake-service"
                required
                value={serviceId}
                onChange={(e) => {
                  setServiceId(e.target.value);
                  if (fieldErrors.serviceId) {
                    setFieldErrors((prev) => ({ ...prev, serviceId: '' }));
                  }
                }}
                disabled={submitting}
                className="w-full bg-slate-950/80 border border-slate-700/80 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-emerald-400"
              >
                <option value="">Select a service...</option>
                {activeServices.map((srv) => {
                  const priceLabel = srv.price === 0 ? 'Free' : `$${srv.price}`;
                  const durLabel = srv.durationMinutes ? `${srv.durationMinutes} min` : '';
                  const details = [priceLabel, durLabel].filter(Boolean).join(' • ');
                  return (
                    <option key={srv.id} value={srv.id}>
                      {srv.name} ({details})
                    </option>
                  );
                })}
              </select>
              {fieldErrors.serviceId && (
                <p className="text-[11px] text-rose-400 mt-1">{fieldErrors.serviceId}</p>
              )}
            </div>

            {/* Optional Preferred Date & Time */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label htmlFor="intake-date" className="flex items-center space-x-1 text-xs font-semibold mb-1">
                  <Calendar className="w-3 h-3 opacity-75" />
                  <span>Preferred Date (Optional)</span>
                </label>
                <input
                  id="intake-date"
                  type="date"
                  min={todayIso}
                  value={preferredDate}
                  onChange={(e) => {
                    setPreferredDate(e.target.value);
                    if (fieldErrors.preferredDate) {
                      setFieldErrors((prev) => ({ ...prev, preferredDate: '' }));
                    }
                  }}
                  disabled={submitting}
                  className="w-full bg-slate-950/80 border border-slate-700/80 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-emerald-400"
                />
                {fieldErrors.preferredDate && (
                  <p className="text-[11px] text-rose-400 mt-1">{fieldErrors.preferredDate}</p>
                )}
              </div>

              <div>
                <label htmlFor="intake-time" className="flex items-center space-x-1 text-xs font-semibold mb-1">
                  <Clock className="w-3 h-3 opacity-75" />
                  <span>Preferred Time (Optional)</span>
                </label>
                <input
                  id="intake-time"
                  type="time"
                  value={preferredTime}
                  onChange={(e) => {
                    setPreferredTime(e.target.value);
                    if (fieldErrors.preferredTime) {
                      setFieldErrors((prev) => ({ ...prev, preferredTime: '' }));
                    }
                  }}
                  disabled={submitting}
                  className="w-full bg-slate-950/80 border border-slate-700/80 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-emerald-400"
                />
                {fieldErrors.preferredTime && (
                  <p className="text-[11px] text-rose-400 mt-1">{fieldErrors.preferredTime}</p>
                )}
              </div>
            </div>

            {/* Consent & Privacy Disclosure */}
            <div className="p-3 rounded-xl bg-slate-950/60 border border-slate-800 space-y-1.5">
              <label htmlFor="intake-consent" className="flex items-start space-x-2.5 cursor-pointer text-[11px] leading-relaxed">
                <input
                  id="intake-consent"
                  type="checkbox"
                  checked={consentAccepted}
                  onChange={(e) => {
                    setConsentAccepted(e.target.checked);
                    if (fieldErrors.consentAccepted) {
                      setFieldErrors((prev) => ({ ...prev, consentAccepted: '' }));
                    }
                  }}
                  disabled={submitting}
                  className="mt-0.5 rounded border-slate-700 bg-slate-900 text-emerald-500 focus:ring-emerald-500 shrink-0"
                />
                <span className="opacity-90">
                  I consent to sharing my name, contact information, and appointment preferences with{' '}
                  <strong>{businessName}</strong> for scheduling and follow-up if the call ends before booking.
                </span>
              </label>
              <div className="flex items-center space-x-1.5 text-[10px] opacity-65 pl-6">
                <ShieldCheck className="w-3 h-3 shrink-0" style={{ color: themeAccent }} />
                <span>5-minute voice session limit applies once connected.</span>
              </div>
              {fieldErrors.consentAccepted && (
                <p className="text-[11px] text-rose-400 pl-6">{fieldErrors.consentAccepted}</p>
              )}
            </div>

            {/* Submit Actions */}
            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={onClose}
                disabled={submitting}
                className="px-3.5 py-2 rounded-xl text-xs font-semibold opacity-75 hover:opacity-100 transition disabled:opacity-40"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="flex-1 sm:flex-none px-5 py-2.5 rounded-xl font-bold text-xs text-slate-950 transition shadow-md disabled:opacity-50 inline-flex items-center justify-center space-x-1.5"
                style={{ backgroundColor: themeButton, color: '#020617' }}
              >
                <Volume2 className="w-3.5 h-3.5" />
                <span>{submitting ? 'Connecting...' : `Start Voice Call with ${agentName}`}</span>
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
};
