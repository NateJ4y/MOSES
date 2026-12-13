'use client';

import React, { useState, useEffect, useCallback, useRef, useMemo, useSyncExternalStore } from 'react';

const persistenceQueues = new Map<string, Promise<void>>();
import { NavSection, Lead, StrategicWarning, ChatMessage, LeadStatus, DigitalOpsProject, EmailMessage, ClientDNA, OutreachRecord, ActivityRecord } from './types';
import { Header } from './components/Header';
import { Sidebar } from './components/Sidebar';
import { RightIntelligencePanel } from './components/RightIntelligencePanel';
import { CommandPalette } from './components/CommandPalette';
import { FollowUpComposer } from './components/follow-ups/FollowUps';
import { buildLeadPriorities, localCalendarDate } from './lib/lead-priority';
import { commandChats, commandChatMessages, commandPromptThread } from './lib/command-chats';
import { readCommandIntent } from './lib/workspace/command-intent';
import { matchFollowUpCommand } from './lib/follow-up';
import { BootSequence } from './components/BootSequence';

// Views
import { HomeView } from './components/views/HomeView';
import { CommandFeedView } from './components/views/CommandFeedView';
import { BusinessDevView } from './components/views/BusinessDevView';
import { LeadsView } from './components/views/LeadsView';
import { OutreachView } from './components/views/OutreachView';
import { EmailView } from './components/views/EmailView';
import { WhatsAppView } from './components/views/WhatsAppView';
import { ResearchView } from './components/views/ResearchView';
import { SystemsView } from './components/views/SystemsView';
import { DigitalOpsView } from './components/views/DigitalOpsView';
import { KnowledgeView } from './components/views/KnowledgeView';
import { MemoryView } from './components/views/MemoryView';
import { SettingsView } from './components/views/SettingsView';
import { ClientDNAView } from './components/views/ClientDNAView';

// Audio & Speech
import { playCyberSound } from './utils/audio';
import { getPlayback, observePlayback, speakText, startSpeechRecognition, stopSpeechRecognition, stopSpeaking, unlockDeepVoice } from './utils/speech';
import { createClient as createSupabaseClient } from './lib/supabase/client';
import { createHydratedWriteGuard } from './lib/db/hydrated-write-guard';

// Startup voice line: exactly one short announcement per completed interface boot.
const LAST_GREETING_HOUR_KEY = 'moses.last-greeting-hour';
let lastGreetedHourInMemory: string | null = null;

function getStartupAnnouncement(profileName: string): string {
  const name = profileName.trim() || 'there';
  const now = new Date();
  const hourKey = [
    now.getFullYear(),
    String(now.getMonth() + 1).padStart(2, '0'),
    String(now.getDate()).padStart(2, '0'),
    String(now.getHours()).padStart(2, '0')
  ].join('-');

  const greetingStorageKey = `${LAST_GREETING_HOUR_KEY}.${profileName.trim().toLowerCase() || 'guest'}`;
  let lastGreetingHour = lastGreetedHourInMemory === `${greetingStorageKey}:${hourKey}` ? hourKey : null;
  try {
    lastGreetingHour = window.localStorage.getItem(greetingStorageKey) || lastGreetingHour;
  } catch {
    // Fall back to the in-memory guard when browser storage is unavailable.
  }

  if (lastGreetingHour !== hourKey) {
    lastGreetedHourInMemory = `${greetingStorageKey}:${hourKey}`;
    try {
      window.localStorage.setItem(greetingStorageKey, hourKey);
    } catch {
      // The in-memory guard still prevents duplicate announcements in this app instance.
    }

    const hour = now.getHours();
    if (hour < 12) return `Morning, ${name}. Good to have you back.`;
    if (hour < 17) return `Afternoon, ${name}. Good to have you back.`;
    return `Evening, ${name}. Good to have you back.`;
  }

  const lightLines = [
    'You are back. The to-do list was starting to feel confident.',
    'Welcome back. Let us make progress before another tab gets opened.',
    'Good to have you here. One clear move beats twelve open tabs.',
    'Back at it. I will keep the drama low and the output high.'
  ];

  const lightLine = lightLines[Math.floor(Math.random() * lightLines.length)];
  return `${name}, ${lightLine.charAt(0).toLowerCase()}${lightLine.slice(1)}`;
}

