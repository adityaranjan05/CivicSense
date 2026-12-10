import React, { useState, useRef, useEffect } from 'react';
import {
  Bot,
  X,
  Send,
  Sparkles,
  RotateCcw,
  ArrowUpRight,
  PhoneCall,
  Loader2,
  WifiOff,
  MessageCircleQuestion
} from 'lucide-react';
import { useCivic } from '../context/CivicContext';
import { useAuth } from '../context/AuthContext';
import { askCivicHelpBot } from '../services/helpBotService';
import { isSupabaseConfigured } from '../lib/supabaseClient';

export default function HelpBotWidget() {
  const {
    issues,
    role,
    activeTab,
    setActiveTab,
    setSelectedIssue,
    openReportWithDraft,
    setIsKarmaModalOpen,
    userKarma,
    isOnline,
    offlineQueue,
    language,
    t,
    addToast
  } = useCivic();

  const { user, openLogin } = useAuth();

  const [isOpen, setIsOpen] = useState(false);
  const [input, setInput] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [lastSource, setLastSource] = useState(
    isSupabaseConfigured && isOnline ? 'ready-cloud' : 'local'
  );
  const [messages, setMessages] = useState(() => [
    {
      id: 'welcome',
      role: 'assistant',
      content: t('helpBotWelcome'),
      actions: []
    }
  ]);

  const messagesEndRef = useRef(null);
  const inputRef = useRef(null);

  // Keep welcome message aligned with selected language if chat hasn't started yet
  useEffect(() => {
    setMessages((prev) => {
      if (prev.length === 1 && prev[0].id === 'welcome') {
        return [{ ...prev[0], content: t('helpBotWelcome') }];
      }
      return prev;
    });
  }, [language, t]);

  useEffect(() => {
    if (isOpen) {
      setTimeout(() => inputRef.current?.focus(), 40);
    }
  }, [isOpen]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, isSending, isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        setIsOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen]);

  const sampleTicketId = issues?.[0]?.ticketId || '#CIVIC-8340';

  const quickPrompts = [
    { label: 'Emergency helplines', query: 'What are the Bengaluru emergency helplines?' },
    { label: `Status of ${sampleTicketId}`, query: `Check status of ${sampleTicketId}` },
    { label: 'Report pothole', query: 'Deep pothole near Indiranagar 100ft road' },
    role === 'admin'
      ? { label: 'Admin dispatch guide', query: 'How do I dispatch a crew in Admin Console?' }
      : { label: 'My Civic Karma', query: 'How does my Civic Karma work?' }
  ];

  const handleActionClick = (action) => {
    if (!action) return;
    if (action.type === 'open_issue' && action.issue) {
      setSelectedIssue(action.issue);
      setIsOpen(false);
    } else if (action.type === 'start_report') {
      if (!user) {
        addToast('Please sign in or create an account to report a grievance.', 'info');
        openLogin();
        return;
      }
      openReportWithDraft(action.draft || null);
      setIsOpen(false);
    } else if (action.type === 'navigate' && action.tab) {
      setActiveTab(action.tab);
      setIsOpen(false);
    } else if (action.type === 'open_karma') {
      setIsKarmaModalOpen(true);
      setIsOpen(false);
    }
  };

  const sendMessage = async (textOverride) => {
    const text = (typeof textOverride === 'string' ? textOverride : input).trim();
    if (!text || isSending) return;

    const userMsg = {
      id: `u-${Date.now()}`,
      role: 'user',
      content: text
    };

    const nextHistory = [...messages, userMsg];
    setMessages(nextHistory);
    if (typeof textOverride !== 'string') setInput('');
    setIsSending(true);

    try {
      const result = await askCivicHelpBot({
        message: text,
        history: nextHistory.filter((m) => m.id !== 'welcome'),
        context: {
          language,
          role,
          activeTab,
          isOnline,
          issues,
          userKarma,
          offlineQueue
        }
      });

      setLastSource(result.source || 'local');
      setMessages((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          role: 'assistant',
          content: result.reply,
          actions: result.actions || [],
          source: result.source
        }
      ]);
    } finally {
      setIsSending(false);
    }
  };

  const handleReset = () => {
    setMessages([
      {
        id: 'welcome',
        role: 'assistant',
        content: t('helpBotWelcome'),
        actions: []
      }
    ]);
  };

  const isCloudActive = isOnline && isSupabaseConfigured && lastSource !== 'local';

  return (
    <>
      {/* Chat Panel */}
      {isOpen && (
        <section
          aria-label={t('helpBotTitle')}
          className="fixed bottom-20 right-3 sm:right-5 z-40 w-[calc(100vw-1.5rem)] sm:w-[390px] max-h-[74vh] flex flex-col rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 shadow-2xl overflow-hidden"
        >
          {/* Header */}
          <div className="px-4 py-3 bg-gradient-to-r from-blue-600 to-indigo-600 text-white flex items-center justify-between gap-2 shrink-0">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-xl bg-white/15 backdrop-blur-xs flex items-center justify-center shrink-0">
                <Bot className="w-4 h-4 text-white" />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <h3 className="text-sm font-bold leading-tight truncate">
                    {t('helpBotTitle')}
                  </h3>
                  <span
                    className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[10px] font-semibold ${
                      isCloudActive
                        ? 'bg-emerald-400/20 text-emerald-100 border border-emerald-300/30'
                        : 'bg-white/15 text-blue-100 border border-white/20'
                    }`}
                  >
                    {!isOnline ? (
                      <WifiOff className="w-2.5 h-2.5" />
                    ) : (
                      <Sparkles className="w-2.5 h-2.5" />
                    )}
                    {isCloudActive ? t('helpBotCloudBadge') : t('helpBotLocalBadge')}
                  </span>
                </div>
                <p className="text-[11px] text-blue-100/90 truncate">
                  {t('helpBotSubtitle')}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={handleReset}
                title={t('helpBotClear')}
                aria-label={t('helpBotClear')}
                className="p-1.5 rounded-lg text-white/80 hover:text-white hover:bg-white/15 transition-colors cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setIsOpen(false)}
                aria-label="Close help assistant"
                className="p-1.5 rounded-lg text-white/80 hover:text-white hover:bg-white/15 transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Messages */}
          <div className="flex-1 overflow-y-auto px-3.5 py-3 space-y-3 bg-slate-50/70 dark:bg-slate-950/40">
            {messages.map((msg) => (
              <div
                key={msg.id}
                className={`flex flex-col ${msg.role === 'user' ? 'items-end' : 'items-start'}`}
              >
                <div
                  className={`max-w-[88%] rounded-2xl px-3.5 py-2.5 text-xs leading-relaxed whitespace-pre-line shadow-xs ${
                    msg.role === 'user'
                      ? 'bg-blue-600 text-white rounded-br-sm'
                      : 'bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 border border-slate-200/80 dark:border-slate-700/80 rounded-bl-sm'
                  }`}
                >
                  {msg.content}
                </div>

                {msg.role === 'assistant' && Array.isArray(msg.actions) && msg.actions.length > 0 && (
                  <div className="mt-1.5 flex flex-wrap gap-1.5 max-w-[92%]">
                    {msg.actions.map((action) => (
                      <button
                        key={action.id}
                        type="button"
                        onClick={() => handleActionClick(action)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800/70 hover:bg-blue-100 dark:hover:bg-blue-900/60 transition-colors cursor-pointer"
                      >
                        <span>{action.label}</span>
                        <ArrowUpRight className="w-3 h-3" />
                      </button>
                    ))}
                  </div>
                )}
              </div>
            ))}

            {isSending && (
              <div className="flex items-start">
                <div className="inline-flex items-center gap-2 px-3.5 py-2 rounded-2xl rounded-bl-sm bg-white dark:bg-slate-800 border border-slate-200/80 dark:border-slate-700/80 text-xs text-slate-500 dark:text-slate-400 shadow-xs">
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-blue-500" />
                  <span>Thinking...</span>
                </div>
              </div>
            )}

            <div ref={messagesEndRef} />
          </div>

          {/* Starter Quick Prompts */}
          {messages.length <= 2 && (
            <div className="px-3 py-2 border-t border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-wrap gap-1.5 shrink-0">
              {quickPrompts.map((qp) => (
                <button
                  key={qp.label}
                  type="button"
                  onClick={() => sendMessage(qp.query)}
                  disabled={isSending}
                  className="text-[11px] font-medium px-2.5 py-1 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-blue-50 hover:text-blue-700 dark:hover:bg-blue-950/60 dark:hover:text-blue-300 border border-slate-200/70 dark:border-slate-700 transition-colors cursor-pointer disabled:opacity-50"
                >
                  {qp.label}
                </button>
              ))}
            </div>
          )}

          {/* Input Form */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              sendMessage();
            }}
            className="p-2.5 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex items-center gap-2 shrink-0"
          >
            <input
              ref={inputRef}
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder={t('helpBotPlaceholder')}
              disabled={isSending}
              className="flex-1 text-xs px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-white placeholder:text-slate-400 border border-transparent focus:border-blue-500 focus:bg-white dark:focus:bg-slate-800 focus:outline-none transition-colors"
            />
            <button
              type="submit"
              disabled={!input.trim() || isSending}
              aria-label="Send message"
              className="p-2 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:bg-slate-300 dark:disabled:bg-slate-700 text-white transition-colors cursor-pointer disabled:cursor-not-allowed shrink-0"
            >
              <Send className="w-4 h-4" />
            </button>
          </form>

          {/* Compact emergency footer strip */}
          <div className="px-3 py-1.5 bg-slate-50 dark:bg-slate-950/70 border-t border-slate-200/70 dark:border-slate-800 flex items-center justify-between text-[10px] text-slate-500 dark:text-slate-400 shrink-0">
            <span className="inline-flex items-center gap-1">
              <PhoneCall className="w-3 h-3 text-rose-500" />
              Emergency: <strong className="text-slate-700 dark:text-slate-200">112</strong> · BBMP{' '}
              <strong className="text-slate-700 dark:text-slate-200">1533</strong>
            </span>
            <span>BESCOM 1912 · BWSSB 1916</span>
          </div>
        </section>
      )}

      {/* Floating Launcher Button */}
      <button
        type="button"
        onClick={() => setIsOpen((prev) => !prev)}
        aria-label={t('helpBotOpenAria')}
        aria-expanded={isOpen}
        className="fixed bottom-5 right-5 z-40 inline-flex items-center gap-2 px-3.5 py-2.5 rounded-full bg-blue-600 hover:bg-blue-700 text-white shadow-lg shadow-blue-600/25 ring-2 ring-white/80 dark:ring-slate-900/80 transition-all hover:scale-105 active:scale-95 cursor-pointer print:hidden"
      >
        {isOpen ? (
          <X className="w-5 h-5" />
        ) : (
          <MessageCircleQuestion className="w-5 h-5" />
        )}
        <span className="hidden sm:inline text-xs font-bold tracking-tight">
          {isOpen ? 'Close' : 'Help'}
        </span>
      </button>
    </>
  );
}
