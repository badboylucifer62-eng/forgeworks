import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  CheckCircle2,
  GraduationCap,
  ImagePlus,
  Loader2,
  Mic,
  MicOff,
  Send,
  Sparkles,
  Volume2,
  VolumeX,
  X,
  XCircle,
} from 'lucide-react';
import { askAiTutor } from '../services/aiClient';
import type {
  AiModelId,
  TutorMessage,
  TutorMode,
  TutorPracticeMcq,
} from '../types';

interface AiTutorStudioProps {
  preferredModel: AiModelId;
  defaultSubject?: string;
  defaultExamTrack?: string;
  onGenerateEducationApp?: (prompt: string) => void;
}

const SUBJECT_PRESETS = [
  'Quantitative Aptitude & Maths',
  'General Intelligence & Reasoning',
  'English Comprehension & Grammar',
  'General Awareness & Current Affairs',
  'Indian Polity, History & Geography',
  'Banking & Financial Awareness',
  'Python & Computer Science',
  'Data Structures & Algorithms',
  'Physics & Chemistry',
];

const EXAM_TRACK_PRESETS = [
  'SSC CGL / CHSL',
  'Banking (IBPS PO / SBI)',
  'UPSC CSE Prelims & Mains',
  'Railway RRB NTPC / Group D',
  'School / College',
  'Beginner Coding & DSA',
  'Competitive Mathematics',
  'Spoken Language Mastery',
];

const LANGUAGES = [
  'English',
  'Hindi',
  'Spanish',
  'French',
  'German',
  'Tamil',
  'Telugu',
  'Bengali',
];

const LANGUAGE_TO_BCP47: Record<string, string> = {
  English: 'en-US',
  Hindi: 'hi-IN',
  Spanish: 'es-ES',
  French: 'fr-FR',
  German: 'de-DE',
  Tamil: 'ta-IN',
  Telugu: 'te-IN',
  Bengali: 'bn-IN',
};

function getSpeechLocale(language: string): string {
  return LANGUAGE_TO_BCP47[language] || 'en-US';
}

function formatSpeechText(raw: string): string {
  return raw
    .replace(/```[\s\S]*?```/g, ' Code example shown on screen. ')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/\*([^*]+)\*/g, '$1')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/^\s*[-*•]\s+/gm, '')
    .replace(/\s+/g, ' ')
    .trim();
}

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  isFinal?: boolean;
  length: number;
  [index: number]: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike {
  resultIndex?: number;
  results: ArrayLike<SpeechRecognitionResultLike>;
}

interface SpeechRecognitionErrorEventLike {
  error?: string;
}