export function App() {
  const [activeSection, setActiveSection] = useState<NavSection>('COMMAND');
  const [profileName, setProfileName] = useState('');
  const [profileLoading, setProfileLoading] = useState(true);
  const [needsNameSetup, setNeedsNameSetup] = useState(false);
  const [nameDraft, setNameDraft] = useState('');
  const [savingName, setSavingName] = useState(false);
  const [nameSetupError, setNameSetupError] = useState('');
  const [isHomeMode, setIsHomeMode] = useState<boolean>(true);
  const leadWorkspace = useRef<string | null>(null);
  const [leads, setLeads] = useState<Lead[]>([]);
  const [warnings, setWarnings] = useState<StrategicWarning[]>([]);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [selectedChat, setSelectedChat] = useState<string | null>(null);
  const [chatSaveError, setChatSaveError] = useState('');
  const [chatLoadError, setChatLoadError] = useState('');
  const recentChats = useMemo(() => commandChats(messages), [messages]);
  const currentChat = selectedChat;
  const currentChatMessages = useMemo(() => currentChat ? commandChatMessages(messages, currentChat) : [], [messages, currentChat]);
  const sendingCommand = useRef(false);
  const startupAnnouncementPlayedRef = useRef(false);
  const voicePlayback = useSyncExternalStore(observePlayback,getPlayback,getPlayback);

  // The preferred name is stored in this authenticated Supabase user's metadata.
  // Existing accounts without one are prompted once after their next sign-in.
  useEffect(() => {
    let cancelled = false;
    const loadProfile = async () => {
      try {
        const supabase = createSupabaseClient();
        const { data: { user }, error } = await supabase.auth.getUser();
        if (error) throw error;
        if (cancelled) return;
        if (user) {
          const savedName = typeof user.user_metadata?.moses_name === 'string'
            ? user.user_metadata.moses_name.trim()
            : '';
          const suggestedName = typeof user.user_metadata?.full_name === 'string'
            ? user.user_metadata.full_name.trim().split(/\s+/)[0]
            : typeof user.user_metadata?.name === 'string'
              ? String(user.user_metadata.name).trim().split(/\s+/)[0]
              : '';
          if (savedName) {
            setProfileName(savedName);
            setNeedsNameSetup(false);
          } else {
            setNameDraft(suggestedName);
            setNeedsNameSetup(true);
          }
        }
      } catch (error) {
        console.error('MOSES profile could not be loaded:', error);
      } finally {
        if (!cancelled) setProfileLoading(false);
      }
    };
    void loadProfile();
    return () => { cancelled = true; };
  }, []);

  const handleSaveProfileName = async () => {
    const cleanName = nameDraft.trim().replace(/\s+/g, ' ');
    if (!cleanName || cleanName.length > 40) {
      setNameSetupError('Enter a name between 1 and 40 characters.');
      return;
    }
    setSavingName(true);
    setNameSetupError('');
    try {
      const supabase = createSupabaseClient();
      const { data: { user }, error: userError } = await supabase.auth.getUser();
      if (userError || !user) throw userError || new Error('Your session has expired. Please sign in again.');
      const { error } = await supabase.auth.updateUser({ data: { moses_name: cleanName } });
      if (error) throw error;
      setProfileName(cleanName);
      setNeedsNameSetup(false);
    } catch (error) {
      setNameSetupError(error instanceof Error ? error.message : 'Could not save your name. Please try again.');
    } finally {
      setSavingName(false);
    }
  };
  const [deliveryProjectId, setDeliveryProjectId] = useState<string | null>(null);
  const [projects, setProjects] = useState<DigitalOpsProject[]>([]);
  const currentLeads = useMemo(() => leads.filter(lead => !lead.archivedAt), [leads]);
  const currentProjects = useMemo(() => projects.filter(project => !project.archivedAt), [projects]);
  const [emails, setEmails] = useState<EmailMessage[]>([]);
  const [clientDNA, setClientDNA] = useState<ClientDNA[]>([]);
  const profileWorkspace = useRef<string | null>(null);
  const profileSaving = useRef(false);
  const [profileBusy, setProfileBusy] = useState(false);
  const [profileError, setProfileError] = useState('');
  const [outreach, setOutreach] = useState<OutreachRecord[]>([]);
  const outreachWorkspace = useRef<string | null>(null);
  const scopedOutreach = leadWorkspace.current && outreachWorkspace.current === leadWorkspace.current ? outreach : undefined;
  const priorities = useMemo(() => buildLeadPriorities(leads, scopedOutreach ?? []), [leads, scopedOutreach]);
  const [activities, setActivities] = useState<ActivityRecord[]>([]);
  const [outreachWriteError, setOutreachWriteError] = useState<string | null>(null);
  const [followUpDraft, setFollowUpDraft] = useState<{ key: string; leadId?: string; dueDate?: string } | null>(null);
  const [dossierTargetLeadId,setDossierTargetLeadId] = useState<string | null>(null);
  const [outreachTargetLead, setOutreachTargetLead] = useState<Lead | null>(null);

  // AI & Voice State
  const [aiState, setAiState] = useState<'IDLE' | 'LISTENING' | 'THINKING' | 'RESPONDING'>('IDLE');
  const [isListening, setIsListening] = useState<boolean>(false);
  const [isLiveMode, setIsLiveMode] = useState<boolean>(false);
  const [voiceStatus, setVoiceStatus] = useState<string>('');
  const [voiceTranscript, setVoiceTranscript] = useState<string>('');
  const [isTranscribing, setIsTranscribing] = useState<boolean>(false);
  const [isProcessing, setIsProcessing] = useState<boolean>(false);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<BlobPart[]>([]);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const isStartingRecordingRef = useRef(false);

  useEffect(() => {
    return () => {
      mediaRecorderRef.current?.stop();
      mediaStreamRef.current?.getTracks().forEach(track => track.stop());
    };
  }, []);


  // UI state
  const [isCommandPaletteOpen, setIsCommandPaletteOpen] = useState<boolean>(false);
  useEffect(() => {
    const toggleSearch = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing || event.repeat || event.altKey || event.shiftKey ||
          !(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== 'k') return;
      event.preventDefault();
      setIsCommandPaletteOpen(open => !open);
    };
    document.addEventListener('keydown', toggleSearch);
    return () => document.removeEventListener('keydown', toggleSearch);
  }, []);

  const [isRightPanelOpen, setIsRightPanelOpen] = useState<boolean>(false);
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState<boolean>(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState<boolean>(false);
  const [soundEnabled, setSoundEnabled] = useState<boolean>(true);
  const hydrationGuard = useRef(createHydratedWriteGuard());
  const [hydratedCollections, setHydratedCollections] = useState<Set<string>>(new Set());
  const [leadLoadError, setLeadLoadError] = useState<string | null>(null);
  const [leadWriteError, setLeadWriteError] = useState<string | null>(null);
  const [leadSaveStatus, setLeadSaveStatus] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const leadSaving = useRef(false);
  const projectWorkspace = useRef<string | null>(null);
  const projectSaving = useRef(false);
  const projectRequest = useRef(0);
  const [projectWriteError, setProjectWriteError] = useState<string | null>(null);
  const [projectSaveStatus, setProjectSaveStatus] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const [isBooting, setIsBooting] = useState(true);
  const [isOnline, setIsOnline] = useState(false);

  // Play startup sound on initial interaction
  useEffect(() => {
    const handleFirstClick = () => {
      playCyberSound('boot');
      window.removeEventListener('click', handleFirstClick);
    };
    window.addEventListener('click', handleFirstClick);
    return () => window.removeEventListener('click', handleFirstClick);
  }, []);

  const collectionForKey = (key: string) => ({
    'moses.leads.v1': 'leads',
    'moses.projects.v1': 'projects',
    'moses.emails.v1': 'emails',
    'moses.clientDNA.v1': 'client_dna',
    'moses.outreach.v1': 'outreach',
    'moses.activities.v1': 'activities'
  } as const)[key];

  const persist = useCallback(async (key: string, value: unknown, resetIntent = false) => {
    const collection = collectionForKey(key);
    if (!collection) return;
    const previous = persistenceQueues.get(key) ?? Promise.resolve();
    const next = previous.then(async () => {
      try {
        if (collection === 'leads') setLeadSaveStatus('saving');
        if (collection === 'projects') setProjectSaveStatus('saving');
        const response = await fetch('/api/data?collection=' + collection, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json', ...(resetIntent ? { 'X-Moses-Reset-Intent': 'workspace-record-reset' } : {}) },
          body: JSON.stringify(value)
        });
        if (!response.ok) {
          const body = await response.json().catch(() => ({}));
          throw new Error(body?.error || `Database write failed (${response.status}).`);
        }
        if (collection === 'leads') { setLeadWriteError(null); setLeadSaveStatus('saved'); }
        if (collection === 'projects') { setProjectWriteError(null); setProjectSaveStatus('saved'); }
        if (collection === 'outreach' || collection === 'activities') setOutreachWriteError(null);
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Database write failed.';
        console.error('MOSES database write failed:', error);
        if (collection === 'leads') { setLeadWriteError(message); setLeadSaveStatus('error'); }
        if (collection === 'projects') { setProjectWriteError(message); setProjectSaveStatus('error'); }
        if (collection === 'outreach' || collection === 'activities') setOutreachWriteError(message);
      }
    });
    persistenceQueues.set(key, next);
    await next;
    if (persistenceQueues.get(key) === next) persistenceQueues.delete(key);
  }, []);

  // Wipe all records handler (Default OS Mode)
  const handleWipeAllRecords = useCallback(() => {
    setLeads([]);
    setWarnings([]);
    setProjects([]);
    setEmails([]);
    setClientDNA([]);
    setOutreach([]);
    setActivities([]);
    void Promise.all([persist('moses.leads.v1', [], true), persist('moses.projects.v1', [], true), persist('moses.emails.v1', [], true), persist('moses.clientDNA.v1', [], true), persist('moses.outreach.v1', []), persist('moses.activities.v1', [])]);
    setOutreachTargetLead(null);
    playCyberSound('boot');
  }, []);

  // Phase 2: hydrate real records from the persistent database. No demo/sample records are loaded.
  // Each collection hydrates independently so one broken table can never wipe another table.
  useEffect(() => {
    let cancelled = false;
    const collections = ['leads', 'projects', 'emails', 'messages', 'client_dna', 'outreach', 'activities'] as const;

    const load = async () => {
      const results = await Promise.allSettled(collections.map(async (collection) => {
        const response = await fetch('/api/data?collection=' + collection, { cache: 'no-store' });
        const body = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(collection + ': ' + (body?.error || `Database read failed (${response.status}).`));
        if (!Array.isArray(body.records)) throw new Error(collection + ': The database returned an invalid records payload.');
        return { collection, records: body.records, workspaceId: typeof body.workspaceId === 'string' ? body.workspaceId : null };
      }));

      if (cancelled) return;

      const ready = new Set<string>();
      results.forEach((result, index) => {
        const collection = collections[index];
        if (result.status === 'fulfilled') {
          ready.add(collection);
          const records = result.value.records;
          hydrationGuard.current.hydrate(collection, records);
          if (collection === 'leads') { leadWorkspace.current = result.value.workspaceId; setLeads(records as Lead[]); }
          if (collection === 'projects') {
            projectWorkspace.current = result.value.workspaceId;
            setProjects(records as DigitalOpsProject[]);
          }
          if (collection === 'emails') setEmails(records as EmailMessage[]);
          if (collection === 'messages') setMessages(records as ChatMessage[]);
          if (collection === 'client_dna') {
            profileWorkspace.current = result.value.workspaceId;
            setClientDNA(records as ClientDNA[]);
          }
          if (collection === 'outreach') { outreachWorkspace.current = result.value.workspaceId; setOutreach(records as OutreachRecord[]); }
          if (collection === 'activities') setActivities(records as ActivityRecord[]);
        } else {
          if (collection === 'messages') setChatLoadError('Could not load saved chats. Refresh to try again.');
          console.warn('MOSES database hydration failed:', result.reason);
        }
      });
      setHydratedCollections(ready);
      const leadResult = results[0];
      if (leadResult.status === 'fulfilled') setLeadLoadError(null);
      else setLeadLoadError(leadResult.reason instanceof Error ? leadResult.reason.message : 'Could not load leads from the database.');
    };

    void load();
    return () => { cancelled = true; };
  }, []);

  useEffect(() => { if (hydratedCollections.has('outreach') && hydrationGuard.current.changed('outreach', outreach)) void persist('moses.outreach.v1', outreach); }, [outreach, persist, hydratedCollections]);
  useEffect(() => { if (hydratedCollections.has('activities') && hydrationGuard.current.changed('activities', activities)) void persist('moses.activities.v1', activities); }, [activities, persist, hydratedCollections]);
  // Strategic warnings are derived only from real records.
  useEffect(() => {
    const next: StrategicWarning[] = [];
    const now = new Date();
    const overdue = currentLeads.filter(l => priorities.get(l.id)?.bucket === 'FOLLOW_UP_DUE' && priorities.get(l.id)?.due === 'overdue');
    if (overdue.length) {
      next.push({
        id: 'derived-follow-up-overdue',
        title: 'FOLLOW-UP ATTENTION',
        code: 'FOLLOW_UP_OVERDUE',
        severity: 'HIGH',
        description: `${overdue.length} real lead record(s) indicate follow-up attention is required.`,
        recommendation: 'Review the affected lead records and complete or reschedule the next action.'
      });
    }
    const activeProjects = currentProjects.filter(p => ['DISCOVERY','IN_PROGRESS','REVIEW'].includes(p.status));
    if (activeProjects.length >= 4) {
      next.push({
        id: 'derived-capacity-risk',
        title: 'CAPACITY RISK',
        code: 'CAPACITY_RISK',
        severity: 'HIGH',
        description: `${activeProjects.length} active project records are currently in delivery.`,
        recommendation: 'Review workload before accepting another high-touch build.'
      });
    }
    if (activeProjects.some(p => p.capacityImpact === 'HIGH')) {
      next.push({
        id: 'derived-project-capacity',
        title: 'HIGH-SCOPE PROJECT',
        code: 'CAPACITY_RISK',
        severity: 'MEDIUM',
        description: 'At least one real project is marked HIGH capacity impact.',
        recommendation: 'Review scope, deadline and task load before committing additional work.'
      });
    }
    setWarnings(next);
    void now;
  }, [currentLeads, currentProjects, priorities]);

  // No demo/sample loading is permitted.

  // Live mode is an additional path; the existing Record mode remains unchanged.
  const handleToggleVoice = useCallback(async () => {
    if (isLiveMode) {
      if (isListening) {
        setVoiceStatus('Stopping live transcription…');
        stopSpeechRecognition();
        return;
      }

      if (isStartingRecordingRef.current || isTranscribing || isProcessing) return;
      stopSpeaking();
      setVoiceTranscript('');
      setVoiceStatus('Starting live transcription…');

      const started = startSpeechRecognition(
        (transcript) => {
          setVoiceTranscript(transcript);
          setVoiceStatus('Live transcription · speak naturally, then press the mic to stop.');
        },
        () => {
          setIsListening(false);
          setAiState('IDLE');
          setVoiceStatus('Live transcript ready · review or edit the text before sending.');
        },
        (error) => {
          setIsListening(false);
          setAiState('IDLE');
          const message = error === 'not-allowed' || error === 'service-not-allowed'
            ? 'Microphone permission was blocked. Check Brave site permissions and try again.'
            : error === 'audio-capture'
              ? 'The microphone could not be accessed. Check that it is connected and not in use by another app.'
              : `Live transcription stopped: ${error}`;
          setVoiceStatus(message);
        }
      );

      if (started) {
        setIsListening(true);
        setAiState('LISTENING');
        setVoiceStatus('Live transcription · your words will appear as you speak. Press the mic to stop.');
        playCyberSound('blip');
      }
      return;
    }

    const recorder = mediaRecorderRef.current;

    if (recorder && recorder.state === 'recording') {
      setVoiceStatus('Stopping recording · preparing transcription…');
      recorder.stop();
      return;
    }

    if (isStartingRecordingRef.current || isTranscribing || isProcessing) return;
    stopSpeaking();
    isStartingRecordingRef.current = true;
    setVoiceTranscript('');
    setVoiceStatus('Requesting microphone access…');

    try {
      if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
        throw new Error('Audio recording is not supported in this browser. Please try Chrome or update Brave.');
      }

      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      mediaStreamRef.current = stream;

      const mimeType = [
        'audio/webm;codecs=opus',
        'audio/webm',
        'audio/mp4',
        'audio/ogg;codecs=opus'
      ].find(type => MediaRecorder.isTypeSupported(type));

      const activeRecorder = mimeType
        ? new MediaRecorder(stream, { mimeType })
        : new MediaRecorder(stream);

      audioChunksRef.current = [];
      mediaRecorderRef.current = activeRecorder;

      activeRecorder.ondataavailable = (event: BlobEvent) => {
        if (event.data && event.data.size > 0) audioChunksRef.current.push(event.data);
      };

      activeRecorder.onerror = () => {
        setVoiceStatus('Recording failed. Please try again.');
        setIsListening(false);
        setAiState('IDLE');
        stream.getTracks().forEach(track => track.stop());
        mediaStreamRef.current = null;
        mediaRecorderRef.current = null;
      };

      activeRecorder.onstop = async () => {
        stream.getTracks().forEach(track => track.stop());
        mediaStreamRef.current = null;
        mediaRecorderRef.current = null;

        const audioBlob = new Blob(audioChunksRef.current, {
          type: activeRecorder.mimeType || 'audio/webm'
        });
        audioChunksRef.current = [];
        setIsListening(false);
        setAiState('IDLE');

        if (!audioBlob.size) {
          setVoiceStatus('No audio was captured. Please record again.');
          return;
        }

        setIsTranscribing(true);
        setVoiceStatus('Recording saved · transcribing your speech…');

        try {
          const extension = audioBlob.type.includes('mp4') ? 'mp4'
            : audioBlob.type.includes('ogg') ? 'ogg' : 'webm';
          const formData = new FormData();
          formData.append('file', new File([audioBlob], `moses-recording.${extension}`, { type: audioBlob.type }));

          const response = await fetch('/api/transcribe', {
            method: 'POST',
            body: formData
          });
          const result = await response.json().catch(() => ({}));
          if (!response.ok) {
            throw new Error(result?.error || `Transcription failed (${response.status}).`);
          }
          const transcript = typeof result.text === 'string' ? result.text.trim() : '';
          if (!transcript) throw new Error('No speech was detected. Please record again.');

          setVoiceTranscript(transcript);
          setVoiceStatus('Transcription complete · review or edit the text before sending.');
        } catch (error) {
          const message = error instanceof Error ? error.message : 'Could not transcribe this recording.';
          setVoiceStatus(message);
        } finally {
          setIsTranscribing(false);
        }
      };

      activeRecorder.start();
      setIsListening(true);
      setAiState('LISTENING');
      setVoiceStatus('Recording · click the microphone again when you are finished.');
      playCyberSound('blip');
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Could not start microphone recording.';
      setVoiceStatus(message);
      setIsListening(false);
      setAiState('IDLE');
      mediaStreamRef.current?.getTracks().forEach(track => track.stop());
      mediaStreamRef.current = null;
    } finally {
      isStartingRecordingRef.current = false;
    }
  }, [isLiveMode, isListening, isTranscribing, isProcessing]);

  const handleToggleVoiceMode = (live: boolean) => {
    if (isListening || isTranscribing || isProcessing) return;
    setIsLiveMode(live);
    setVoiceTranscript('');
    setVoiceStatus(live
      ? 'Live mode selected · words will appear as you speak.'
      : 'Record mode selected · stop to transcribe, then review before sending.');
  };

  const handleSendVoice = async () => {
    const spokenMessage = voiceTranscript.trim();
    if (!spokenMessage || isProcessing || isTranscribing || isListening) return;
    setVoiceStatus('');
    playCyberSound('send');
    if (await handleExecutePrompt(spokenMessage)) setVoiceTranscript('');
  };

  const openCommandChat = (id: string) => {
    stopSpeaking();
    setSelectedChat(id);
    setFollowUpDraft(null);
    setVoiceTranscript('');
    setVoiceStatus('');
    setChatSaveError('');
  };

  const appendCommandMessage = async (message: ChatMessage) => {
    const response = await fetch('/api/data?collection=messages', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(message),
    });
    const saved = await response.json().catch(() => null);
    if (!response.ok || !saved?.recordKey || !Array.isArray(saved.result) ||
        !saved.result.some((row: { record_key?: string }) => row.record_key === saved.recordKey)) {
      throw new Error('The database did not confirm this message.');
    }
    setMessages(prev => [...prev.filter(row => row.id !== saved.recordKey), { ...message, id: saved.recordKey }]);
  };

  // Execute Prompt / Chat with Moses
  const handleExecutePrompt = async (promptText: string) => {
    if (!promptText.trim() || sendingCommand.current) return false;
    sendingCommand.current = true;
    setChatSaveError('');
    const threadId = commandPromptThread(selectedChat, activeSection === 'COMMAND' && !isHomeMode);
    if (selectedChat !== threadId) {
      stopSpeaking();
      setSelectedChat(threadId);
      setFollowUpDraft(null);
    }

    // Switch to Command stream view
    setIsHomeMode(false);
    setActiveSection('COMMAND');
    setIsProcessing(true);
    setAiState('THINKING');

    const userMsgId = `usr-${crypto.randomUUID()}`;
    const timestamp = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

    const newUserMsg: ChatMessage = {
      id: userMsgId,
      threadId,
      createdAt: new Date().toISOString(),
      sender: 'NATE',
      text: promptText,
      timestamp
    };

    try {
      await appendCommandMessage(newUserMsg);
    } catch {
      setChatSaveError('Your message was not saved or sent to MOSES. Try again when the connection is available.');
      sendingCommand.current = false;
      setIsProcessing(false);
      setAiState('IDLE');
      return false;
    }
    setVoiceStatus('');
    const workspaceAction = readCommandIntent(promptText);
    if (workspaceAction) {
      let opening: {screen:'LEADS'|'OUTREACH'; lead:Lead} | undefined;
      const isLeadAction = ['set-lead-next-action','create-lead','edit-lead-detail','open-lead-view','set-lead-archive','qualify-lead'].includes(workspaceAction.kind);
      const explainsPriority = workspaceAction.kind === 'explain-lead-priority';
      const failure = explainsPriority ? 'MOSES could not read the current priority. Nothing was changed.' : workspaceAction.kind === 'open-lead-view' ? 'MOSES could not open that lead right now.' : isLeadAction
        ? 'MOSES could not confirm this lead update. Check Leads before issuing a new command.'
        : 'MOSES could not confirm the save. Check Digital Operations before trying again.';
      let text = failure;
      const workspaceId = isLeadAction || explainsPriority ? leadWorkspace.current : projectWorkspace.current || profileWorkspace.current;
      if (!workspaceId) text = 'This workspace has not finished loading. Nothing was changed.';
      else {
        const payload = { message:promptText, workspaceId, ...(isLeadAction ? { operationId:userMsgId.slice(4) } : {}), ...(explainsPriority ? { calendarDate:localCalendarDate() } : {}) };
        const submit = async (recoverOnly = false) => {
          const response = await fetch('/api/command/actions', {
            method:'POST', headers:{ 'Content-Type':'application/json' },
            body:JSON.stringify(recoverOnly ? { ...payload, recoverOnly:true } : payload),
            signal:AbortSignal.timeout(recoverOnly ? 7000 : 12000),
          });
          return { response, result:await response.json().catch(() => null) };
        };
        let outcome: Awaited<ReturnType<typeof submit>> | undefined;
        try { outcome = await submit(); } catch { /* Recover below, without issuing a new write. */ }
        if ((workspaceAction.kind === 'set-lead-next-action' || workspaceAction.kind === 'create-lead') &&
            (!outcome?.result || outcome.response.status >= 500)) {
          try { outcome = await submit(true); } catch { /* Keep the unconfirmed result. */ }
        }
        const result = outcome?.result;
        if (typeof result?.message === 'string') text = result.message;
        if (outcome?.response.ok && result?.touched?.includes('projects')) void refreshProjects();
        if (isLeadAction && outcome?.response.ok && typeof result?.leadId === 'string') {
          const leadId = result.leadId;
          // Read the current record, never apply the historical value from a recovered receipt.
          try {
            const refresh = await fetch('/api/data?collection=leads', {cache:'no-store',signal:AbortSignal.timeout(6000)});
            const body = await refresh.json().catch(() => null);
            if (refresh.ok && body?.workspaceId === workspaceId && leadWorkspace.current === workspaceId && Array.isArray(body.records)) {
              const saved = (body.records as Lead[]).find(lead => lead.id === leadId);
              if (saved?.leadVersion) setLeads(previous => previous.some(lead => lead.id === leadId)
                ? previous.map(lead => lead.id === leadId && (!lead.leadVersion || Date.parse(lead.leadVersion) < Date.parse(saved.leadVersion!)) ? saved : lead)
                : [saved, ...previous]);
              if (workspaceAction.kind==='set-lead-archive' && saved?.archivedAt) {
                setOutreachTargetLead(previous => previous?.id === leadId ? null : previous);
                setDossierTargetLeadId(previous => previous === leadId ? null : previous);
              }
              if (workspaceAction.kind==='open-lead-view' && saved && !saved.archivedAt && result.screen===workspaceAction.screen) {
                opening={screen:workspaceAction.screen,lead:saved};
              }
            }
          } catch { if (workspaceAction.kind!=='open-lead-view') text += ' Reload Leads to see the current record.'; }
          if (workspaceAction.kind==='open-lead-view') text=opening
            ? `Opened ${opening.screen==='LEADS' ? 'the dossier' : 'Outreach'} for “${opening.lead.business}”. No message was sent.` : failure;
        }
      }
      const receipt: ChatMessage = {
        id: `moses-${crypto.randomUUID()}`, threadId, createdAt: new Date().toISOString(),
        sender: 'MOSES', text, timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      };
      try { await appendCommandMessage(receipt); }
      catch {
        setMessages(prev => [...prev, receipt]);
        setChatSaveError('The action result is visible here, but its chat receipt was not saved.');
      }
      sendingCommand.current = false;
      setIsProcessing(false);
      setAiState('IDLE');
      if (opening && leadWorkspace.current === workspaceId) {
        if (opening.screen==='LEADS') setDossierTargetLeadId(opening.lead.id);
        else setOutreachTargetLead(opening.lead);
        setActiveSection(opening.screen);
      }
      void speakText(text);
      return true;
    }
    const followUp = matchFollowUpCommand(promptText);
    if (followUp) {
      const matches = currentLeads.filter(lead => lead.business.trim().toLocaleLowerCase() === followUp.business.toLocaleLowerCase() && lead.contactRestriction !== 'OPT_OUT');
      setFollowUpDraft({ key: crypto.randomUUID(), leadId: matches.length === 1 ? matches[0].id : undefined, dueDate: followUp.dueDate });
      setIsProcessing(false);
      setAiState('IDLE');
      sendingCommand.current = false;
      return true;
    }

    try {
      const response = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: promptText,
          threadId,
          activeSection
        })
      });

      if (!response.ok) {
        throw new Error('API server error');
      }

      const data = await response.json();
      
      const mosesMsg: ChatMessage = {
        id: `moses-${crypto.randomUUID()}`,
        threadId,
        createdAt: new Date().toISOString(),
        sender: 'MOSES',
        text: data.reply || "Got it, skeem. Analyzing the data and preparing the next move.",
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        spokenReply: data.spokenReply,
        intent: data.intent,
        structuredResponse: data.structuredResponse,
        contextDiagnostics: data.contextDiagnostics
      };

      try { await appendCommandMessage(mosesMsg); }
      catch {
        setMessages(prev => [...prev, mosesMsg]);
        setChatSaveError('This reply is visible here but was not saved. Copy it before leaving the page.');
      }
      setAiState('RESPONDING');
      playCyberSound('response');

      // Speak response if voice is active or short
      if (data.reply) {
        speakText(data.spokenReply || data.reply);
      }

      setTimeout(() => {
        setAiState('IDLE');
      }, 3000);

    } catch (err) {
      console.error('Chat error:', err);
      const fallbackMsg: ChatMessage = {
        id: `moses-${crypto.randomUUID()}`,
        threadId,
        createdAt: new Date().toISOString(),
        sender: 'MOSES',
        text: `MOSES Core is unavailable right now. I will not fabricate a business answer to compensate.\\n\\nSTATUS: NOT CONNECTED / ERROR\\n\\nYour local records remain intact. Check the Groq API configuration or server logs, then retry the command.`,
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        intent: 'SYSTEM_ERROR',
        structuredResponse: {
          analysis: 'AI response could not be verified.',
          plan: ['Check GROQ_API_KEY configuration', 'Retry the command', 'Use the relevant OS module directly if urgent'],
          action: 'Reconnect MOSES Core and retry.'
        }
      };
      try { await appendCommandMessage(fallbackMsg); }
      catch {
        setMessages(prev => [...prev, fallbackMsg]);
        setChatSaveError('This reply is visible here but was not saved. Copy it before leaving the page.');
      }
      setAiState('RESPONDING');
      playCyberSound('response');
      setTimeout(() => setAiState('IDLE'), 3000);
    } finally {
      setIsProcessing(false);
      sendingCommand.current = false;
    }
    return true;
  };

  const handleNavigate = (section: NavSection) => {
    playCyberSound('click');
    if (section === 'HOME') {
      setActiveSection('COMMAND');
      setIsHomeMode(true);
      return;
    }
    if (section === 'COMMAND') {
      setIsHomeMode(false);
      setActiveSection('COMMAND');
      return;
    }
    setActiveSection(section);
  };

  const saveLead = async (lead: Lead, create = false) => {
    if (leadSaving.current) return false;
    const workspaceId = leadWorkspace.current;
    if (!workspaceId || (!create && !lead.leadVersion)) {
      setLeadWriteError('Leads have not loaded securely yet. Reload before saving.');
      setLeadSaveStatus('error');
      return false;
    }
    leadSaving.current = true;
    setLeadWriteError(null);
    setLeadSaveStatus('saving');
    try {
      const response = await fetch('/api/data?collection=leads', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ workspaceId, lead, version: create ? null : lead.leadVersion }),
        signal: AbortSignal.timeout(20000),
      });
      const result = await response.json().catch(() => null);
      if (!response.ok || result?.record?.id !== lead.id || typeof result.record.leadVersion !== 'string' ||
          workspaceId !== leadWorkspace.current) {
        throw new Error(result?.error || 'MOSES could not confirm that lead save.');
      }
      const saved = result.record as Lead;
      setLeads(previous => previous.some(item => item.id === saved.id)
        ? previous.map(item => item.id === saved.id ? saved : item) : [saved, ...previous]);
      setLeadSaveStatus('saved');
      return true;
    } catch (error) {
      setLeadWriteError(error instanceof Error && error.name !== 'TimeoutError' ? error.message : 'The save was not confirmed. Reload before retrying.');
      setLeadSaveStatus('error');
      return false;
    } finally {
      leadSaving.current = false;
    }
  };

  const handleUpdateLeadStatus = (leadId: string, newStatus: LeadStatus) => {
    const lead = leads.find(item => item.id === leadId);
    if (!lead) return;
    if (newStatus === 'WON' && lead.paymentVerificationStatus !== 'VERIFIED') {
      setLeadWriteError('Record verified payment in Outreach before marking this lead won.');
      return;
    }
    void saveLead({ ...lead, status: newStatus });
  };

  const handleAddLead = (lead: Lead) => saveLead(lead, true);
  const handleUpdateLead = (lead: Lead) => saveLead(lead);
  const handleToggleLeadArchive = async (leadId: string) => {
    const lead = leads.find(item => item.id === leadId);
    if (!lead || !await saveLead({ ...lead, archivedAt: lead.archivedAt ? undefined : new Date().toISOString() })) return false;
    setOutreachTargetLead(prev => prev?.id === leadId ? null : prev);
    return true;
  };

  const handleSaveClientDNA = async (profile: ClientDNA, create = false) => {
    if (profileSaving.current) return false;
    const workspaceId = profileWorkspace.current;
    if (!workspaceId || (!create && !profile.profileVersion)) {
      setProfileError('Client DNA has not loaded securely. Reload MOSES before saving.');
      return false;
    }
    profileSaving.current = true;
    setProfileBusy(true);
    setProfileError('');
    try {
      const response = await fetch('/api/data?collection=client_dna', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ workspaceId, profile, version: create ? null : profile.profileVersion }),
        signal: AbortSignal.timeout(20000),
      });
      const body = await response.json().catch(() => null);
      if (!response.ok || body?.record?.id !== profile.id || typeof body.record.profileVersion !== 'string') {
        throw new Error(body?.error || 'MOSES could not confirm the profile save.');
      }
      setClientDNA(previous => [body.record as ClientDNA, ...previous.filter(record => record.id !== profile.id)]);
      return true;
    } catch (error) {
      setProfileError(error instanceof Error && error.name !== 'TimeoutError' ? error.message : 'The save was not confirmed. Check your connection and try again.');
      return false;
    } finally {
      profileSaving.current = false;
      setProfileBusy(false);
    }
  };

  const refreshProjects = useCallback(async () => {
    const workspaceId = projectWorkspace.current;
    if (!workspaceId || projectSaving.current) return null;
    const requestId = ++projectRequest.current;
    try {
      const response = await fetch('/api/data?collection=projects', { cache: 'no-store', signal: AbortSignal.timeout(10000) });
      const body = await response.json();
      if (!response.ok || projectRequest.current !== requestId || projectWorkspace.current !== workspaceId ||
          body.workspaceId !== workspaceId || !Array.isArray(body.records)) return null;
      const records = body.records as DigitalOpsProject[];
      setProjects(records);
      return records;
    } catch {
      return null; // Keep the last confirmed in-workspace data if refresh fails.
    }
  }, []);

  useEffect(() => {
    if (!hydratedCollections.has('projects') || !['OUTREACH', 'DIGITAL_OPERATIONS', 'CLIENT_DNA', 'HOME'].includes(activeSection)) return;
    const refresh = () => { if (document.visibilityState === 'visible') void refreshProjects(); };
    refresh();
    window.addEventListener('focus', refresh);
    return () => { window.removeEventListener('focus', refresh); };
  }, [activeSection, hydratedCollections, refreshProjects]);

  const openDeliveryProject = async (projectId: string) => {
    const records = await refreshProjects();
    if (!records?.some(project => project.id === projectId)) {
      throw new Error('Could not open that delivery project. Check the active workspace and try again.');
    }
    setDeliveryProjectId(projectId);
    setActiveSection('DIGITAL_OPERATIONS');
  };

  const saveProject = async (project: DigitalOpsProject, create = false) => {
    if (projectSaving.current) return false;
    const workspaceId = projectWorkspace.current;
    if (!workspaceId || (!create && !project.projectVersion)) {
      setProjectWriteError('Projects have not loaded securely yet. Reload before saving.');
      setProjectSaveStatus('error');
      return false;
    }
    projectSaving.current = true;
    projectRequest.current++;
    setProjectWriteError(null);
    setProjectSaveStatus('saving');
    try {
      const response = await fetch('/api/data?collection=projects', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ workspaceId, project, version: create ? null : project.projectVersion }),
        signal: AbortSignal.timeout(20000),
      });
      const body = await response.json().catch(() => null);
      if (!response.ok || body?.record?.id !== project.id || typeof body.record.projectVersion !== 'string') {
        throw new Error(body?.error || 'The database did not confirm the project save.');
      }
      const saved = body.record as DigitalOpsProject;
      setProjects(previous => previous.some(item => item.id === saved.id)
        ? previous.map(item => item.id === saved.id ? saved : item)
        : [saved, ...previous]);
      setProjectSaveStatus('saved');
      return true;
    } catch (error) {
      setProjectWriteError(error instanceof Error && error.name !== 'TimeoutError' ? error.message : 'The project save was not confirmed. Check your connection and try again.');
      setProjectSaveStatus('error');
      return false;
    } finally {
      projectSaving.current = false;
    }
  };

  const handleNavigateToOutreachWithLead = (lead: Lead) => {
    if (lead.archivedAt) return;
    setOutreachTargetLead(lead);
    setActiveSection('OUTREACH');
    playCyberSound('click');
  };

  const handleToggleSidebar = () => {
    if (window.innerWidth < 1024) {
      setMobileMenuOpen(prev => !prev);
    } else {
      setIsSidebarCollapsed(prev => !prev);
    }
  };

  useEffect(() => {
    window.addEventListener('pointerdown', unlockDeepVoice);
    window.addEventListener('keydown', unlockDeepVoice);
    return () => {
      window.removeEventListener('pointerdown', unlockDeepVoice);
      window.removeEventListener('keydown', unlockDeepVoice);
      stopSpeaking();
    };
  }, []);

  const handleBootComplete = useCallback(() => {
    if (startupAnnouncementPlayedRef.current) return;
    startupAnnouncementPlayedRef.current = true;
    setIsBooting(false);

    setIsOnline(true);
    playCyberSound('online');
    void speakText(getStartupAnnouncement(profileName || 'there'));
  }, [profileName]);

  if (profileLoading) {
    return <div className="min-h-screen bg-black text-white flex items-center justify-center"><div className="text-center"><div className="text-xs tracking-[0.3em] text-zinc-500">MOSES // COALESCE OS</div><p className="mt-4 text-sm text-zinc-400">Preparing your identity...</p></div></div>;
  }

  if (needsNameSetup) {
    return (
      <main className="min-h-screen bg-black text-white flex items-center justify-center p-6">
        <form onSubmit={(event) => { event.preventDefault(); void handleSaveProfileName(); }} className="w-full max-w-md border border-white/10 bg-white/[0.04] p-8">
          <div className="text-xs tracking-[0.3em] text-zinc-500 mb-3">MOSES // PERSONAL IDENTITY</div>
          <h1 className="text-3xl font-semibold tracking-tight">WHAT SHOULD I CALL YOU?</h1>
          <p className="text-sm text-zinc-400 mt-3 leading-relaxed">Let's get your profile set up. Your preferred name will be saved to your account and used in greetings, the interface and our conversations. You only need to do this once.</p>
          <label htmlFor="moses-profile-name" className="block mt-8 mb-2 text-xs font-semibold tracking-wider text-zinc-300">YOUR NAME</label>
          <input id="moses-profile-name" autoFocus autoComplete="given-name" maxLength={40} required value={nameDraft} onChange={event => setNameDraft(event.target.value)} placeholder="e.g. Nate" className="w-full bg-white/[0.06] border border-white/15 px-4 py-3 outline-none focus:border-white/50 text-white" />
          {nameSetupError && <p role="alert" className="text-sm text-red-400 mt-3">{nameSetupError}</p>}
          <button disabled={savingName || !nameDraft.trim()} className="w-full mt-5 bg-white text-black py-3 font-semibold disabled:opacity-50">{savingName ? 'SAVING PROFILE...' : 'SAVE & ENTER MOSES'}</button>
          <p className="mt-4 text-[11px] text-zinc-500">This is stored securely with your signed-in account, not on this device.</p>
        </form>
      </main>
    );
  }

  if (isBooting) {
    return <BootSequence onComplete={handleBootComplete} />;
  }

  return (
    <div className="flex h-dvh w-full bg-white text-zinc-900 overflow-hidden font-sans">
      {/* Desktop & Collapsible Sidebar */}
      <div className="hidden lg:block h-full">
        <Sidebar
          activeSection={activeSection}
          onNavigate={handleNavigate}
          leadsCount={currentLeads.length}
          warningsCount={warnings.length}
          emailsCount={emails.length}
          projectsCount={currentProjects.length}
          isCollapsed={isSidebarCollapsed}
          onToggleCollapse={() => setIsSidebarCollapsed(prev => !prev)}
        />
      </div>

      {/* Mobile Drawer Sidebar with Overlay */}
      {mobileMenuOpen && (
        <div className="lg:hidden fixed inset-0 z-50 flex">
          <div 
            className="fixed inset-0 bg-black/40 backdrop-blur-sm transition-opacity"
            onClick={() => setMobileMenuOpen(false)}
          />
          <div className="relative z-50 h-full w-72 max-w-full">
            <Sidebar
              activeSection={activeSection}
              onNavigate={(s) => {
                handleNavigate(s);
                setMobileMenuOpen(false);
              }}
              leadsCount={currentLeads.length}
              warningsCount={warnings.length}
              emailsCount={emails.length}
              projectsCount={currentProjects.length}
              closeMobileMenu={() => setMobileMenuOpen(false)}
            />
          </div>
        </div>
      )}

      {/* Main Content Area + Header */}
      <div className="flex-1 flex flex-col min-w-0 h-full overflow-hidden bg-radial-grid">
        {/* Header HUD */}
        <Header
          isListening={isListening}
          onToggleVoice={handleToggleVoice}
          onOpenCommandPalette={() => setIsCommandPaletteOpen(true)}
          isCommandPaletteOpen={isCommandPaletteOpen}
          isSidebarCollapsed={isSidebarCollapsed}
          mobileMenuOpen={mobileMenuOpen}
          onToggleSidebar={handleToggleSidebar}
          onToggleMobileMenu={() => setMobileMenuOpen(prev => !prev)}
          isRightPanelOpen={isRightPanelOpen}
          onToggleRightPanel={() => setIsRightPanelOpen(!isRightPanelOpen)}
          isOnline={isOnline}
          profileName={profileName}
          onNavigateHome={() => {
            playCyberSound('click');
            setActiveSection('COMMAND');
            setIsHomeMode(true);
          }}
        />

        {voicePlayback.state !== 'idle' && (
          <div className="flex flex-wrap items-center gap-2 border-b border-zinc-200 bg-white px-4 py-2 text-xs text-zinc-600">
            {voicePlayback.message && <span role="status">{voicePlayback.message}</span>}
            {voicePlayback.state === 'awaiting' && <button type="button" className="rounded border border-zinc-300 px-2 py-1 font-semibold" onClick={unlockDeepVoice}>Enable sound</button>}
            {voicePlayback.state !== 'error' && <button type="button" className="rounded border border-zinc-300 px-2 py-1 font-semibold" onClick={stopSpeaking}>Stop voice</button>}
          </div>
        )}

        {/* View Container */}
        <main className="@container flex-1 min-h-0 min-w-0 overflow-y-auto relative p-2 sm:p-4 scrollbar-thin">
          {(activeSection === 'COMMAND' || activeSection === 'HOME') && (
            isHomeMode ? (
              <HomeView
                onExecutePrompt={handleExecutePrompt}
                onNavigateTo={handleNavigate}
                isListening={isListening}
                isLiveMode={isLiveMode}
                onToggleVoiceMode={handleToggleVoiceMode}
                onToggleVoice={handleToggleVoice}
                isTranscribing={isTranscribing}
                hasRecordedAudio={Boolean(voiceTranscript.trim())}
                onSendVoice={handleSendVoice}
                voiceStatus={voiceStatus}
                voiceTranscript={voiceTranscript}
                onVoiceTranscriptChange={setVoiceTranscript}
                priorities={priorities}
                leads={currentLeads}
                warnings={warnings}
                projects={currentProjects}
                aiState={aiState}
                isOnline={isOnline}
                profileName={profileName}
              />
            ) : (
              <div className="flex h-full min-h-0 flex-col">
              {followUpDraft && <FollowUpComposer key={followUpDraft.key} leads={currentLeads} initialLeadId={followUpDraft.leadId} initialDueDate={followUpDraft.dueDate} ownerName={profileName} onClose={() => setFollowUpDraft(null)} />}
              <div className="flex-1 min-h-0"><CommandFeedView
                messages={currentChatMessages}
                currentChat={currentChat}
                recentChats={recentChats}
                chatSaveError={chatSaveError || chatLoadError}
                onNewChat={() => openCommandChat(crypto.randomUUID())}
                onSelectChat={openCommandChat}
                profileName={profileName}
                onSendMessage={handleExecutePrompt}
                isProcessing={isProcessing}
                isListening={isListening}
                isLiveMode={isLiveMode}
                onToggleVoiceMode={handleToggleVoiceMode}
                isTranscribing={isTranscribing}
                hasRecordedAudio={Boolean(voiceTranscript.trim())}
                onToggleVoice={handleToggleVoice}
                onSendVoice={handleSendVoice}
                voiceStatus={voiceStatus}
                voiceTranscript={voiceTranscript}
                onVoiceTranscriptChange={setVoiceTranscript}
              /></div>
              </div>
            )
          )}

          {activeSection === 'BUSINESS_DEVELOPMENT' && (
            <BusinessDevView
              key={leadWorkspace.current || 'pipeline-loading'}
              workspaceId={leadWorkspace.current}
              outreach={scopedOutreach}
              priorities={priorities}
              leads={currentLeads}
              onUpdateLeadStatus={handleUpdateLeadStatus}
              writeError={leadWriteError}
              leadSaving={leadSaveStatus === 'saving'}
              onAddLead={handleAddLead}
              onNavigateToOutreach={handleNavigateToOutreachWithLead}
            />
          )}

          {activeSection === 'LEADS' && (
            <LeadsView
              initialDossierId={dossierTargetLeadId}
              onDossierOpened={() => setDossierTargetLeadId(null)}
              priorities={priorities}
              leads={leads}
              onNavigateToOutreach={handleNavigateToOutreachWithLead}
              onNavigateToBD={() => setActiveSection('BUSINESS_DEVELOPMENT')}
              onAddLead={handleAddLead}
              onUpdateLead={handleUpdateLead}
              onToggleLeadArchive={handleToggleLeadArchive}
              loadError={leadLoadError}
              writeError={leadWriteError}
              saveStatus={leadSaveStatus}
              onRetryLoad={() => window.location.reload()}
            />
          )}

          {activeSection === 'OUTREACH' && (
            <OutreachView
              leads={currentLeads}
              initialLead={outreachTargetLead}
              outreach={outreach}
              activities={activities}
              onUpdateLead={handleUpdateLead}
              onUpdateOutreach={setOutreach}
              onUpdateActivities={setActivities}
              canPersist={hydratedCollections.has('outreach') && hydratedCollections.has('activities') && hydratedCollections.has('leads')}
              writeError={leadWriteError || outreachWriteError}
              leadSaving={leadSaveStatus === 'saving'}
              userName={profileName}
              deliveryProjects={projects}
              onOpenDeliveryProject={openDeliveryProject}
              onDeliveryPrepared={() => { void refreshProjects(); }}
              onCreateFollowUp={lead => {
                setFollowUpDraft({ key: crypto.randomUUID(), leadId: lead.id });
                handleNavigate('COMMAND');
              }}
            />
          )}

          {activeSection === 'EMAIL' && (
            <EmailView 
              emails={emails}
              onEmailSaved={record => setEmails(previous => [record, ...previous.filter(item => item.id !== record.id)])}
            />
          )}

          {activeSection === 'WHATSAPP' && <WhatsAppView />}

          {activeSection === 'RESEARCH' && (
            <ResearchView
              onNavigateToOutreach={() => setActiveSection('OUTREACH')}
              onExecuteMosesCommand={handleExecutePrompt}
            />
          )}

          {activeSection === 'SYSTEMS' && <SystemsView />}

          {activeSection === 'DIGITAL_OPERATIONS' && (
            <DigitalOpsView 
              projects={projects}
              initialProjectId={deliveryProjectId}
              onAddProject={project => saveProject(project, true)}
              onUpdateProject={project => saveProject(project)}
              onToggleProjectArchive={project => saveProject({ ...project, archivedAt: project.archivedAt ? undefined : new Date().toISOString() })}
              writeError={projectWriteError}
              saveStatus={projectSaveStatus}
              onReload={() => window.location.reload()}
            />
          )}

          {activeSection === 'KNOWLEDGE' && <KnowledgeView />}

          {activeSection === 'MEMORY' && <MemoryView />}

          {activeSection === 'CLIENT_DNA' && <ClientDNAView records={clientDNA} onSave={handleSaveClientDNA} busy={profileBusy} writeError={profileError} deliveryProjects={projects} onOpenDeliveryProject={openDeliveryProject} />}

          {activeSection === 'SETTINGS' && (
            <SettingsView 
              onWipeAllRecords={handleWipeAllRecords}
              leadsCount={currentLeads.length}
              projectsCount={currentProjects.length}
              emailsCount={emails.length}
            />
          )}
        </main>
      </div>

      {/* Right Holographic Strategic Intelligence Panel */}
      <RightIntelligencePanel
        priorities={priorities}
        leads={currentLeads}
        warnings={warnings}
        projects={currentProjects}
        isOpen={isRightPanelOpen}
        onClose={() => setIsRightPanelOpen(false)}
        onNavigate={handleNavigate}
        onExecuteMoses={handleExecutePrompt}
        onSelectLead={handleNavigateToOutreachWithLead}
      />

      {/* Command Palette (Ctrl+K) */}
      <CommandPalette
        isOpen={isCommandPaletteOpen}
        onClose={() => setIsCommandPaletteOpen(false)}
        onNavigate={handleNavigate}
        onExecutePrompt={handleExecutePrompt}
        onTriggerVoice={handleToggleVoice}
      />
    </div>
  );
}

export default App;
