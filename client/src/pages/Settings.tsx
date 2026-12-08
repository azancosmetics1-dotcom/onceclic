import React, { useState, useEffect } from 'react';
import { api } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { Organization, BusinessSettings, ServiceItem, RestaurantReservationSettings, UserRole } from '@onceclic/shared';
import { EmbedSnippet } from '../components/EmbedSnippet';
import { WidgetCustomizer } from '../components/WidgetCustomizer';
import { Badge } from '../components/Badge';
import {
  Settings as SettingsIcon,
  Building,
  Save,
  CheckCircle2,
  Users,
  Plus,
  Trash2,
  Code,
  Shield,
  UtensilsCrossed,
} from 'lucide-react';

export const SettingsPage: React.FC = () => {
  const { organization, refreshProfile } = useAuth();
  const [settings, setSettings] = useState<BusinessSettings | null>(null);
  const [orgData, setOrgData] = useState<Organization | null>(null);
  const [members, setMembers] = useState<any[]>([]);
  const [services, setServices] = useState<ServiceItem[]>([]);
  const [reservationSettings, setReservationSettings] = useState<RestaurantReservationSettings>({
    pricingType: 'free',
    feeAmount: undefined,
    depositAmount: undefined,
    minimumSpendAmount: undefined,
    maxPartySize: 10,
    minPartySize: 1,
    seatingOptions: [],
    specialInstructions: '',
  });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [saveSuccess, setSaveSuccess] = useState(false);

  // New member invite modal
  const [showInviteModal, setShowInviteModal] = useState(false);
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<UserRole>(UserRole.EMPLOYEE);
  const [inviting, setInviting] = useState(false);

  const loadSettings = async () => {
    try {
      const [current, mems] = await Promise.all([
        api.getOrgCurrent(),
        api.getMembers().catch(() => []),
      ]);
      setOrgData(current.organization);
      setSettings(current.settings);
      setMembers(mems);
      if (current.settings?.services) {
        setServices(current.settings.services);
      }
      if (current.settings?.reservationSettings) {
        setReservationSettings({
          pricingType: current.settings.reservationSettings.pricingType || 'free',
          feeAmount: current.settings.reservationSettings.feeAmount,
          depositAmount: current.settings.reservationSettings.depositAmount,
          minimumSpendAmount: current.settings.reservationSettings.minimumSpendAmount,
          maxPartySize: current.settings.reservationSettings.maxPartySize ?? 10,
          minPartySize: current.settings.reservationSettings.minPartySize ?? 1,
          seatingOptions: current.settings.reservationSettings.seatingOptions || [],
          specialInstructions: current.settings.reservationSettings.specialInstructions || '',
        });
      }
    } catch (err) {
      console.error('[Settings] Load failed:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadSettings();
  }, []);

  const isRestaurantType = (orgData?.businessType || '').toLowerCase().match(/restaurant|cafe|food|dining|bar/) !== null;

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!orgData) return;
    setSaving(true);
    setSaveSuccess(false);

    try {
      await api.updateOrgCurrent({
        name: orgData.name,
        businessType: orgData.businessType,
        phone: orgData.phone,
        email: orgData.email,
        website: orgData.website,
        address: orgData.address,
        timezone: orgData.timezone,
        services,
        reservationSettings: isRestaurantType ? reservationSettings : undefined,
        websiteChatEnabled: settings?.websiteChatEnabled,
        emailAnsweringEnabled: settings?.emailAnsweringEnabled,
        notificationEmail: settings?.notificationEmail ?? '',
      });

      setSaveSuccess(true);
      await refreshProfile();
      setTimeout(() => setSaveSuccess(false), 3000);
    } catch (err) {
      console.error('[Settings] Save failed:', err);
    } finally {
      setSaving(false);
    }
  };

  const handleAddService = () => {
    setServices([
      ...services,
      {
        id: `srv_${Date.now()}`,
        name: 'New Service',
        durationMinutes: 30,
        price: 50,
        description: '',
        isActive: true,
      },
    ]);
  };

  const handleRemoveService = (index: number) => {
    const updated = [...services];
    updated.splice(index, 1);
    setServices(updated);
  };

  const handleInviteMember = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inviteEmail) return;
    setInviting(true);

    try {
      await api.addMember({ email: inviteEmail, role: inviteRole });
      setShowInviteModal(false);
      setInviteEmail('');
      await loadSettings();
    } catch (err: any) {
      alert(err.message || 'Failed to add member.');
    } finally {
      setInviting(false);
    }
  };

  if (loading) {
    return (
      <div className="flex justify-center py-20">
        <div className="w-8 h-8 border-2 border-emerald-500 border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  return (
    <div className="space-y-6 sm:space-y-8 max-w-5xl w-full min-w-0">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 min-w-0">
        <div className="min-w-0">
          <h1 className="text-xl sm:text-2xl font-black text-white flex items-center gap-2 flex-wrap">
            <SettingsIcon className="w-5 h-5 sm:w-6 sm:h-6 text-emerald-400 flex-shrink-0" />
            <span>Business Profile & Settings</span>
          </h1>
          <p className="text-xs text-slate-400 mt-1">
            Manage your business information, services, working hours, and team access.
          </p>
        </div>

        {saveSuccess && (
          <div className="inline-flex items-center space-x-1.5 px-3 py-1.5 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-emerald-400 text-xs font-semibold self-start sm:self-auto">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>Profile saved successfully!</span>
          </div>
        )}
      </div>

      {/* Main Profile Form */}
      {orgData && (
        <form onSubmit={handleSaveProfile} className="bg-slate-900 border border-slate-800 rounded-2xl sm:rounded-3xl p-5 sm:p-8 space-y-6 min-w-0">
          <div className="flex items-center space-x-2 border-b border-slate-800 pb-3">
            <Building className="w-5 h-5 text-emerald-400 shrink-0" />
            <h2 className="text-sm font-bold text-white">General Business Details</h2>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 sm:gap-6 min-w-0">
            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1.5">Business Name</label>
              <input
                type="text"
                required
                value={orgData.name}
                onChange={(e) => setOrgData({ ...orgData, name: e.target.value })}
                className="w-full bg-slate-950 border border-slate-800 rounded-xl px-4 py-2.5 text-xs text-white focus:outline-none focus:border-emerald-500"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1.5">Business Category / Type</label>
              <input
                type="text"
                required
                value={orgData.businessType}
                onChange={(e) => setOrgData({ ...orgData, businessType: e.target.value })}
                className="w-full bg-slate-950 border border-slate-800 rounded-xl px-4 py-2.5 text-xs text-white focus:outline-none focus:border-emerald-500"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1.5">Contact Phone</label>
              <input
                type="tel"
                placeholder="+1 555-0199"
                value={orgData.phone || ''}
                onChange={(e) => setOrgData({ ...orgData, phone: e.target.value })}
                className="w-full bg-slate-950 border border-slate-800 rounded-xl px-4 py-2.5 text-xs text-white focus:outline-none focus:border-emerald-500"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1.5">Public Email</label>
              <input
                type="email"
                placeholder="contact@business.com"
                value={orgData.email || ''}
                onChange={(e) => setOrgData({ ...orgData, email: e.target.value })}
                className="w-full bg-slate-950 border border-slate-800 rounded-xl px-4 py-2.5 text-xs text-white focus:outline-none focus:border-emerald-500"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                Owner Notification Email (Leads &amp; Bookings)
              </label>
              <input
                type="email"
                placeholder="owner-alerts@business.com"
                value={settings?.notificationEmail || ''}
                onChange={(e) =>
                  setSettings((prev) =>
                    prev ? { ...prev, notificationEmail: e.target.value } : prev
                  )
                }
                className="w-full bg-slate-950 border border-slate-800 rounded-xl px-4 py-2.5 text-xs text-white focus:outline-none focus:border-emerald-500"
              />
              <p className="text-[10px] text-slate-400 mt-1">
                Receives instant appointment notifications and unbooked 5-minute voice lead follow-ups.
              </p>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1.5">Website</label>
              <input
                type="url"
                placeholder="https://yourwebsite.com"
                value={orgData.website || ''}
                onChange={(e) => setOrgData({ ...orgData, website: e.target.value })}
                className="w-full bg-slate-950 border border-slate-800 rounded-xl px-4 py-2.5 text-xs text-white focus:outline-none focus:border-emerald-500"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1.5">Timezone (IANA)</label>
              <div className="space-y-2">
                <select
                  value={
                    [
                      'America/Phoenix',
                      'America/Denver',
                      'America/Los_Angeles',
                      'America/Chicago',
                      'America/New_York',
                      'America/Anchorage',
                      'Pacific/Honolulu',
                      'UTC',
                    ].includes(orgData.timezone)
                      ? orgData.timezone
                      : '__CUSTOM__'
                  }
                  onChange={(e) => {
                    if (e.target.value !== '__CUSTOM__') {
                      setOrgData({ ...orgData, timezone: e.target.value });
                    }
                  }}
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl px-4 py-2.5 text-xs text-white focus:outline-none focus:border-emerald-500"
                >
                  <option value="America/Phoenix">Arizona (No DST) — America/Phoenix</option>
                  <option value="America/Denver">Mountain Time (With DST) — America/Denver</option>
                  <option value="America/Los_Angeles">Pacific Time — America/Los_Angeles</option>
                  <option value="America/Chicago">Central Time — America/Chicago</option>
                  <option value="America/New_York">Eastern Time — America/New_York</option>
                  <option value="America/Anchorage">Alaska Time — America/Anchorage</option>
                  <option value="Pacific/Honolulu">Hawaii Time — Pacific/Honolulu</option>
                  <option value="UTC">UTC</option>
                  <option value="__CUSTOM__">Custom IANA Timezone…</option>
                </select>
                <input
                  type="text"
                  placeholder="America/Phoenix"
                  value={orgData.timezone}
                  onChange={(e) => setOrgData({ ...orgData, timezone: e.target.value })}
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl px-4 py-2 text-xs text-slate-200 font-mono focus:outline-none focus:border-emerald-500"
                />
              </div>
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-300 mb-1.5">Physical Address / Location</label>
            <input
              type="text"
              placeholder="123 Main St, Suite 400, City, State"
              value={orgData.address || ''}
              onChange={(e) => setOrgData({ ...orgData, address: e.target.value })}
              className="w-full bg-slate-950 border border-slate-800 rounded-xl px-4 py-2.5 text-xs text-white focus:outline-none focus:border-emerald-500"
            />
          </div>

          {/* Services Section */}
          <div className="pt-6 border-t border-slate-800 space-y-4 min-w-0">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 min-w-0">
              <div className="min-w-0">
                <h3 className="text-sm font-bold text-white">Bookable Services</h3>
                <p className="text-[11px] text-slate-400">
                  Services that customers can ask about and schedule with your AI receptionist.
                </p>
              </div>
              <button
                type="button"
                onClick={handleAddService}
                className="w-full sm:w-auto px-3 py-2 bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold rounded-lg transition flex items-center justify-center space-x-1 shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add Service</span>
              </button>
            </div>

            <div className="space-y-3 min-w-0">
              {services.map((srv, index) => (
                <div
                  key={srv.id || index}
                  className={`flex flex-col gap-2.5 p-3 bg-slate-950 border rounded-xl min-w-0 ${
                    srv.isActive === false ? 'border-slate-800/60 opacity-65' : 'border-slate-800'
                  }`}
                >
                  <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 sm:gap-3 min-w-0">
                    <input
                      type="text"
                      placeholder="Service Name"
                      value={srv.name}
                      onChange={(e) => {
                        const updated = [...services];
                        updated[index].name = e.target.value;
                        setServices(updated);
                      }}
                      className="flex-1 min-w-0 bg-slate-900 border border-slate-800 rounded-lg px-3 py-1.5 text-xs text-white"
                    />
                    <div className="flex items-center gap-2 justify-between sm:justify-start flex-wrap">
                      <div className="flex items-center space-x-1.5">
                        <input
                          type="number"
                          placeholder="Mins"
                          title="Duration in minutes"
                          value={srv.durationMinutes}
                          onChange={(e) => {
                            const updated = [...services];
                            updated[index].durationMinutes = parseInt(e.target.value, 10) || 30;
                            setServices(updated);
                          }}
                          className="w-16 sm:w-20 bg-slate-900 border border-slate-800 rounded-lg px-2.5 py-1.5 text-xs text-white"
                        />
                        <span className="text-xs text-slate-400">mins</span>
                      </div>
                      <div className="flex items-center space-x-1.5">
                        <span className="text-xs text-slate-400">$</span>
                        <input
                          type="number"
                          placeholder="Price"
                          value={srv.price}
                          onChange={(e) => {
                            const updated = [...services];
                            updated[index].price = parseFloat(e.target.value) || 0;
                            setServices(updated);
                          }}
                          className="w-16 sm:w-24 bg-slate-900 border border-slate-800 rounded-lg px-2.5 py-1.5 text-xs text-white"
                        />
                      </div>
                      <label className="inline-flex items-center space-x-1.5 text-[11px] text-slate-300 cursor-pointer px-1.5">
                        <input
                          type="checkbox"
                          checked={srv.isActive !== false}
                          onChange={(e) => {
                            const updated = [...services];
                            updated[index].isActive = e.target.checked;
                            setServices(updated);
                          }}
                          className="rounded border-slate-700 bg-slate-900 text-emerald-500 focus:ring-emerald-500"
                        />
                        <span>Active</span>
                      </label>
                      <button
                        type="button"
                        onClick={() => handleRemoveService(index)}
                        className="p-1.5 text-slate-400 hover:text-rose-400 transition ml-auto sm:ml-0"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                  <input
                    type="text"
                    placeholder="Short description shown to clients & used by AI receptionist (optional)"
                    value={srv.description || ''}
                    onChange={(e) => {
                      const updated = [...services];
                      updated[index].description = e.target.value;
                      setServices(updated);
                    }}
                    className="w-full bg-slate-900 border border-slate-800 rounded-lg px-3 py-1.5 text-[11px] text-slate-300"
                  />
                </div>
              ))}
            </div>
          </div>

          {/* Restaurant Reservation Settings — only for restaurant-type businesses */}
          {isRestaurantType && (
            <div className="pt-6 border-t border-slate-800 space-y-4 min-w-0">
              <div className="min-w-0">
                <h3 className="text-sm font-bold text-white flex items-center gap-2">
                  <UtensilsCrossed className="w-4 h-4 text-emerald-400" />
                  Reservation Pricing & Settings
                </h3>
                <p className="text-[11px] text-slate-400">
                  Configure how reservations are priced. This info is shown to customers before they book.
                </p>
              </div>

              {/* Pricing Type */}
              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1.5">Reservation Pricing Model</label>
                <select
                  value={reservationSettings.pricingType}
                  onChange={(e) => setReservationSettings({ ...reservationSettings, pricingType: e.target.value as any })}
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl px-4 py-2.5 text-xs text-white focus:outline-none focus:border-emerald-500"
                >
                  <option value="free">Free — No charge for reservations</option>
                  <option value="deposit">Deposit Required</option>
                  <option value="reservation_fee">Reservation Fee</option>
                  <option value="minimum_spend">Minimum Spend</option>
                </select>
              </div>

              {/* Conditional amount inputs */}
              {reservationSettings.pricingType === 'deposit' && (
                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1.5">Deposit Amount ($)</label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={reservationSettings.depositAmount || ''}
                    onChange={(e) => setReservationSettings({ ...reservationSettings, depositAmount: parseFloat(e.target.value) || undefined })}
                    className="w-full bg-slate-950 border border-slate-800 rounded-xl px-4 py-2.5 text-xs text-white focus:outline-none focus:border-emerald-500"
                  />
                </div>
              )}
              {reservationSettings.pricingType === 'reservation_fee' && (
                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1.5">Reservation Fee ($)</label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={reservationSettings.feeAmount || ''}
                    onChange={(e) => setReservationSettings({ ...reservationSettings, feeAmount: parseFloat(e.target.value) || undefined })}
                    className="w-full bg-slate-950 border border-slate-800 rounded-xl px-4 py-2.5 text-xs text-white focus:outline-none focus:border-emerald-500"
                  />
                </div>
              )}
              {reservationSettings.pricingType === 'minimum_spend' && (
                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1.5">Minimum Spend Per Party ($)</label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={reservationSettings.minimumSpendAmount || ''}
                    onChange={(e) => setReservationSettings({ ...reservationSettings, minimumSpendAmount: parseFloat(e.target.value) || undefined })}
                    className="w-full bg-slate-950 border border-slate-800 rounded-xl px-4 py-2.5 text-xs text-white focus:outline-none focus:border-emerald-500"
                  />
                </div>
              )}

              {/* Party Size */}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1.5">Min Party Size</label>
                  <input
                    type="number"
                    min="1"
                    max="50"
                    value={reservationSettings.minPartySize ?? 1}
                    onChange={(e) => setReservationSettings({ ...reservationSettings, minPartySize: parseInt(e.target.value) || 1 })}
                    className="w-full bg-slate-950 border border-slate-800 rounded-xl px-4 py-2.5 text-xs text-white focus:outline-none focus:border-emerald-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1.5">Max Party Size</label>
                  <input
                    type="number"
                    min="1"
                    max="500"
                    value={reservationSettings.maxPartySize ?? 10}
                    onChange={(e) => setReservationSettings({ ...reservationSettings, maxPartySize: parseInt(e.target.value) || 10 })}
                    className="w-full bg-slate-950 border border-slate-800 rounded-xl px-4 py-2.5 text-xs text-white focus:outline-none focus:border-emerald-500"
                  />
                </div>
              </div>

              {/* Special Instructions */}
              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1.5">Special Instructions / Notes for Guests</label>
                <textarea
                  rows={2}
                  placeholder="e.g. Please arrive 10 minutes early. Smart casual dress code."
                  value={reservationSettings.specialInstructions || ''}
                  onChange={(e) => setReservationSettings({ ...reservationSettings, specialInstructions: e.target.value })}
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl px-4 py-2.5 text-xs text-white focus:outline-none focus:border-emerald-500 resize-none"
                />
              </div>
            </div>
          )}

          <div className="pt-4 border-t border-slate-800 flex justify-end">
            <button
              type="submit"
              disabled={saving}
              className="w-full sm:w-auto px-6 py-2.5 bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-xs rounded-xl transition shadow-md shadow-emerald-500/20 disabled:opacity-50 flex items-center justify-center space-x-1.5"
            >
              <Save className="w-4 h-4" />
              <span>{saving ? 'Saving...' : 'Save Changes'}</span>
            </button>
          </div>
        </form>
      )}

      {/* Team Members & RBAC */}
      <div className="bg-slate-900 border border-slate-800 rounded-2xl sm:rounded-3xl p-5 sm:p-8 space-y-6 min-w-0">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-800 pb-3 min-w-0">
          <div className="flex items-start sm:items-center space-x-2 min-w-0">
            <Users className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5 sm:mt-0" />
            <div className="min-w-0">
              <h2 className="text-sm font-bold text-white">Team Members & Access Control</h2>
              <p className="text-[11px] text-slate-400">Centralized RBAC: OWNER, MANAGER, EMPLOYEE</p>
            </div>
          </div>
          <button
            onClick={() => setShowInviteModal(true)}
            className="w-full sm:w-auto px-3 py-2 bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-bold rounded-lg transition flex items-center justify-center space-x-1 shadow-sm shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add Member</span>
          </button>
        </div>

        <div className="divide-y divide-slate-800/60 min-w-0">
          {members.map((m) => (
            <div key={m.id} className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs min-w-0">
              <div className="min-w-0">
                <p className="font-bold text-white truncate">{m.fullName || m.email}</p>
                <p className="text-slate-400 truncate">{m.email}</p>
              </div>
              <div className="shrink-0 self-start sm:self-auto">
                <Badge variant={m.role === UserRole.OWNER ? 'brand' : m.role === UserRole.MANAGER ? 'info' : 'neutral'}>
                  {m.role}
                </Badge>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Website Chat Branding & Embed Widget */}
      <WidgetCustomizer orgName={orgData?.name || organization?.name} />
      {organization?.slug && <EmbedSnippet slug={organization.slug} />}

      {/* Invite Member Modal */}
      {showInviteModal && (
        <div className="fixed inset-0 bg-slate-950/80 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-slate-800 rounded-2xl sm:rounded-3xl max-w-md w-full p-5 sm:p-6 space-y-4 shadow-2xl">
            <h3 className="text-base font-bold text-white flex items-center space-x-2">
              <Users className="w-5 h-5 text-emerald-400 shrink-0" />
              <span>Add Team Member</span>
            </h3>

            <form onSubmit={handleInviteMember} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">User Email</label>
                <input
                  type="email"
                  required
                  placeholder="colleague@company.com"
                  value={inviteEmail}
                  onChange={(e) => setInviteEmail(e.target.value)}
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl px-4 py-2.5 text-xs text-white focus:outline-none focus:border-emerald-500"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">Role & Permissions</label>
                <select
                  value={inviteRole}
                  onChange={(e) => setInviteRole(e.target.value as UserRole)}
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl px-4 py-2.5 text-xs text-white focus:outline-none focus:border-emerald-500"
                >
                  <option value={UserRole.EMPLOYEE}>EMPLOYEE (Appointments & Conversations)</option>
                  <option value={UserRole.MANAGER}>MANAGER (AI config, Knowledge, Inbox)</option>
                  <option value={UserRole.OWNER}>OWNER (Full access + Billing)</option>
                </select>
              </div>

              <div className="flex flex-wrap sm:flex-nowrap justify-end gap-2 pt-3 border-t border-slate-800">
                <button
                  type="button"
                  onClick={() => setShowInviteModal(false)}
                  className="w-full sm:w-auto px-4 py-2 text-xs text-slate-400 hover:text-white"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={inviting}
                  className="w-full sm:w-auto px-5 py-2.5 bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-xs rounded-xl transition disabled:opacity-50"
                >
                  {inviting ? 'Adding...' : 'Add Member'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
