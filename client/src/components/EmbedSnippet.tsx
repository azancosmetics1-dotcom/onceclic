import React, { useState } from 'react';
import { Copy, Check, ExternalLink, Code } from 'lucide-react';

interface EmbedSnippetProps {
  slug: string;
}

export const EmbedSnippet: React.FC<EmbedSnippetProps> = ({ slug }) => {
  const [copiedScript, setCopiedScript] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);

  const origin = window.location.origin;
  const hostedUrl = `${origin}/chat/${slug}`;

  const embedScript = `<!-- ONCEClic AI Receptionist Widget -->
<script>
  window.ONCECLIC_CONFIG = { orgSlug: "${slug}" };
</script>
<script src="${origin}/widget.js" async></script>`;

  const copyToClipboard = (text: string, type: 'script' | 'link') => {
    navigator.clipboard.writeText(text);
    if (type === 'script') {
      setCopiedScript(true);
      setTimeout(() => setCopiedScript(false), 2000);
    } else {
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2000);
    }
  };

  return (
    <div className="oc-card-light p-5 sm:p-6 space-y-6 min-w-0">
      <div>
        <h3 className="text-base font-bold text-[#080D1B] flex items-center gap-2">
          <Code className="w-5 h-5 text-[#6657F5] shrink-0" />
          <span>Website Chat Integration</span>
        </h3>
        <p className="text-xs text-[#64748B] mt-1">
          Install the AI receptionist on your website with one line of code or share your hosted public link.
        </p>
      </div>

      {/* Hosted URL */}
      <div className="space-y-2 min-w-0">
        <label className="text-[11px] font-bold uppercase tracking-wider text-[#64748B]">
          Hosted Public Chat Link
        </label>
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 min-w-0">
          <input
            type="text"
            readOnly
            value={hostedUrl}
            className="flex-1 min-w-0 bg-[#F8FAFC] border border-slate-200 rounded-xl px-3.5 py-2 text-xs text-[#080D1B] font-mono focus:outline-none"
          />
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => copyToClipboard(hostedUrl, 'link')}
              className="oc-btn-secondary-light flex-1 sm:flex-none px-3.5 py-2 text-xs shrink-0"
            >
              {copiedLink ? <Check className="w-3.5 h-3.5 text-[#6657F5]" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copiedLink ? 'Copied' : 'Copy Link'}</span>
            </button>
            <a
              href={hostedUrl}
              target="_blank"
              rel="noreferrer"
              className="p-2 bg-[#6657F5]/10 hover:bg-[#6657F5]/15 text-[#6657F5] rounded-xl transition shrink-0"
              title="Open in new tab"
            >
              <ExternalLink className="w-4 h-4" />
            </a>
          </div>
        </div>
      </div>

      {/* Script Embed */}
      <div className="space-y-2 min-w-0">
        <div className="flex items-center justify-between gap-2">
          <label className="text-[11px] font-bold uppercase tracking-wider text-[#64748B]">
            Website Embed Snippet (Paste before &lt;/body&gt;)
          </label>
          <button
            type="button"
            onClick={() => copyToClipboard(embedScript, 'script')}
            className="oc-btn-secondary-light px-3 py-1.5 text-xs"
          >
            {copiedScript ? <Check className="w-3.5 h-3.5 text-[#6657F5]" /> : <Copy className="w-3.5 h-3.5" />}
            <span>{copiedScript ? 'Copied' : 'Copy Code'}</span>
          </button>
        </div>
        <div className="relative min-w-0">
          <pre className="bg-[#080D1B] border border-white/10 rounded-xl p-4 text-xs font-mono text-[#A5B4FC] overflow-x-auto max-w-full">
            {embedScript}
          </pre>
        </div>
      </div>
    </div>
  );
};
