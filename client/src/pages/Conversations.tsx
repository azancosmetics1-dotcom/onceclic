import React, { useState, useEffect } from 'react';
import { api } from '../api/client';
import {
  Conversation,
  ConversationMessage,
  ConversationStatus,
  ConversationChannel,
  MessageRole,
} from '@onceclic/shared';
import { Badge } from '../components/Badge';
import {
  MessageSquare,
  Mail,
  Send,
  UserCheck,
  CheckCircle2,
  Archive,
  RefreshCw,
  Bot,
  AlertTriangle,
  Sparkles,
  ArrowLeft,
} from 'lucide-react';

export const ConversationsPage: React.FC = () => {
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [selectedConv, setSelectedConv] = useState<Conversation | null>(null);
  const [messages, setMessages] = useState<ConversationMessage[]>([]);
  const [channelFilter, setChannelFilter] = useState<string>('ALL');
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [replyContent, setReplyContent] = useState('');
  const [sending, setSending] = useState(false);
  const [loading, setLoading] = useState(true);
  const [mobileView, setMobileView] = useState<'list' | 'chat'>('list');

  const loadConversations = async (keepSelected = true) => {
    try {
      const channel = channelFilter !== 'ALL' ? channelFilter : undefined;
      const status = statusFilter !== 'ALL' ? statusFilter : undefined;
      const data = await api.getConversations(channel, status);
      setConversations(data);

      if (data.length > 0) {
        if (!selectedConv || !keepSelected) {
          setSelectedConv(data[0]);
        } else {
          const updated = data.find((c) => c.id === selectedConv.id);
          if (updated) setSelectedConv(updated);
        }
      } else {
        setSelectedConv(null);
      }
    } catch (err) {
      console.error('[Conversations] Load failed:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadConversations(false);
  }, [channelFilter, statusFilter]);

  useEffect(() => {
    if (selectedConv?.id) {
      api
        .getConversationMessages(selectedConv.id)
        .then((msgs) => setMessages(msgs))
        .catch((err) => console.error('[Conversations] Messages fetch error:', err));
    } else {
      setMessages([]);
    }
  }, [selectedConv?.id]);

  const handleSelectConv = (c: Conversation) => {
    setSelectedConv(c);
    setMobileView('chat');
  };

  const handleSendReply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedConv || !replyContent.trim() || sending) return;
    setSending(true);

    try {
      const newMsg = await api.sendHumanReply(selectedConv.id, replyContent);
      setMessages((prev) => [...prev, newMsg]);
      setReplyContent('');
      await loadConversations(true);
    } catch (err: any) {
      alert(err.message || 'Failed to send reply.');
    } finally {
      setSending(false);
    }
  };

  const handleStatusUpdate = async (status: ConversationStatus) => {
    if (!selectedConv) return;
    try {
      const updated = await api.updateConversationStatus(selectedConv.id, status);
      setSelectedConv(updated);
      await loadConversations(true);
    } catch (err) {
      console.error('[Conversations] Status update failed:', err);
    }
  };

  return (
    <div className="space-y-6 max-w-7xl min-w-0">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-extrabold text-[#080D1B] flex items-center gap-2 tracking-tight">
            <MessageSquare className="w-6 h-6 text-[#6657F5] shrink-0" />
            <span>Conversations &amp; Unified Inbox</span>
          </h1>
          <p className="text-xs sm:text-sm text-[#64748B] mt-1">
            Real-time messages from website visitors and incoming customer inquiries.
          </p>
        </div>

        <button
          onClick={() => loadConversations(true)}
          className="oc-btn-secondary-light px-3.5 py-2 text-xs self-start sm:self-auto shrink-0"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          <span>Refresh Inbox</span>
        </button>
      </div>

      {/* Main Inbox Layout */}
      <div className="oc-card-light overflow-hidden grid grid-cols-1 md:grid-cols-12 min-h-[600px] min-w-0">
        {/* Left: Conversations List */}
        <div
          className={`md:col-span-5 border-r border-slate-200 flex flex-col min-w-0 ${
            mobileView === 'chat' ? 'hidden md:flex' : 'flex'
          }`}
        >
          <div className="p-4 border-b border-slate-200 space-y-3 bg-[#F8FAFC] min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[11px] font-semibold text-[#64748B]">Channel:</span>
              <div className="flex flex-wrap rounded-lg bg-white p-1 border border-slate-200 text-xs gap-1">
                {['ALL', 'WEB', 'EMAIL'].map((ch) => (
                  <button
                    key={ch}
                    onClick={() => setChannelFilter(ch)}
                    className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition ${
                      channelFilter === ch
                        ? 'bg-[#6657F5] text-white'
                        : 'text-[#64748B] hover:text-[#080D1B]'
                    }`}
                  >
                    {ch}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[11px] font-semibold text-[#64748B]">Status:</span>
              <div className="flex flex-wrap rounded-lg bg-white p-1 border border-slate-200 text-xs gap-1">
                {['ALL', 'OPEN', 'HUMAN_HANDOFF', 'RESOLVED'].map((st) => (
                  <button
                    key={st}
                    onClick={() => setStatusFilter(st)}
                    className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition ${
                      statusFilter === st
                        ? 'bg-[#6657F5] text-white'
                        : 'text-[#64748B] hover:text-[#080D1B]'
                    }`}
                  >
                    {st === 'HUMAN_HANDOFF' ? 'Handoff' : st}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="flex-1 overflow-y-auto divide-y divide-slate-100 max-h-[550px]">
            {loading ? (
              <div className="flex justify-center py-16">
                <div className="w-6 h-6 border-2 border-[#6657F5] border-t-transparent rounded-full animate-spin" />
              </div>
            ) : conversations.length === 0 ? (
              <div className="text-center py-16 text-xs text-[#64748B] px-4">
                No conversations matching filter.
              </div>
            ) : (
              conversations.map((c) => {
                const isSelected = selectedConv?.id === c.id;
                const isHandoff = c.status === ConversationStatus.HUMAN_HANDOFF;

                return (
                  <button
                    key={c.id}
                    onClick={() => handleSelectConv(c)}
                    className={`w-full text-left p-4 transition flex flex-col space-y-1.5 min-w-0 ${
                      isSelected
                        ? 'bg-[#6657F5]/5 border-l-4 border-l-[#6657F5]'
                        : 'hover:bg-[#F8FAFC]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-[#080D1B] truncate">
                        {c.customerName || 'Website Visitor'}
                      </span>
                      <span className="text-[10px] text-[#64748B] font-mono shrink-0">
                        {new Date(c.updatedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                      </span>
                    </div>

                    <p className="text-xs text-[#64748B] truncate">
                      {c.lastMessage?.content || 'No messages yet'}
                    </p>

                    <div className="flex flex-wrap items-center gap-1.5 pt-1">
                      <Badge variant={c.channel === ConversationChannel.WEB ? 'info' : 'brand'}>
                        {c.channel}
                      </Badge>

                      {isHandoff && (
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-50 text-amber-700 border border-amber-200 flex items-center gap-1">
                          <AlertTriangle className="w-2.5 h-2.5" />
                          <span>Human Handoff</span>
                        </span>
                      )}

                      {c.status === ConversationStatus.RESOLVED && (
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-medium bg-slate-100 text-[#64748B]">
                          Resolved
                        </span>
                      )}
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>

        {/* Right: Message Stream & Reply Box */}
        <div
          className={`md:col-span-7 flex flex-col bg-[#F8FAFC] min-w-0 ${
            mobileView === 'list' ? 'hidden md:flex' : 'flex'
          }`}
        >
          {selectedConv ? (
            <>
              <div className="p-4 border-b border-slate-200 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 bg-white min-w-0">
                <div className="flex items-center gap-3 min-w-0 w-full sm:w-auto">
                  <button
                    onClick={() => setMobileView('list')}
                    className="md:hidden p-2 rounded-lg bg-[#F8FAFC] hover:bg-slate-100 text-[#080D1B] border border-slate-200 transition shrink-0"
                    title="Back to inbox list"
                  >
                    <ArrowLeft className="w-4 h-4" />
                  </button>

                  <div className="w-9 h-9 rounded-xl bg-[#6657F5]/10 flex items-center justify-center text-[#6657F5] shrink-0">
                    {selectedConv.channel === ConversationChannel.WEB ? (
                      <MessageSquare className="w-4 h-4" />
                    ) : (
                      <Mail className="w-4 h-4" />
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <h3 className="text-sm font-bold text-[#080D1B] flex items-center gap-2 truncate">
                      <span className="truncate">{selectedConv.customerName || 'Website Visitor'}</span>
                      {selectedConv.status === ConversationStatus.HUMAN_HANDOFF && (
                        <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-amber-50 text-amber-700 border border-amber-200 shrink-0">
                          Needs Human
                        </span>
                      )}
                    </h3>
                    <p className="text-xs text-[#64748B] truncate">
                      {selectedConv.customerEmail || 'No email provided'} &bull;{' '}
                      {selectedConv.customerPhone || 'No phone'}
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0 self-end sm:self-auto">
                  {selectedConv.status === ConversationStatus.HUMAN_HANDOFF && (
                    <button
                      onClick={() => handleStatusUpdate(ConversationStatus.OPEN)}
                      className="px-3 py-1.5 bg-[#6657F5]/10 hover:bg-[#6657F5]/20 text-[#6657F5] border border-[#6657F5]/25 text-xs font-semibold rounded-lg transition"
                    >
                      Resume AI
                    </button>
                  )}

                  {selectedConv.status !== ConversationStatus.RESOLVED && (
                    <button
                      onClick={() => handleStatusUpdate(ConversationStatus.RESOLVED)}
                      className="oc-btn-secondary-light px-3 py-1.5 text-xs"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                      <span>Resolve</span>
                    </button>
                  )}

                  {selectedConv.status !== ConversationStatus.ARCHIVED && (
                    <button
                      onClick={() => handleStatusUpdate(ConversationStatus.ARCHIVED)}
                      className="p-1.5 text-[#64748B] hover:text-[#080D1B] hover:bg-slate-100 rounded-lg transition"
                      title="Archive"
                    >
                      <Archive className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </div>

              <div className="flex-1 p-4 sm:p-5 overflow-y-auto space-y-4 max-h-[450px] min-w-0">
                {messages.length === 0 ? (
                  <div className="text-center py-16 text-xs text-[#64748B]">No messages recorded.</div>
                ) : (
                  messages.map((m) => {
                    const isCustomer = m.role === MessageRole.CUSTOMER;
                    const isAI = m.role === MessageRole.AI;
                    const isHuman = m.role === MessageRole.HUMAN_AGENT;

                    return (
                      <div
                        key={m.id}
                        className={`flex flex-col min-w-0 ${isCustomer ? 'items-start' : 'items-end'}`}
                      >
                        <div className="flex items-center gap-1.5 text-[11px] text-[#64748B] mb-1 px-1">
                          {isAI && <Bot className="w-3 h-3 text-[#6657F5] shrink-0" />}
                          {isHuman && <UserCheck className="w-3 h-3 text-cyan-600 shrink-0" />}
                          <span className="font-semibold truncate max-w-[150px] text-[#080D1B]">
                            {isCustomer
                              ? selectedConv.customerName || 'Customer'
                              : isAI
                              ? 'Luna (AI)'
                              : 'Staff Member'}
                          </span>
                          <span>&bull;</span>
                          <span className="font-mono text-[10px]">
                            {new Date(m.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                          </span>
                        </div>

                        <div
                          className={`max-w-[90%] sm:max-w-[85%] rounded-2xl p-3.5 sm:p-4 text-xs sm:text-sm leading-relaxed break-words [overflow-wrap:anywhere] ${
                            isCustomer
                              ? 'bg-white text-[#080D1B] border border-slate-200 shadow-oc-sm'
                              : isAI
                              ? 'bg-[#080D1B] text-white border border-[#111A2D]'
                              : 'bg-[#6657F5] text-white'
                          }`}
                        >
                          <p className="whitespace-pre-wrap">{m.content}</p>

                          {m.sourceReferences && m.sourceReferences.length > 0 && (
                            <div className="mt-2 pt-2 border-t border-white/15 text-[10px] text-[#22D3EE] flex items-center gap-1">
                              <Sparkles className="w-3 h-3 shrink-0" />
                              <span className="truncate">
                                Grounded in: {m.sourceReferences.map((r) => r.title).join(', ')}
                              </span>
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>

              <form onSubmit={handleSendReply} className="p-3 sm:p-4 border-t border-slate-200 bg-white min-w-0">
                <div className="flex items-center gap-2 min-w-0">
                  <input
                    type="text"
                    value={replyContent}
                    onChange={(e) => setReplyContent(e.target.value)}
                    placeholder="Type a response as human agent..."
                    className="flex-1 min-w-0 bg-[#F8FAFC] border border-slate-200 rounded-xl px-3.5 py-2.5 text-xs sm:text-sm text-[#080D1B] focus:outline-none focus:border-[#6657F5] focus:bg-white"
                  />
                  <button
                    type="submit"
                    disabled={sending || !replyContent.trim()}
                    className="oc-btn-primary px-4 py-2.5 text-xs shrink-0"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>Send</span>
                  </button>
                </div>
              </form>
            </>
          ) : (
            <div className="flex-1 flex items-center justify-center text-[#64748B] text-xs p-6 text-center">
              Select a conversation from the list to view messages.
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
