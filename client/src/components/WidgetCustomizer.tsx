import React, { useEffect, useState } from 'react';
import { WidgetSettings } from '@onceclic/shared';
import { api } from '../api/client';
import {
  Palette,
  Save,
  RotateCcw,
  Upload,
  CheckCircle2,
  AlertCircle,
  Bot,
  MessageSquare,
  Send,
  Calendar,
  Volume2,
  X,
} from 'lucide-react';

const HEX_RE = /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;

const DEFAULT_THEME: WidgetSettings = {
  primaryColor: '#10b981',
  secondaryColor: '#059669',
  backgroundColor: '#0f172a',
  textColor: '#f8fafc',
  buttonColor: '#10b981',
  accentColor: '#34d399',
  logoUrl: '',
  welcomeMessage: '',
  widgetTitle: '',
  position: 'bottom-right',
  launcherShape: 'circle',
  buttonLabel: 'Chat with us',
  showPoweredBy: true,
  websiteChatEnabled: true,
};

interface WidgetCustomizerProps {
  orgName?: string;
}

export const WidgetCustomizer: React.FC<WidgetCustomizerProps> = ({ orgName }) => {
  const [form, setForm] = useState<WidgetSettings>(DEFAULT_THEME);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [saveMessage, setSaveMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  useEffect(() => {
    let mounted = true;
    api
      .getWidgetSettings()
      .then((res) => {
        if (mounted && res) {
          setForm({ ...DEFAULT_THEME, ...res });
        }
      })
      .catch((err) => {
        if (mounted) {
          setSaveMessage({ type: 'error', text: err.message || 'Failed to load widget customization.' });
        }
      })
      .finally(() => {
        if (mounted) setLoading(false);
      });
    return () => {
      mounted = false;
    };
  }, []);

  const handleColorChange = (key: keyof WidgetSettings, val: string) => {
    setForm((prev) => ({ ...prev, [key]: val }));
    setSaveMessage(null);
  };

  const handleLogoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const allowed = ['image/png', 'image/jpeg', 'image/jpg', 'image/gif', 'image/webp'];
    if (!allowed.includes(file.type)) {
      setSaveMessage({ type: 'error', text: 'Please upload a PNG, JPG, GIF, or WebP logo image.' });
      return;
    }
    if (file.size > 240 * 1024) {
      setSaveMessage({ type: 'error', text: 'Logo file must be under 240 KB (or provide an HTTPS image URL).' });
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setForm((prev) => ({ ...prev, logoUrl: reader.result as string }));
        setSaveMessage(null);
      }
    };
    reader.readAsDataURL(file);
  };

  const validateClientForm = (): string | null => {
    const colorFields: Array<[keyof WidgetSettings, string]> = [
      ['primaryColor', 'Primary brand color'],
      ['secondaryColor', 'Secondary brand color'],
      ['backgroundColor', 'Widget background color'],
      ['textColor', 'Text color'],
      ['buttonColor', 'Chat button color'],
      ['accentColor', 'Accent color'],
    ];
    for (const [key, label] of colorFields) {
      const val = String(form[key] || '').trim();
      if (!HEX_RE.test(val)) {
        return `${label} must be a valid hex color (e.g. #10b981).`;
      }
    }
    if (form.logoUrl && form.logoUrl.trim()) {
      const raw = form.logoUrl.trim();
      const isSafeData = /^data:image\/(png|jpeg|jpg|gif|webp);base64,/i.test(raw);
      const isHttp = /^https?:\/\//i.test(raw);
      if (!isSafeData && !isHttp) {
        return 'Logo URL must start with https:// or http://, or upload a PNG/JPG/WebP file.';
      }
    }
    return null;
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const validationErr = validateClientForm();
    if (validationErr) {
      setSaveMessage({ type: 'error', text: validationErr });
      return;
    }
    setSaving(true);
    setSaveMessage(null);
    try {
      const saved = await api.updateWidgetSettings(form);
      setForm({ ...DEFAULT_THEME, ...saved });
      setSaveMessage({
        type: 'success',
        text: 'Widget appearance saved and published to your live embed widget.',
      });
      setTimeout(() => setSaveMessage(null), 4000);
    } catch (err: any) {
      setSaveMessage({ type: 'error', text: err.message || 'Failed to save widget appearance.' });
    } finally {
      setSaving(false);
    }
  };

  const handleResetDefaults = () => {
    setForm({
      ...DEFAULT_THEME,
      widgetTitle: orgName || '',
      welcomeMessage: '',
    });
    setSaveMessage(null);
  };

  const previewTitle = (form.widgetTitle || orgName || 'Your Business').trim();
  const previewGreeting =
    (form.welcomeMessage || '').trim() ||
    `Hi there! Welcome to ${previewTitle}. How can I help you today?`;

  const previewPrimary = HEX_RE.test(form.primaryColor) ? form.primaryColor : DEFAULT_THEME.primaryColor;
  const previewSecondary = HEX_RE.test(form.secondaryColor) ? form.secondaryColor : DEFAULT_THEME.secondaryColor;
  const previewBg = HEX_RE.test(form.backgroundColor) ? form.backgroundColor : DEFAULT_THEME.backgroundColor;
  const previewText = HEX_RE.test(form.textColor) ? form.textColor : DEFAULT_THEME.textColor;
  const previewBtn = HEX_RE.test(form.buttonColor) ? form.buttonColor : DEFAULT_THEME.buttonColor;
  const previewAccent = HEX_RE.test(form.accentColor) ? form.accentColor : DEFAULT_THEME.accentColor;

  if (loading) {
    return (
      <div className="bg-slate-900 border border-slate-800 rounded-2xl sm:rounded-3xl p-6 text-xs text-slate-400">
        Loading widget customization settings...
      </div>
    );
  }

  return (
    <div className="bg-slate-900 border border-slate-800 rounded-2xl sm:rounded-3xl p-5 sm:p-8 space-y-6 min-w-0">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-800 pb-4">
        <div className="flex items-start sm:items-center space-x-2.5">
          <Palette className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5 sm:mt-0" />
          <div>
            <h2 className="text-base font-bold text-white">Website Widget Branding & Appearance</h2>
            <p className="text-xs text-slate-400">
              Customize colors, logo, welcome greeting, title, and screen placement for your live embedded widget.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={handleResetDefaults}
          className="inline-flex items-center space-x-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-semibold transition self-start sm:self-auto"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          <span>Reset Defaults</span>
        </button>
      </div>

      {saveMessage && (
        <div
          className={`p-3.5 rounded-xl border flex items-center space-x-2 text-xs font-medium ${
            saveMessage.type === 'success'
              ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
              : 'bg-rose-500/10 border-rose-500/30 text-rose-300'
          }`}
        >
          {saveMessage.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
          ) : (
            <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
          )}
          <span>{saveMessage.text}</span>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-8">
        {/* Controls Column */}
        <form onSubmit={handleSave} className="lg:col-span-7 space-y-5">
          {/* Title & Welcome Message */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                Widget Title / Business Display Name
              </label>
              <input
                type="text"
                maxLength={100}
                placeholder={orgName || 'Acme Dental Studio'}
                value={form.widgetTitle || ''}
                onChange={(e) => setForm((prev) => ({ ...prev, widgetTitle: e.target.value }))}
                className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3.5 py-2 text-xs text-white focus:outline-none focus:border-emerald-500"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1.5">Widget Screen Position</label>
              <select
                value={form.position}
                onChange={(e) => setForm((prev) => ({ ...prev, position: e.target.value as any }))}
                className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3.5 py-2 text-xs text-white focus:outline-none focus:border-emerald-500"
              >
                <option value="bottom-right">Bottom Right (Default)</option>
                <option value="bottom-left">Bottom Left</option>
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-300 mb-1.5">Welcome Message</label>
            <textarea
              rows={2}
              maxLength={500}
              placeholder={`Hi there! Welcome to ${previewTitle}. How can I help you today?`}
              value={form.welcomeMessage || ''}
              onChange={(e) => setForm((prev) => ({ ...prev, welcomeMessage: e.target.value }))}
              className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3.5 py-2 text-xs text-white focus:outline-none focus:border-emerald-500 resize-none"
            />
          </div>

          {/* Colors Grid */}
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3.5">
            {(
              [
                ['primaryColor', 'Primary Brand Color'],
                ['secondaryColor', 'Secondary Brand Color'],
                ['backgroundColor', 'Widget Background'],
                ['textColor', 'Text Color'],
                ['buttonColor', 'Chat Button Color'],
                ['accentColor', 'Accent Color'],
              ] as Array<[keyof WidgetSettings, string]>
            ).map(([field, label]) => {
              const val = String(form[field] || DEFAULT_THEME[field] || '#10b981');
              const safePickerVal = HEX_RE.test(val) ? val : '#10b981';
              return (
                <div key={field} className="bg-slate-950 border border-slate-800 rounded-xl p-2.5 space-y-1.5">
                  <label className="block text-[11px] font-semibold text-slate-300">{label}</label>
                  <div className="flex items-center space-x-2">
                    <input
                      type="color"
                      aria-label={label}
                      value={safePickerVal}
                      onChange={(e) => handleColorChange(field, e.target.value)}
                      className="w-8 h-8 rounded cursor-pointer border border-slate-700 bg-transparent p-0"
                    />
                    <input
                      type="text"
                      value={val}
                      maxLength={7}
                      onChange={(e) => handleColorChange(field, e.target.value)}
                      className="flex-1 min-w-0 bg-slate-900 border border-slate-800 rounded-lg px-2 py-1 text-xs font-mono text-white focus:outline-none focus:border-emerald-500"
                    />
                  </div>
                </div>
              );
            })}
          </div>

          {/* Logo URL / Upload */}
          <div className="bg-slate-950 border border-slate-800 rounded-xl p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <label className="text-xs font-semibold text-slate-300">Brand Logo (Upload or Image URL)</label>
              {form.logoUrl && (
                <button
                  type="button"
                  onClick={() => setForm((prev) => ({ ...prev, logoUrl: '' }))}
                  className="text-[11px] text-rose-400 hover:text-rose-300 inline-flex items-center space-x-1"
                >
                  <X className="w-3 h-3" />
                  <span>Remove Logo</span>
                </button>
              )}
            </div>
            <div className="flex flex-col sm:flex-row gap-2.5">
              <input
                type="url"
                placeholder="https://yourbusiness.com/logo.png"
                value={form.logoUrl && !form.logoUrl.startsWith('data:') ? form.logoUrl : ''}
                onChange={(e) => setForm((prev) => ({ ...prev, logoUrl: e.target.value }))}
                className="flex-1 bg-slate-900 border border-slate-800 rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-emerald-500"
              />
              <label className="inline-flex items-center justify-center space-x-1.5 px-3.5 py-2 bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold rounded-lg cursor-pointer transition shrink-0">
                <Upload className="w-3.5 h-3.5" />
                <span>Upload Logo</span>
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/gif"
                  onChange={handleLogoUpload}
                  className="hidden"
                />
              </label>
            </div>
          </div>

          {/* Display Options */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1.5">Launcher Button Style</label>
              <select
                value={form.launcherShape || 'circle'}
                onChange={(e) => setForm((prev) => ({ ...prev, launcherShape: e.target.value as any }))}
                className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3.5 py-2 text-xs text-white focus:outline-none focus:border-emerald-500"
              >
                <option value="circle">Circular Icon</option>
                <option value="rounded">Rounded Square</option>
                <option value="pill">Pill With Label</option>
              </select>
            </div>

            {form.launcherShape === 'pill' && (
              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1.5">Launcher Button Label</label>
                <input
                  type="text"
                  maxLength={36}
                  value={form.buttonLabel || 'Chat with us'}
                  onChange={(e) => setForm((prev) => ({ ...prev, buttonLabel: e.target.value }))}
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3.5 py-2 text-xs text-white focus:outline-none focus:border-emerald-500"
                />
              </div>
            )}
          </div>

          <div className="flex flex-wrap gap-5 pt-1 text-xs text-slate-300">
            <label className="inline-flex items-center space-x-2 cursor-pointer">
              <input
                type="checkbox"
                checked={form.websiteChatEnabled !== false}
                onChange={(e) => setForm((prev) => ({ ...prev, websiteChatEnabled: e.target.checked }))}
                className="w-4 h-4 rounded accent-emerald-500"
              />
              <span>Publish website widget live</span>
            </label>
            <label className="inline-flex items-center space-x-2 cursor-pointer">
              <input
                type="checkbox"
                checked={form.showPoweredBy !== false}
                onChange={(e) => setForm((prev) => ({ ...prev, showPoweredBy: e.target.checked }))}
                className="w-4 h-4 rounded accent-emerald-500"
              />
              <span>Show &ldquo;Powered by ONCEClic&rdquo; footer</span>
            </label>
          </div>

          <div className="pt-2">
            <button
              type="submit"
              disabled={saving}
              className="w-full sm:w-auto px-6 py-2.5 bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-xs rounded-xl transition shadow-md shadow-emerald-500/20 disabled:opacity-50 inline-flex items-center justify-center space-x-1.5"
            >
              <Save className="w-4 h-4" />
              <span>{saving ? 'Saving Widget Theme...' : 'Save Widget Appearance'}</span>
            </button>
          </div>
        </form>

        {/* Live Widget Preview Column */}
        <div className="lg:col-span-5 flex flex-col space-y-3">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span className="font-semibold uppercase tracking-wider">Live Widget Preview</span>
            <span className="text-[11px] font-mono">
              {form.position === 'bottom-left' ? 'Left' : 'Right'} &bull;{' '}
              {form.websiteChatEnabled !== false ? 'Published' : 'Hidden'}
            </span>
          </div>

          <div
            className="rounded-2xl border border-slate-800 bg-slate-950 p-4 flex flex-col justify-between min-h-[430px] relative overflow-hidden"
            data-testid="widget-live-preview"
          >
            {/* Preview Chat Card */}
            <div
              className="rounded-2xl overflow-hidden shadow-xl border flex flex-col flex-1"
              style={{
                backgroundColor: previewBg,
                color: previewText,
                borderColor: `${previewAccent}55`,
              }}
            >
              {/* Header */}
              <div
                className="p-3.5 flex items-center justify-between gap-2 border-b"
                style={{
                  background: `linear-gradient(135deg, ${previewSecondary}, ${previewPrimary})`,
                  borderColor: `${previewAccent}44`,
                  color: '#ffffff',
                }}
              >
                <div className="flex items-center space-x-2.5 min-w-0">
                  <div className="w-9 h-9 rounded-xl bg-white/15 flex items-center justify-center overflow-hidden shrink-0">
                    {form.logoUrl ? (
                      <img src={form.logoUrl} alt={previewTitle} className="w-full h-full object-cover" />
                    ) : (
                      <Bot className="w-5 h-5 text-white" />
                    )}
                  </div>
                  <div className="min-w-0">
                    <div className="text-xs font-bold truncate">{previewTitle}</div>
                    <div className="text-[10px] opacity-85 truncate">AI Receptionist &bull; Online</div>
                  </div>
                </div>
                <div className="flex items-center space-x-1.5 shrink-0">
                  <span
                    className="px-2 py-1 rounded-lg text-[10px] font-bold inline-flex items-center space-x-1"
                    style={{ backgroundColor: previewAccent, color: '#020617' }}
                  >
                    <Volume2 className="w-3 h-3" />
                    <span>Talk</span>
                  </span>
                  <span
                    className="px-2 py-1 rounded-lg text-[10px] font-bold inline-flex items-center space-x-1"
                    style={{ backgroundColor: previewBtn, color: '#ffffff' }}
                  >
                    <Calendar className="w-3 h-3" />
                    <span>Book</span>
                  </span>
                </div>
              </div>

              {/* Chat Stream Preview */}
              <div className="flex-1 p-3.5 space-y-3 text-xs">
                <div className="flex flex-col items-start">
                  <div
                    className="max-w-[85%] rounded-2xl px-3.5 py-2.5 border"
                    style={{
                      backgroundColor: 'rgba(255,255,255,0.06)',
                      borderColor: `${previewAccent}33`,
                      color: previewText,
                    }}
                  >
                    {previewGreeting}
                  </div>
                </div>

                <div className="flex flex-col items-end">
                  <div
                    className="max-w-[80%] rounded-2xl px-3.5 py-2 font-medium"
                    style={{ backgroundColor: previewPrimary, color: '#ffffff' }}
                  >
                    What services do you offer?
                  </div>
                </div>
              </div>

              {/* Input bar */}
              <div className="p-2.5 border-t border-white/10">
                <div className="flex items-center space-x-2">
                  <div
                    className="flex-1 rounded-xl px-3 py-2 text-[11px] opacity-65 border"
                    style={{ borderColor: `${previewAccent}33` }}
                  >
                    Ask a question or book...
                  </div>
                  <div
                    className="p-2 rounded-xl text-white"
                    style={{ backgroundColor: previewBtn }}
                  >
                    <Send className="w-3.5 h-3.5" />
                  </div>
                </div>
                {form.showPoweredBy !== false && (
                  <div className="text-center text-[10px] opacity-60 mt-1.5">
                    Powered by ONCEClic.com
                  </div>
                )}
              </div>
            </div>

            {/* Launcher Preview Row */}
            <div
              className={`pt-3 flex ${
                form.position === 'bottom-left' ? 'justify-start' : 'justify-end'
              }`}
            >
              <div
                className="shadow-lg flex items-center justify-center gap-2 text-white font-bold text-xs px-3"
                style={{
                  background: `linear-gradient(135deg, ${previewSecondary}, ${previewBtn})`,
                  borderRadius:
                    form.launcherShape === 'pill'
                      ? '9999px'
                      : form.launcherShape === 'rounded'
                        ? '14px'
                        : '9999px',
                  height: '44px',
                  minWidth: form.launcherShape === 'pill' ? '120px' : '44px',
                }}
              >
                {form.logoUrl ? (
                  <img src={form.logoUrl} alt="" className="w-6 h-6 rounded-full object-cover" />
                ) : (
                  <MessageSquare className="w-5 h-5" />
                )}
                {form.launcherShape === 'pill' && <span>{form.buttonLabel || 'Chat with us'}</span>}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