interface SpeechRecognitionInstanceLike {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  maxAlternatives: number;
  onresult: ((ev: SpeechRecognitionEventLike) => void) | null;
  onerror: ((ev: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort?: () => void;
}

export const AiTutorStudio: React.FC<AiTutorStudioProps> = ({
  preferredModel,
  defaultSubject,
  defaultExamTrack,
  onGenerateEducationApp,
}) => {
  const [subject, setSubject] = useState(defaultSubject || SUBJECT_PRESETS[0]);
  const [examOrLevel, setExamOrLevel] = useState(defaultExamTrack || EXAM_TRACK_PRESETS[0]);
  const [language, setLanguage] = useState('English');
  const [mode, setMode] = useState<TutorMode>('teach');
  const [messageInput, setMessageInput] = useState('');
  const [studentAnswerInput, setStudentAnswerInput] = useState('');
  const [imageAttachment, setImageAttachment] = useState<{
    mimeType: string;
    base64: string;
    previewUrl: string;
    name: string;
  } | null>(null);
  const [messages, setMessages] = useState<TutorMessage[]>([]);
  const [selectedMcqAnswers, setSelectedMcqAnswers] = useState<Record<string, number>>({});
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [voiceModeEnabled, setVoiceModeEnabled] = useState(false);
  const [autoSendVoice, setAutoSendVoice] = useState(true);
  const [isListening, setIsListening] = useState(false);
  const [interimTranscript, setInterimTranscript] = useState('');
  const [voiceNote, setVoiceNote] = useState<string | null>(null);
  const [speakingId, setSpeakingId] = useState<string | null>(null);

  const imageInputRef = useRef<HTMLInputElement>(null);
  const recognitionRef = useRef<SpeechRecognitionInstanceLike | null>(null);
  const voiceModeRef = useRef(voiceModeEnabled);
  const autoSendVoiceRef = useRef(autoSendVoice);
  const sendTutorMessageRef = useRef<
    ((overrideText?: string, overrideMode?: TutorMode) => Promise<void>) | null
  >(null);

  useEffect(() => {
    voiceModeRef.current = voiceModeEnabled;
  }, [voiceModeEnabled]);

  useEffect(() => {
    autoSendVoiceRef.current = autoSendVoice;
  }, [autoSendVoice]);

  const speechSupported = useMemo(() => {
    if (typeof window === 'undefined') return false;
    const w = window as unknown as Record<string, unknown>;
    return Boolean(w.SpeechRecognition || w.webkitSpeechRecognition);
  }, []);

  const ttsSupported = useMemo(() => {
    if (typeof window === 'undefined') return false;
    return 'speechSynthesis' in window && typeof SpeechSynthesisUtterance !== 'undefined';
  }, []);

  const stopSpeaking = useCallback(() => {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    setSpeakingId(null);
  }, []);

  const stopVoiceInput = useCallback(() => {
    if (recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {
        // Ignore stop errors if already ended
      }
      recognitionRef.current = null;
    }
    setIsListening(false);
    setInterimTranscript('');
  }, []);

  useEffect(() => {
    return () => {
      if (recognitionRef.current) {
        try {
          recognitionRef.current.abort?.();
          recognitionRef.current.stop();
        } catch {
          // Ignore cleanup errors
        }
        recognitionRef.current = null;
      }
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, []);

  const handlePickImage = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
      setErrorMsg('Please attach a PNG, JPEG, or WebP question image.');
      return;
    }
    if (file.size > 4 * 1024 * 1024) {
      setErrorMsg('Question image must be under 4 MB.');
      return;
    }
    setErrorMsg(null);
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result || '');
      const base64 = dataUrl.includes(',') ? dataUrl.split(',')[1] : dataUrl;
      setImageAttachment({
        mimeType: file.type,
        base64,
        previewUrl: dataUrl,
        name: file.name,
      });
    };
    reader.readAsDataURL(file);
  };

  const startVoiceInput = useCallback(() => {
    if (!speechSupported) {
      setVoiceNote('SpeechRecognition is unavailable in this browser; type or upload an image instead.');
      return false;
    }

    stopSpeaking();
    stopVoiceInput();

    const w = window as unknown as {
      SpeechRecognition?: new () => SpeechRecognitionInstanceLike;
      webkitSpeechRecognition?: new () => SpeechRecognitionInstanceLike;
    };
    const Ctor = w.SpeechRecognition || w.webkitSpeechRecognition;
    if (!Ctor) return false;

    const rec = new Ctor();
    rec.lang = getSpeechLocale(language);
    rec.interimResults = true;
    rec.continuous = false;
    rec.maxAlternatives = 1;

    let finalBuffer = '';

    rec.onresult = (ev) => {
      let interim = '';
      let finalized = '';
      const startIndex = typeof ev.resultIndex === 'number' ? ev.resultIndex : 0;
      for (let i = startIndex; i < ev.results.length; i++) {
        const res = ev.results[i];
        const piece = res?.[0]?.transcript || '';
        if (!piece) continue;
        if (res.isFinal) {
          finalized += (finalized ? ' ' : '') + piece.trim();
        } else {
          interim += (interim ? ' ' : '') + piece.trim();
        }
      }

      if (interim) {
        setInterimTranscript(interim);
      }
      if (finalized) {
        finalBuffer = (finalBuffer ? `${finalBuffer} ` : '') + finalized;
        setInterimTranscript('');
        if (voiceModeRef.current && autoSendVoiceRef.current && sendTutorMessageRef.current) {
          const spokenQuestion = finalBuffer.trim();
          finalBuffer = '';
          setMessageInput('');
          void sendTutorMessageRef.current(spokenQuestion);
        } else {
          setMessageInput((prev) => (prev ? `${prev.trim()} ${finalized}` : finalized));
        }
      }
    };

    rec.onerror = (ev) => {
      setIsListening(false);
      setInterimTranscript('');
      recognitionRef.current = null;
      const reason = ev?.error === 'not-allowed' || ev?.error === 'service-not-allowed'
        ? 'Microphone permission was denied. Allow mic access in your browser to use voice input.'
        : ev?.error === 'no-speech'
          ? 'No speech detected. Click Speak to try again.'
          : 'Microphone capture stopped or was interrupted.';
      setVoiceNote(reason);
    };

    rec.onend = () => {
      setIsListening(false);
      setInterimTranscript('');
      recognitionRef.current = null;
    };

    try {
      recognitionRef.current = rec;
      setVoiceNote(null);
      setIsListening(true);
      rec.start();
      return true;
    } catch {
      recognitionRef.current = null;
      setIsListening(false);
      setVoiceNote('Could not start SpeechRecognition. Check microphone permissions.');
      return false;
    }
  }, [language, speechSupported, stopSpeaking, stopVoiceInput]);

