import React, { useState, useEffect, useRef, useSyncExternalStore } from 'react';
import { 
  Terminal, 
  Send, 
  Mic, 
  MicOff, 
  Bot, 
  User, 
  Cpu, 
  Sparkles,
  Volume2,
  Copy,
  Check,
  Zap
} from 'lucide-react';
import { ChatMessage } from '../../types';
import { playCyberSound } from '../../utils/audio';
import { getPlayback, isNaturalVoiceEnabled, observePlayback, speakText, stopSpeaking, useNaturalVoice } from '../../utils/speech';

interface CommandFeedViewProps {
  messages: ChatMessage[];
  profileName: string;
  onSendMessage: (msg: string) => Promise<boolean>;
  currentChat: string | null;
  recentChats: { id: string; title: string }[];
  chatSaveError: string;
  onNewChat: () => void;
  onSelectChat: (id: string) => void;
  isProcessing: boolean;
  isListening: boolean;
  isLiveMode: boolean;
  onToggleVoiceMode: (live: boolean) => void;
  isTranscribing: boolean;
  hasRecordedAudio: boolean;
  onToggleVoice: () => void;
  onSendVoice: () => void;
  voiceStatus: string;
  voiceTranscript: string;
  onVoiceTranscriptChange: (value: string) => void;
}

