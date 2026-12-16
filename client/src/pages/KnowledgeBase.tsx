import React, { useState, useEffect } from 'react';
import { api } from '../api/client';
import { KnowledgeSource, KnowledgeSourceType } from '@onceclic/shared';
import { Badge } from '../components/Badge';
import {
  BookOpen,
  Plus,
  Trash2,
  HelpCircle,
  FileText,
  Building,
  CheckCircle2,
  Layers,
  UploadCloud,
} from 'lucide-react';

export const KnowledgeBase: React.FC = () => {
  const [sources, setSources] = useState<KnowledgeSource[]>([]);
  const [loading, setLoading] = useState(true);
  const [showAddModal, setShowAddModal] = useState(false);
  const [adding, setAdding] = useState(false);

  const [newSource, setNewSource] = useState({
    sourceType: KnowledgeSourceType.FAQ,
    title: '',
    rawContent: '',
  });

  const loadSources = async () => {
    try {
      const data = await api.getKnowledgeSources();
      setSources(data);
    } catch (err) {
      console.error('[KnowledgeBase] Failed to load sources:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadSources();
  }, []);

  const handleModalFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (event) => {
      const content = event.target?.result as string;
      if (content) {
        const cleanTitle = file.name.replace(/\.[^/.]+$/, '').replace(/[-_]/g, ' ');
        setNewSource((prev) => ({
          ...prev,
          title: prev.title || cleanTitle,
          rawContent: content.trim(),
        }));
      }
    };
    reader.readAsText(file);
  };

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newSource.title || !newSource.rawContent) return;
    setAdding(true);

    try {
      await api.addKnowledgeSource(newSource);
      setShowAddModal(false);
      setNewSource({ sourceType: KnowledgeSourceType.FAQ, title: '', rawContent: '' });
      await loadSources();
    } catch (err) {
      console.error('[KnowledgeBase] Failed to add source:', err);
    } finally {
      setAdding(false);
    }
  };

  const handleDelete = async (id: string) => {
    if (!confirm('Are you sure you want to delete this knowledge source and its chunks?')) return;
    try {
      await api.deleteKnowledgeSource(id);
      await loadSources();
    } catch (err) {
      console.error('[KnowledgeBase] Delete failed:', err);
    }
  };

  return (
    <div className="space-y-6 sm:space-y-8 max-w-5xl w-full min-w-0">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 min-w-0">
        <div className="min-w-0">
          <h1 className="text-xl sm:text-2xl font-extrabold text-[#080D1B] flex items-center gap-2 flex-wrap">
            <BookOpen className="w-6 h-6 text-[#6657F5] shrink-0" />
            <span>Business Knowledge Base</span>
          </h1>
          <p className="text-xs sm:text-sm text-[#64748B] mt-1">
            Provide FAQs, business policies, and facts for your AI receptionist to answer customer inquiries accurately.
          </p>
        </div>

        <button
          onClick={() => setShowAddModal(true)}
          className="oc-btn-primary px-4 py-2.5 text-xs shrink-0 w-full sm:w-auto"
        >
          <Plus className="w-4 h-4" />
          <span>Add Knowledge Source</span>
        </button>
      </div>

      {/* Sources List */}
      {loading ? (
        <div className="flex justify-center py-20">
          <div className="w-8 h-8 border-2 border-[#6657F5] border-t-transparent rounded-full animate-spin" />
        </div>
      ) : sources.length === 0 ? (
        <div className="oc-card-light p-8 sm:p-12 text-center space-y-4 min-w-0">
          <div className="w-12 h-12 rounded-2xl bg-[#6657F5]/10 text-[#6657F5] flex items-center justify-center mx-auto">
            <BookOpen className="w-6 h-6" />
          </div>
          <h3 className="text-base font-bold text-[#080D1B]">No knowledge sources yet</h3>
          <p className="text-xs sm:text-sm text-[#64748B] max-w-md mx-auto">
            Add FAQs, pricing details, or operating procedures so your AI receptionist knows how to answer your customers.
          </p>
          <button
            onClick={() => setShowAddModal(true)}
            className="oc-btn-primary w-full sm:w-auto px-5 py-2.5 text-xs"
          >
            Add Your First Knowledge Source
          </button>
        </div>
      ) : (
        <div className="space-y-4 min-w-0">
          {sources.map((source) => (
            <div
              key={source.id}
              className="oc-card-light p-4 sm:p-6 hover:border-[#6657F5]/30 flex flex-col sm:flex-row sm:items-start justify-between gap-4 min-w-0"
            >
              <div className="space-y-2.5 flex-1 min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="p-1.5 rounded-lg bg-[#F8FAFC] border border-slate-200 text-[#6657F5] shrink-0">
                    {source.sourceType === KnowledgeSourceType.FAQ ? (
                      <HelpCircle className="w-4 h-4" />
                    ) : source.sourceType === KnowledgeSourceType.BUSINESS_INFO ? (
                      <Building className="w-4 h-4" />
                    ) : (
                      <FileText className="w-4 h-4" />
                    )}
                  </span>
                  <h3 className="text-sm font-bold text-[#080D1B] truncate max-w-xs sm:max-w-md">{source.title}</h3>
                  <Badge variant="brand">{source.sourceType}</Badge>
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-700 text-[10px] font-semibold">
                    <CheckCircle2 className="w-3 h-3" />
                    <span>Active in Knowledge Base</span>
                  </span>
                  <span className="text-[11px] text-[#64748B] font-mono flex items-center gap-1">
                    <Layers className="w-3 h-3 text-[#64748B]" />
                    <span>{source.chunkCount} RAG chunks</span>
                  </span>
                </div>

                <p className="text-xs text-[#334155] line-clamp-3 bg-[#F8FAFC] border border-slate-200 p-3.5 rounded-xl font-mono whitespace-pre-wrap break-words [overflow-wrap:anywhere] min-w-0">
                  {source.rawContent}
                </p>

                <p className="text-[11px] text-[#64748B]">
                  Added on {new Date(source.createdAt).toLocaleDateString()}
                </p>
              </div>

              <button
                onClick={() => handleDelete(source.id)}
                className="p-2 text-[#64748B] hover:text-rose-600 hover:bg-rose-50 rounded-lg transition shrink-0 self-end sm:self-start"
                title="Delete Source"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            </div>
          ))}
        </div>
      )}

      {/* Add Knowledge Source Modal */}
      {showAddModal && (
        <div className="fixed inset-0 bg-[#080D1B]/70 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-2xl max-w-lg w-full p-5 sm:p-8 space-y-5 shadow-oc-elevated max-h-[90vh] overflow-y-auto text-[#080D1B]">
            <h2 className="text-lg font-bold flex items-center gap-2">
              <Plus className="w-5 h-5 text-[#6657F5]" />
              <span>Add Knowledge Source</span>
            </h2>

            <form onSubmit={handleAdd} className="space-y-4">
              <div className="flex items-center justify-between pb-1">
                <span className="text-xs font-semibold text-[#080D1B]">Import from File</span>
                <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#F8FAFC] border border-slate-200 hover:border-[#6657F5]/50 text-[#080D1B] hover:text-[#6657F5] text-xs font-medium cursor-pointer transition">
                  <UploadCloud className="w-3.5 h-3.5" />
                  <span>Choose Document</span>
                  <input
                    type="file"
                    accept=".txt,.md,.faq,.csv,.json,.doc,.docx"
                    onChange={handleModalFileUpload}
                    className="hidden"
                  />
                </label>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#080D1B] mb-1">Source Type</label>
                <select
                  value={newSource.sourceType}
                  onChange={(e) => setNewSource({ ...newSource, sourceType: e.target.value as KnowledgeSourceType })}
                  className="w-full bg-[#F8FAFC] border border-slate-200 rounded-xl px-4 py-2.5 text-xs text-[#080D1B] focus:outline-none focus:border-[#6657F5]"
                >
                  <option value={KnowledgeSourceType.FAQ}>FAQ (Questions &amp; Answers)</option>
                  <option value={KnowledgeSourceType.TEXT}>Plain Text / Business Notes</option>
                  <option value={KnowledgeSourceType.BUSINESS_INFO}>Business Profile / Policies</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#080D1B] mb-1">Title</label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Return Policy, Pricing FAQ, Parking Guide"
                  value={newSource.title}
                  onChange={(e) => setNewSource({ ...newSource, title: e.target.value })}
                  className="w-full bg-[#F8FAFC] border border-slate-200 rounded-xl px-4 py-2.5 text-xs text-[#080D1B] focus:outline-none focus:border-[#6657F5]"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#080D1B] mb-1">Content</label>
                <p className="text-[11px] text-[#64748B] mb-1.5">
                  Paste full answers or factual notes. The system automatically chunks and indexes the content for RAG retrieval.
                </p>
                <textarea
                  rows={6}
                  required
                  placeholder="Q: What should I bring to my appointment?&#10;A: Please bring a valid photo ID and your insurance card..."
                  value={newSource.rawContent}
                  onChange={(e) => setNewSource({ ...newSource, rawContent: e.target.value })}
                  className="w-full bg-[#F8FAFC] border border-slate-200 rounded-xl px-4 py-2.5 text-xs text-[#080D1B] focus:outline-none focus:border-[#6657F5] resize-none font-mono"
                />
              </div>

              <div className="flex flex-wrap sm:flex-nowrap items-center justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setShowAddModal(false)}
                  className="oc-btn-secondary-light w-full sm:w-auto px-4 py-2.5 text-xs"
                >
                  Cancel
                </button>
                <button type="submit" disabled={adding} className="oc-btn-primary w-full sm:w-auto px-5 py-2.5 text-xs">
                  {adding ? 'Processing RAG...' : 'Save Source'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