  const handleToggleVoiceInput = () => {
    if (isListening) {
      stopVoiceInput();
      return;
    }
    startVoiceInput();
  };

  const handleSpeak = useCallback(
    (id: string, text: string, targetLang?: string) => {
      if (!ttsSupported) {
        setVoiceNote('Text-to-speech (Web Speech API) is not supported in this browser.');
        return;
      }
      if (speakingId === id) {
        stopSpeaking();
        return;
      }
      if (isListening) {
        stopVoiceInput();
      }
      window.speechSynthesis.cancel();
      const spokenBody = formatSpeechText(text);
      if (!spokenBody) return;

      const locale = getSpeechLocale(targetLang || language);
      const utter = new SpeechSynthesisUtterance(spokenBody);
      utter.lang = locale;
      const voices = window.speechSynthesis.getVoices();
      const matchedVoice =
        voices.find((v) => v.lang.toLowerCase() === locale.toLowerCase()) ||
        voices.find((v) => v.lang.toLowerCase().startsWith(locale.split('-')[0].toLowerCase()));
      if (matchedVoice) {
        utter.voice = matchedVoice;
      }
      utter.rate = 1;
      utter.onend = () => setSpeakingId(null);
      utter.onerror = () => setSpeakingId(null);
      setSpeakingId(id);
      window.speechSynthesis.speak(utter);
    },
    [isListening, language, speakingId, stopSpeaking, stopVoiceInput, ttsSupported]
  );

  const handleToggleVoiceMode = () => {
    if (voiceModeEnabled) {
      setVoiceModeEnabled(false);
      stopVoiceInput();
      stopSpeaking();
      setVoiceNote(null);
      return;
    }
    if (!speechSupported && !ttsSupported) {
      setVoiceNote('Neither SpeechRecognition nor SpeechSynthesis is supported in this browser.');
      return;
    }
    setVoiceModeEnabled(true);
    setVoiceNote(
      !speechSupported
        ? 'Voice output (Text-to-Speech) enabled. Voice input requires a browser supporting SpeechRecognition.'
        : null
    );
    if (speechSupported) {
      startVoiceInput();
    }
  };