export const CommandFeedView: React.FC<CommandFeedViewProps> = ({
  messages,
  profileName,
  currentChat, recentChats, chatSaveError, onNewChat, onSelectChat,
  onSendMessage,
  isProcessing,
  isListening,
  isLiveMode,
  onToggleVoiceMode,
  isTranscribing,
  hasRecordedAudio,
  onToggleVoice,
  onSendVoice,
  voiceStatus,
  voiceTranscript,
  onVoiceTranscriptChange
}) => {
  const [inputVal, setInputVal] = useState('');
  const [deepVoice, setDeepVoice] = useState(isNaturalVoiceEnabled);
  const playback = useSyncExternalStore(observePlayback, getPlayback, getPlayback);
  const toggleDeepVoice = () => {
    useNaturalVoice(!deepVoice);
    if (!deepVoice) speakText("Hey, I'm Moses. What are we working on today?");
    setDeepVoice(!deepVoice);
  };
  const [showRecents, setShowRecents] = useState(true);
  const busy = isProcessing || isTranscribing || isListening;
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => () => { stopSpeaking(); }, []);

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  };

  useEffect(() => {
    scrollToBottom();
  }, [messages, isProcessing]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const message = voiceTranscript.trim() || inputVal.trim();
    if (!message || isProcessing || isTranscribing || isListening) return;
    playCyberSound('send');
    if (voiceTranscript.trim()) onSendVoice();
    else if (await onSendMessage(message)) setInputVal('');
  };

  const handleCopy = (text: string, id: string) => {
    navigator.clipboard.writeText(text);
    setCopiedId(id);
    playCyberSound('click');
    setTimeout(() => setCopiedId(null), 2000);
  };

  const handleSpeak = (text: string) => {
    playCyberSound('click');
    speakText(text);
  };

  const quickPrompts = [
    "Find high-probability prospects in my area.",
    "Draft a Skeem concept preview outreach message.",
    "Show me how to automate lead qualification on WhatsApp.",
    "Check solo developer bandwidth and pricing baselines."
  ];

  return (
    <div className="h-full flex flex-col justify-between p-4 sm:p-8 max-w-5xl mx-auto font-sans bg-white text-zinc-900">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-200 pb-4 mb-3">
        <div className="flex items-center gap-2.5">
          <div className="p-2 rounded-xl bg-zinc-100 text-zinc-900 border border-zinc-200">
            <Terminal size={18} strokeWidth={1.75} />
          </div>
          <div>
            <h2 className="font-display text-lg font-bold tracking-tight text-zinc-900">
              MOSES Command
            </h2>
            <p className="text-xs text-zinc-500 font-normal">{recentChats.find(chat => chat.id === currentChat)?.title || 'New conversation'} · {deepVoice ? 'Deep voice' : 'Browser voice'}</p>
          </div>
        </div>

        <div className="flex items-center gap-2 text-xs">
          <button type="button" aria-expanded={showRecents} aria-controls="command-recents" onClick={() => setShowRecents(value => !value)} className="rounded-lg border border-zinc-300 px-3 py-2 font-semibold">Recents</button>
          <button type="button" disabled={busy} onClick={() => { setInputVal(''); onNewChat(); }} className="rounded-lg bg-black px-3 py-2 font-semibold text-white disabled:opacity-50">+ New Chat</button>
        </div>
      </div>
      <nav hidden={!showRecents} id="command-recents" aria-label="Recent chats" className="mb-3 shrink-0">
        <ul className="flex gap-2 overflow-x-auto pb-2">
          {recentChats.map(chat => <li key={chat.id} className="shrink-0"><button type="button" disabled={busy} aria-current={chat.id === currentChat ? 'true' : undefined} onClick={() => { setInputVal(''); onSelectChat(chat.id); }} className={'max-w-56 truncate rounded-lg border px-3 py-2 text-left text-xs ' + (chat.id === currentChat ? 'border-black bg-zinc-100 font-semibold' : 'border-zinc-200')}>{chat.title}</button></li>)}
          {!recentChats.length && <li className="text-xs text-zinc-500">Your conversations will appear here.</li>}
        </ul>
      </nav>
      <div className="mb-2 flex flex-wrap items-center gap-2 text-xs text-zinc-600">
        <button type="button" aria-pressed={deepVoice} onClick={toggleDeepVoice} className="rounded-lg border border-zinc-300 px-2.5 py-1.5 font-semibold">
          {deepVoice ? 'Use browser voice' : 'Try deep voice'}
        </button>
        {!deepVoice && <span>Free · about 120 MB on first use</span>}
        {(playback.state === 'loading' || playback.state === 'speaking') && <button type="button" onClick={stopSpeaking} className="rounded-lg border border-zinc-300 px-2.5 py-1.5 font-semibold">Stop voice</button>}
        {playback.message && <span role="status">{playback.message}</span>}
      </div>
      {chatSaveError && <p role="alert" className="mb-2 text-xs text-red-700">{chatSaveError}</p>}

      {/* Message Stream */}
      <div className="flex-1 overflow-y-auto pr-1 space-y-4 scrollbar-thin">
        {!messages.length && <p className="text-xs text-zinc-500">This is a fresh chat. Open an earlier conversation from Recents to resume it.</p>}
        {messages.map((msg) => {
          const isMoses = msg.sender === 'MOSES';

          return (
            <div
              key={msg.id}
              className={`flex flex-col ${isMoses ? 'items-start' : 'items-end'}`}
            >
              {/* Sender & Timestamp Badge */}
              <div className="flex items-center gap-2 mb-1 px-1">
                {isMoses ? (
                  <>
                    <div className="w-5 h-5 rounded-full flex items-center justify-center bg-black text-white text-[10px] font-bold">
                      <Bot size={11} />
                    </div>
                    <span className="text-xs font-bold text-zinc-900 tracking-tight">
                      Moses AI
                    </span>
                    {msg.intent && (
                      <span className="text-[9px] px-2 py-0.2 rounded-full bg-zinc-100 border border-zinc-200 text-zinc-600 uppercase font-semibold">
                        {msg.intent}
                      </span>
                    )}
                  </>
                ) : (
                  <>
                    <span className="text-xs font-bold text-zinc-800">{profileName || 'You'}</span>
                    <div className="w-5 h-5 rounded-full flex items-center justify-center bg-zinc-200 text-zinc-700">
                      <User size={11} />
                    </div>
                  </>
                )}
                <span className="text-[10px] text-zinc-400">{msg.timestamp}</span>
              </div>

              {/* Message Box */}
              <div
                className={`relative max-w-3xl rounded-2xl p-4 text-xs sm:text-sm leading-relaxed ${
                  isMoses
                    ? 'bg-zinc-50 border border-zinc-200 text-zinc-800 shadow-2xs'
                    : 'bg-black text-white shadow-xs'
                }`}
              >
                <div className="whitespace-pre-wrap font-sans">
                  {msg.text}
                </div>

                {/* Structured Breakdown if present */}
                {msg.structuredResponse && (
                  <div className="mt-3 pt-3 border-t border-zinc-200 space-y-2 text-xs">
                    {msg.structuredResponse.analysis && (
                      <div className="p-3 rounded-xl bg-white border border-zinc-200">
                        <div className="text-zinc-900 font-bold text-[10px] uppercase tracking-wider mb-0.5">
                          Strategic Analysis
                        </div>
                        <p className="text-zinc-700">{msg.structuredResponse.analysis}</p>
                      </div>
                    )}

                    {msg.structuredResponse.plan && msg.structuredResponse.plan.length > 0 && (
                      <div className="p-3 rounded-xl bg-white border border-zinc-200">
                        <div className="text-zinc-900 font-bold text-[10px] uppercase tracking-wider mb-1">
                          Action Plan
                        </div>
                        <ul className="list-disc list-inside space-y-1 text-zinc-700">
                          {msg.structuredResponse.plan.map((step, idx) => (
                            <li key={idx}>{step}</li>
                          ))}
                        </ul>
                      </div>
                    )}

                    {msg.structuredResponse.action && (
                      <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800">
                        <div className="font-bold text-[10px] uppercase tracking-wider mb-0.5 text-emerald-900">
                          Immediate Next Move
                        </div>
                        <p>{msg.structuredResponse.action}</p>
                      </div>
                    )}
                  </div>
                )}

                {isMoses && msg.contextDiagnostics && (
                  <details className="mt-3 pt-2 border-t border-zinc-200 text-[10px] text-zinc-600">
                    <summary className="cursor-pointer font-semibold uppercase tracking-wide">
                      {msg.contextDiagnostics.workspaceName || 'Workspace context'} · {msg.contextDiagnostics.queriedCollections?.length ?? msg.contextDiagnostics.collectionCount} collections checked
                    </summary>
                    <div className="mt-2 grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                      {Object.entries(msg.contextDiagnostics.collections).map(([name, item]) => (
                        <div key={name} className="flex items-center justify-between gap-2 rounded-lg bg-white border border-zinc-200 px-2 py-1.5">
                          <span className="font-medium">{name.replaceAll('_', ' ')}</span>
                          <span className={item.status === 'unavailable' ? 'text-rose-700' : item.status === 'truncated' ? 'text-amber-700' : 'text-zinc-500'}>
                            {item.status} · {item.count}
                          </span>
                        </div>
                      ))}
                    </div>
                    <p className="mt-2 text-zinc-500">
                      {msg.contextDiagnostics.totalRecords} records included · {msg.contextDiagnostics.unavailableCollections} unavailable · {msg.contextDiagnostics.truncatedCollections} sampled. Only this workspace is used.
                    </p>
                  </details>
                )}

                {/* Quick actions for Moses replies */}
                {isMoses && (
                  <div className="flex items-center gap-3 mt-3 pt-2 border-t border-zinc-200 text-[10px] text-zinc-500">
                    <button
                      onClick={() => handleCopy(msg.text, msg.id)}
                      className="hover:text-black flex items-center gap-1 transition-colors cursor-pointer"
                    >
                      {copiedId === msg.id ? <Check size={11} className="text-emerald-600" /> : <Copy size={11} />}
                      <span>{copiedId === msg.id ? 'Copied' : 'Copy'}</span>
                    </button>
                    <button
                      onClick={() => handleSpeak(msg.spokenReply || msg.text)}
                      className="hover:text-black flex items-center gap-1 transition-colors cursor-pointer"
                    >
                      <Volume2 size={11} />
                      <span>Speak</span>
                    </button>
                  </div>
                )}
              </div>
            </div>
          );
        })}

        {/* Thinking Indicator */}
        {isProcessing && (
          <div className="flex items-center gap-2.5 p-3 rounded-2xl bg-zinc-50 border border-zinc-200 text-zinc-700 max-w-md animate-pulse">
            <Cpu size={16} className="text-zinc-900 animate-spin" />
            <span className="text-xs font-medium">Moses is synthesizing response...</span>
          </div>
        )}

        <div ref={messagesEndRef} />
      </div>

      {/* Quick Prompt Bar & Input */}
      <div className="mt-4 pt-2">
        <div className="flex items-center gap-1.5 overflow-x-auto pb-2 scrollbar-none text-[11px]">
          <span className="text-[10px] text-zinc-400 uppercase font-semibold shrink-0">SUGGESTIONS:</span>
          {quickPrompts.map((qp, i) => (
            <button
              key={i}
              onClick={() => {
                playCyberSound('click');
                onSendMessage(qp);
              }}
              className="shrink-0 px-3 py-1.5 rounded-full bg-zinc-100 hover:bg-zinc-200 border border-zinc-200 text-zinc-700 hover:text-black transition-all text-xs flex items-center gap-1.5 cursor-pointer font-medium"
            >
              <Zap size={10} className="text-zinc-500" />
              <span>{qp}</span>
            </button>
          ))}
        </div>

        {voiceStatus && <p className={`mb-2 px-2 text-[11px] font-medium ${isListening ? 'text-rose-600 animate-pulse' : hasRecordedAudio ? 'text-emerald-700' : isTranscribing ? 'text-zinc-500' : 'text-rose-600'}`}>{voiceStatus}</p>}

        {/* Input Form */}
        <form
          onSubmit={handleSubmit}
          className="relative flex items-center rounded-2xl bg-white border border-zinc-300 p-1.5 shadow-2xs focus-within:border-black focus-within:ring-1 focus-within:ring-black transition-all"
        >
          <div className="pl-3 pr-2 text-zinc-400">
            <Terminal size={17} />
          </div>

          <textarea
            rows={1}
            value={voiceTranscript || inputVal}
            onChange={(e) => voiceTranscript ? onVoiceTranscriptChange(e.target.value) : setInputVal(e.target.value)}
            placeholder={isListening ? "Listening... your words will appear here" : isTranscribing ? "Preparing your message..." : "Ask Moses anything or type a directive..."}
            className="flex-1 min-h-10 max-h-32 resize-y bg-transparent py-2.5 px-2 text-xs sm:text-sm text-zinc-900 placeholder:text-zinc-400 focus:outline-none font-medium"
          />

          <div className="flex items-center gap-1.5 pr-1">
            <div className="flex items-center rounded-xl bg-zinc-100 border border-zinc-200 p-0.5" aria-label="Voice input mode">
              <button type="button" onClick={() => onToggleVoiceMode(false)} disabled={isListening || isTranscribing || isProcessing} className={`px-2 py-1.5 rounded-lg text-[10px] font-semibold transition-all disabled:opacity-50 ${!isLiveMode ? 'bg-white text-zinc-900 shadow-sm' : 'text-zinc-500 hover:text-zinc-900'}`}>Record</button>
              <button type="button" onClick={() => onToggleVoiceMode(true)} disabled={isListening || isTranscribing || isProcessing} className={`px-2 py-1.5 rounded-lg text-[10px] font-semibold transition-all disabled:opacity-50 ${isLiveMode ? 'bg-white text-zinc-900 shadow-sm' : 'text-zinc-500 hover:text-zinc-900'}`}>Live</button>
            </div>
            <button
              type="button"
              onClick={() => {
                playCyberSound('click');
                onToggleVoice();
              }}
              className={`p-2.5 rounded-xl border transition-all cursor-pointer ${
                isListening
                  ? 'bg-emerald-50 border-emerald-300 text-emerald-700 animate-pulse'
                  : 'bg-zinc-100 border-zinc-200 text-zinc-600 hover:bg-zinc-200'
              }`}
              title={isListening ? "Stop recording" : "Record a voice message"}
              disabled={isTranscribing || isProcessing}
            >
              {isListening ? <Mic size={15} /> : <MicOff size={15} />}
            </button>

            <button
              type="submit"
              aria-label="Ask MOSES"
              disabled={(!inputVal.trim() && !voiceTranscript.trim()) || isProcessing || isTranscribing || isListening}
              className="p-2.5 rounded-xl bg-black hover:bg-zinc-800 text-white disabled:opacity-30 disabled:cursor-not-allowed transition-all shadow-xs cursor-pointer"
            >
              {isTranscribing ? <span className="text-[10px] font-semibold px-1">...</span> : <Send size={15} />}
              
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