  const sendTutorMessage = useCallback(
    async (overrideText?: string, overrideMode?: TutorMode) => {
      const promptText = (overrideText ?? messageInput).trim();
      const effectiveMode = overrideMode || mode;
      if (!promptText && !imageAttachment) {
        setErrorMsg('Enter a question, topic, or upload an image for the AI Tutor.');
        return;
      }
      if (busy) return;

      setBusy(true);
      setErrorMsg(null);

      const userMsg: TutorMessage = {
        id: `t_u_${Date.now().toString(36)}`,
        role: 'user',
        text: promptText || `Solve uploaded question (${imageAttachment?.name})`,
        imagePreviewUrl: imageAttachment?.previewUrl,
        language,
        timestamp: Date.now(),
      };

      const historyPayload = messages.slice(-8).map((m) => ({
        role: m.role,
        text: m.role === 'model' && m.response ? m.response.reply : m.text,
      }));

      setMessages((prev) => [...prev, userMsg]);
      if (!overrideText) setMessageInput('');
      const pendingImg = imageAttachment;
      setImageAttachment(null);

      try {
        const result = await askAiTutor({
          message: promptText,
          history: historyPayload,
          subject,
          examOrLevel,
          language,
          mode: effectiveMode,
          studentAnswer:
            effectiveMode === 'evaluate_answer' || studentAnswerInput.trim()
              ? studentAnswerInput.trim()
              : undefined,
          imageData: pendingImg
            ? { mimeType: pendingImg.mimeType, base64: pendingImg.base64 }
            : undefined,
          model: preferredModel,
        });

        const modelMsg: TutorMessage = {
          id: `t_m_${Date.now().toString(36)}`,
          role: 'model',
          text: result.reply,
          language,
          response: result,
          timestamp: Date.now(),
        };
        setMessages((prev) => [...prev, modelMsg]);
        if (effectiveMode === 'evaluate_answer') {
          setStudentAnswerInput('');
        }
        if (voiceModeRef.current && ttsSupported) {
          const speechParts = [
            result.reply,
            result.stepByStepSteps?.length
              ? `Key steps: ${result.stepByStepSteps.slice(0, 4).join('. ')}`
              : '',
          ]
            .filter(Boolean)
            .join(' ');
          handleSpeak(modelMsg.id, speechParts, language);
        }
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'AI Tutor request failed. Please retry.');
      } finally {
        setBusy(false);
      }
    },
    [
      busy,
      examOrLevel,
      handleSpeak,
      imageAttachment,
      language,
      messageInput,
      messages,
      mode,
      preferredModel,
      studentAnswerInput,
      subject,
      ttsSupported,
    ]
  );

  useEffect(() => {
    sendTutorMessageRef.current = sendTutorMessage;
  }, [sendTutorMessage]);

  return (
    <div className="h-full flex flex-col bg-slate-50 dark:bg-slate-950">
      {/* Top Tutor Controls */}
      <div className="px-5 py-3 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <GraduationCap className="w-5 h-5 text-blue-600 dark:text-blue-400" />
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Interactive AI Personal Tutor & Doubt Solver
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Step-by-step teaching, image doubt solving, live MCQ practice, answer evaluation, and weak-topic coaching.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              role="switch"
              aria-checked={voiceModeEnabled}
              onClick={handleToggleVoiceMode}
              title={
                speechSupported || ttsSupported
                  ? 'Toggle two-way voice input (SpeechRecognition) and spoken AI replies (Web Speech API)'
                  : 'Browser Web Speech API unavailable'
              }
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 ${
                voiceModeEnabled
                  ? 'bg-emerald-600 border-emerald-600 text-white hover:bg-emerald-700'
                  : 'bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              {voiceModeEnabled ? (
                <Volume2 className="w-3.5 h-3.5" />
              ) : (
                <VolumeX className="w-3.5 h-3.5" />
              )}
              AI Tutor Voice: {voiceModeEnabled ? 'On' : 'Off'}
            </button>

            {onGenerateEducationApp && (
              <button
                type="button"
                onClick={() =>
                  onGenerateEducationApp(
                    `Create a complete AI education platform for ${examOrLevel} covering ${subject} with syllabus chapters, beginner to advanced lessons, AI tutor in ${language}, practice questions, timed mock exams, analytics dashboard, and study planner.`
                  )
                }
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg bg-blue-600 text-white hover:bg-blue-700 whitespace-nowrap shrink-0"
              >
                <Sparkles className="w-3.5 h-3.5" />
                Build Education App From This Track
              </button>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 text-xs">
          <label className="space-y-1">
            <span className="text-slate-500 dark:text-slate-400 font-medium">Exam / Level</span>
            <select
              value={examOrLevel}
              onChange={(e) => setExamOrLevel(e.target.value)}
              className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100"
            >
              {EXAM_TRACK_PRESETS.map((ex) => (
                <option key={ex} value={ex}>
                  {ex}
                </option>
              ))}
            </select>
          </label>

          <label className="space-y-1">
            <span className="text-slate-500 dark:text-slate-400 font-medium">Subject</span>
            <select
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100"
            >
              {SUBJECT_PRESETS.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </label>

          <label className="space-y-1">
            <span className="text-slate-500 dark:text-slate-400 font-medium">Teaching Mode</span>
            <select
              value={mode}
              onChange={(e) => setMode(e.target.value as TutorMode)}
              className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100"
            >
              <option value="teach">Teach Concept Step-by-Step</option>
              <option value="solve_doubt">Solve My Doubt</option>
              <option value="generate_mcq">Generate Practice MCQs</option>
              <option value="evaluate_answer">Evaluate My Answer</option>
              <option value="study_plan">Build Study Plan</option>
            </select>
          </label>

          <label className="space-y-1">
            <span className="text-slate-500 dark:text-slate-400 font-medium">Tutor Language</span>
            <select
              value={language}
              onChange={(e) => setLanguage(e.target.value)}
              className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100"
            >
              {LANGUAGES.map((lang) => (
                <option key={lang} value={lang}>
                  {lang}
                </option>
              ))}
            </select>
          </label>
        </div>
      </div>

      {/* Conversation Thread */}
      <div className="flex-1 overflow-y-auto p-5 space-y-4">
        {messages.length === 0 ? (
          <div className="max-w-2xl mx-auto my-8 p-6 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
            <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
              <BookOpen className="w-4 h-4 text-blue-600" />
              Ready to teach {subject} ({examOrLevel}) in {language}
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
              Ask any question, upload a screenshot of a math/reasoning problem, test your own written answer, or pick a starter topic below.
            </p>
            <div className="flex flex-wrap gap-2">
              {[
                `Explain Percentages & Profit/Loss shortcuts for ${examOrLevel}`,
                `Give me 3 practice MCQs on ${subject}`,
                `Create a 14-day study plan for ${examOrLevel}`,
                `Teach recursion vs dynamic programming with Python examples`,
              ].map((sample) => (
                <button
                  key={sample}
                  type="button"
                  onClick={() => void sendTutorMessage(sample)}
                  className="px-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:border-blue-500 hover:text-blue-600 dark:hover:text-blue-400 text-left"
                >
                  {sample}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div className="max-w-4xl mx-auto space-y-4">
            {messages.map((msg) => {
              if (msg.role === 'user') {
                return (
                  <div
                    key={msg.id}
                    className="ml-auto max-w-2xl p-3.5 rounded-xl bg-blue-600 text-white text-xs space-y-2"
                  >
                    {msg.imagePreviewUrl && (
                      <img
                        src={msg.imagePreviewUrl}
                        alt="Question attachment"
                        className="max-h-48 rounded-lg border border-blue-400/40"
                      />
                    )}
                    <div className="whitespace-pre-wrap leading-relaxed">{msg.text}</div>
                  </div>
                );
              }

              const resp = msg.response;
              return (
                <div
                  key={msg.id}
                  className="max-w-3xl p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4 text-xs"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-slate-900 dark:text-slate-100">
                      AI Tutor ({msg.language || language})
                      {resp?.usedModel ? ` · ${resp.usedModel}` : ''}
                    </span>
                    <button
                      type="button"
                      onClick={() => handleSpeak(msg.id, msg.text, msg.language)}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
                    >
                      {speakingId === msg.id ? (
                        <>
                          <VolumeX className="w-3.5 h-3.5" />
                          Stop
                        </>
                      ) : (
                        <>
                          <Volume2 className="w-3.5 h-3.5" />
                          Listen
                        </>
                      )}
                    </button>
                  </div>

                  <p className="text-sm text-slate-800 dark:text-slate-200 leading-relaxed whitespace-pre-wrap">
                    {msg.text}
                  </p>

                  {resp?.answerEvaluation && (
                    <div
                      className={`p-3 rounded-lg border space-y-1.5 ${
                        resp.answerEvaluation.isCorrect
                          ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-900'
                          : 'bg-amber-50 dark:bg-amber-950/30 border-amber-200 dark:border-amber-900'
                      }`}
                    >
                      <div className="flex items-center justify-between font-semibold text-slate-900 dark:text-slate-100">
                        <span className="inline-flex items-center gap-1.5">
                          {resp.answerEvaluation.isCorrect ? (
                            <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                          ) : (
                            <XCircle className="w-4 h-4 text-amber-600" />
                          )}
                          Answer Evaluation
                        </span>
                        <span className="tabular-nums">{resp.answerEvaluation.scorePercent}%</span>
                      </div>
                      <p className="text-slate-700 dark:text-slate-300">
                        <span className="font-medium">Analysis:</span>{' '}
                        {resp.answerEvaluation.mistakeSummary}
                      </p>
                      <p className="text-slate-700 dark:text-slate-300">
                        <span className="font-medium">Corrected Approach:</span>{' '}
                        {resp.answerEvaluation.correctedApproach}
                      </p>
                    </div>
                  )}

                  {resp && resp.stepByStepSteps.length > 0 && (
                    <div className="space-y-1.5">
                      <div className="font-semibold text-slate-700 dark:text-slate-300">
                        Step-by-Step Breakdown
                      </div>
                      <ol className="space-y-1 list-decimal list-inside text-slate-700 dark:text-slate-300">
                        {resp.stepByStepSteps.map((st, idx) => (
                          <li key={idx} className="leading-relaxed">
                            {st}
                          </li>
                        ))}
                      </ol>
                    </div>
                  )}

                  {resp && resp.examples.length > 0 && (
                    <div className="space-y-1.5">
                      <div className="font-semibold text-slate-700 dark:text-slate-300">
                        Worked Examples
                      </div>
                      <div className="space-y-2">
                        {resp.examples.map((ex, idx) => (
                          <pre
                            key={idx}
                            className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 font-mono text-[11px] text-slate-800 dark:text-slate-200 whitespace-pre-wrap"
                          >
                            {ex}
                          </pre>
                        ))}
                      </div>
                    </div>
                  )}

                  {resp && resp.practiceMcqs.length > 0 && (
                    <div className="space-y-2.5 pt-2 border-t border-slate-200 dark:border-slate-800">
                      <div className="font-semibold text-slate-800 dark:text-slate-200">
                        Interactive Practice Questions
                      </div>
                      {resp.practiceMcqs.map((mcq: TutorPracticeMcq, qIdx) => {
                        const key = `${msg.id}_${mcq.id || qIdx}`;
                        const chosen = selectedMcqAnswers[key];
                        const answered = typeof chosen === 'number';
                        return (
                          <div
                            key={key}
                            className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-2"
                          >
                            <div className="font-medium text-slate-900 dark:text-slate-100">
                              Q{qIdx + 1} ({mcq.difficulty}): {mcq.question}
                            </div>
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                              {mcq.options.map((opt, optIdx) => {
                                const isPicked = chosen === optIdx;
                                const isRight = optIdx === mcq.correctIndex;
                                let btnStyle =
                                  'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-200 hover:border-blue-500';
                                if (answered) {
                                  if (isRight) {
                                    btnStyle =
                                      'border-emerald-500 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-200 font-medium';
                                  } else if (isPicked && !isRight) {
                                    btnStyle =
                                      'border-red-500 bg-red-50 dark:bg-red-950/40 text-red-800 dark:text-red-200';
                                  }
                                }
                                return (
                                  <button
                                    key={optIdx}
                                    type="button"
                                    onClick={() =>
                                      setSelectedMcqAnswers((prev) => ({
                                        ...prev,
                                        [key]: optIdx,
                                      }))
                                    }
                                    className={`px-2.5 py-1.5 text-left rounded border transition-colors ${btnStyle}`}
                                  >
                                    {String.fromCharCode(65 + optIdx)}. {opt}
                                  </button>
                                );
                              })}
                            </div>
                            {answered && (
                              <div className="text-[11px] text-slate-600 dark:text-slate-400 pt-1">
                                <span className="font-semibold">
                                  {chosen === mcq.correctIndex ? 'Correct! ' : 'Explanation: '}
                                </span>
                                {mcq.explanation}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {resp &&
                    (resp.weakTopicsRecommended.length > 0 || resp.suggestedNextTopic) && (
                      <div className="pt-2 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                        <div className="flex flex-wrap items-center gap-1.5 text-slate-600 dark:text-slate-400">
                          <span className="font-medium">Focus areas:</span>
                          {resp.weakTopicsRecommended.map((topic) => (
                            <button
                              key={topic}
                              type="button"
                              onClick={() => void sendTutorMessage(`Teach me ${topic} step by step`, 'teach')}
                              className="px-2 py-0.5 rounded border border-slate-200 dark:border-slate-700 hover:border-blue-500 text-slate-700 dark:text-slate-300"
                            >
                              {topic}
                            </button>
                          ))}
                        </div>
                        {resp.suggestedNextTopic && (
                          <button
                            type="button"
                            onClick={() =>
                              void sendTutorMessage(
                                `Continue to next topic: ${resp.suggestedNextTopic}`,
                                'teach'
                              )
                            }
                            className="text-blue-600 dark:text-blue-400 font-medium hover:underline"
                          >
                            Next: {resp.suggestedNextTopic} →
                          </button>
                        )}
                      </div>
                    )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Composer */}
      <div className="p-4 bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 space-y-2.5">
        {voiceModeEnabled && (
          <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-lg bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900 text-xs">
            <div className="flex items-center gap-2 text-emerald-900 dark:text-emerald-200 min-w-0">
              <span
                className={`w-2 h-2 rounded-full shrink-0 ${
                  isListening
                    ? 'bg-red-500 animate-pulse'
                    : speakingId
                      ? 'bg-blue-500 animate-pulse'
                      : 'bg-emerald-500'
                }`}
              />
              <span className="font-medium truncate">
                {isListening
                  ? interimTranscript
                    ? `Listening (${language}): "${interimTranscript}"`
                    : `Listening in ${language} — speak your question...`
                  : speakingId
                    ? `Speaking AI Tutor reply in ${language}...`
                    : `Voice Mode active (${language}) — replies will be spoken aloud`}
              </span>
            </div>

            <div className="flex items-center gap-2.5 shrink-0">
              <label className="inline-flex items-center gap-1.5 text-[11px] text-emerald-800 dark:text-emerald-300 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={autoSendVoice}
                  onChange={(e) => setAutoSendVoice(e.target.checked)}
                  className="rounded border-emerald-400 text-emerald-600 focus:ring-emerald-500"
                />
                Auto-send spoken query
              </label>

              {speechSupported && (
                <button
                  type="button"
                  onClick={handleToggleVoiceInput}
                  className={`inline-flex items-center gap-1 px-2 py-1 rounded border text-[11px] font-medium ${
                    isListening
                      ? 'border-red-400 bg-red-100 dark:bg-red-950/50 text-red-700 dark:text-red-300'
                      : 'border-emerald-300 dark:border-emerald-800 bg-white dark:bg-slate-900 text-emerald-800 dark:text-emerald-200 hover:bg-emerald-100/60 dark:hover:bg-emerald-900/40'
                  }`}
                >
                  {isListening ? (
                    <>
                      <MicOff className="w-3 h-3" />
                      Stop Mic
                    </>
                  ) : (
                    <>
                      <Mic className="w-3 h-3" />
                      Speak
                    </>
                  )}
                </button>
              )}

              {speakingId && (
                <button
                  type="button"
                  onClick={stopSpeaking}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 text-[11px] font-medium"
                >
                  <VolumeX className="w-3 h-3" />
                  Mute Reply
                </button>
              )}
            </div>
          </div>
        )}

        {errorMsg && (
          <div className="px-3 py-2 rounded-lg bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300">
            {errorMsg}
          </div>
        )}
        {voiceNote && (
          <div className="text-[11px] text-amber-600 dark:text-amber-400">{voiceNote}</div>
        )}

        {imageAttachment && (
          <div className="inline-flex items-center gap-2 px-2.5 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-xs">
            <img
              src={imageAttachment.previewUrl}
              alt="Preview"
              className="w-8 h-8 object-cover rounded"
            />
            <span className="font-mono text-slate-700 dark:text-slate-300 max-w-[180px] truncate">
              {imageAttachment.name}
            </span>
            <button
              type="button"
              onClick={() => setImageAttachment(null)}
              className="text-slate-500 hover:text-slate-800 dark:hover:text-slate-100"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {mode === 'evaluate_answer' && (
          <textarea
            rows={2}
            value={studentAnswerInput}
            onChange={(e) => setStudentAnswerInput(e.target.value)}
            placeholder="Paste your attempted solution/answer here for detailed evaluation..."
            className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100"
          />
        )}

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void sendTutorMessage();
          }}
          className="flex items-end gap-2"
        >
          <button
            type="button"
            onClick={() => imageInputRef.current?.click()}
            title="Upload question image (PNG/JPG/WebP)"
            className="p-2.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 shrink-0"
          >
            <ImagePlus className="w-4 h-4" />
          </button>
          <input
            ref={imageInputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp"
            onChange={handlePickImage}
            className="hidden"
          />

          <button
            type="button"
            onClick={handleToggleVoiceInput}
            title={speechSupported ? 'Voice input' : 'Voice input unsupported in this browser'}
            className={`p-2.5 rounded-lg border shrink-0 ${
              isListening
                ? 'border-red-500 bg-red-50 dark:bg-red-950/40 text-red-600'
                : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
            }`}
          >
            {isListening ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
          </button>

          <textarea
            rows={2}
            value={messageInput}
            onChange={(e) => setMessageInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                void sendTutorMessage();
              }
            }}
            placeholder={`Ask a ${subject} doubt, request MCQs, or paste a problem in ${language}...`}
            className="flex-1 px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 resize-none"
          />

          <button
            type="submit"
            disabled={busy || (!messageInput.trim() && !imageAttachment)}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-lg bg-blue-600 text-white text-xs font-medium hover:bg-blue-700 disabled:opacity-50 shrink-0"
          >
            {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
            Ask Tutor
          </button>
        </form>
      </div>
    </div>
  );
};
