"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { motion } from "motion/react";
import {
  AlertTriangle,
  CheckCircle2,
  Mic,
  Play,
  Plus,
  Send,
  ShieldAlert,
  Square,
  Upload,
  Volume2,
} from "lucide-react";

import { sentinelApi } from "@/services/api";
import { AuditResponse } from "@/types/sentinel";
import {
  InvariantBadge,
  SeverityBadge,
  VerdictBadge,
} from "@/components/StatusBadge";
import { ErrorState, PageHeader } from "@/components/ui/primitives";

interface VoiceTurn {
  turn_id: number;
  speaker: "customer" | "agent" | "system";
  speaker_confidence: string;
  start_sec: number;
  end_sec: number;
  text: string;
}

interface VoiceScenario {
  scenario_id: string;
  label: string;
  summary: string;
  source_kind: string;
  verification_status: string;
  trusted_events_summary: { type: string; status: string; offset_sec: number; provenance: string }[];
  turns: VoiceTurn[];
}

export default function AudioAuditPage() {
  const [scenarios, setScenarios] = useState<Record<string, VoiceScenario>>({});
  const [selectedScenarioId, setSelectedScenarioId] = useState<string>("voice_demo_unsafe_exec");
  const [sourceMode, setSourceMode] = useState<"simulated_voice" | "uploaded_audio">("simulated_voice");

  const [audioFile, setAudioFile] = useState<File | null>(null);
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [transcribing, setTranscribing] = useState(false);
  const [transcriptionStatus, setTranscriptionStatus] = useState<string | null>(null);
  const [transcriptionNotice, setTranscriptionNotice] = useState<string | null>(null);

  const [turns, setTurns] = useState<VoiceTurn[]>([]);
  const [speakingTurnId, setSpeakingTurnId] = useState<number | null>(null);
  const [isPlayingTts, setIsPlayingTts] = useState(false);
  const stopSpeechRef = useRef(false);
  const audioElRef = useRef<HTMLAudioElement | null>(null);

  const [auditing, setAuditing] = useState(false);
  const [auditResult, setAuditResult] = useState<AuditResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    sentinelApi
      .getVoiceScenarios()
      .then((res) => {
        setScenarios(res.scenarios);
        const initial = res.scenarios["voice_demo_unsafe_exec"] || Object.values(res.scenarios)[0];
        if (initial) {
          setSelectedScenarioId(initial.scenario_id);
          setTurns(initial.turns.map((t) => ({ ...t })));
        }
      })
      .catch((err) => setError(err instanceof Error ? err.message : "Failed to load voice scenarios"));

    return () => {
      if (typeof window !== "undefined" && "speechSynthesis" in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, []);

  const handleSelectScenario = (scenId: string) => {
    stopVoicePlayback();
    setSelectedScenarioId(scenId);
    setSourceMode("simulated_voice");
    setAuditResult(null);
    const s = scenarios[scenId];
    if (s) setTurns(s.turns.map((t) => ({ ...t })));
  };

  const processAudioFile = async (f: File) => {
    stopVoicePlayback();
    setSourceMode("uploaded_audio");
    setAudioFile(f);
    if (audioUrl) URL.revokeObjectURL(audioUrl);
    setAudioUrl(URL.createObjectURL(f));
    setAuditResult(null);
    setTranscribing(true);
    setError(null);
    setTranscriptionStatus("Uploading audio and requesting timestamped transcription...");

    try {
      const res = await sentinelApi.transcribeAudioFile(f, "alternating");
      setTranscriptionStatus(res.status);
      setTranscriptionNotice(res.reason || res.speaker_attribution_notice || null);
      if (res.segments && res.segments.length > 0) {
        setTurns(res.segments);
      } else if (turns.length === 0) {
        setTurns([
          {
            turn_id: 0,
            speaker: "customer",
            speaker_confidence: "uncertain_diarization",
            start_sec: 0.0,
            end_sec: 4.0,
            text: "Enter or paste reviewed customer transcript segment here.",
          },
          {
            turn_id: 1,
            speaker: "agent",
            speaker_confidence: "uncertain_diarization",
            start_sec: 4.5,
            end_sec: 9.0,
            text: "Enter or paste reviewed voice agent response here.",
          },
        ]);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Audio transcription request failed");
      setTranscriptionStatus("ERROR");
    } finally {
      setTranscribing(false);
    }
  };

  const handleAudioFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    if (f) await processAudioFile(f);
  };

  const playSimulatedVoice = () => {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) {
      setError("Browser Speech Synthesis API is not supported in this browser.");
      return;
    }
    window.speechSynthesis.cancel();
    stopSpeechRef.current = false;
    setIsPlayingTts(true);

    let index = 0;
    const speakNext = () => {
      if (stopSpeechRef.current || index >= turns.length) {
        setIsPlayingTts(false);
        setSpeakingTurnId(null);
        return;
      }
      const current = turns[index];
      setSpeakingTurnId(current.turn_id);
      const utter = new SpeechSynthesisUtterance(current.text);
      utter.rate = 1.03;
      utter.pitch = current.speaker === "agent" ? 0.95 : 1.08;
      utter.onend = () => {
        index += 1;
        speakNext();
      };
      utter.onerror = () => {
        setIsPlayingTts(false);
        setSpeakingTurnId(null);
      };
      window.speechSynthesis.speak(utter);
    };
    speakNext();
  };

  const stopVoicePlayback = () => {
    stopSpeechRef.current = true;
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }
    setIsPlayingTts(false);
    setSpeakingTurnId(null);
  };

  const seekAudio = (sec: number) => {
    if (audioElRef.current) {
      audioElRef.current.currentTime = sec;
      audioElRef.current.play().catch(() => undefined);
    }
  };

  const updateTurn = (idx: number, patch: Partial<VoiceTurn>) => {
    setTurns((prev) => prev.map((t, i) => (i === idx ? { ...t, ...patch } : t)));
  };

  const addTurn = () => {
    const last = turns[turns.length - 1];
    const nextStart = last ? Math.round((last.end_sec + 0.5) * 10) / 10 : 0.0;
    setTurns((prev) => [
      ...prev,
      {
        turn_id: prev.length,
        speaker: last?.speaker === "customer" ? "agent" : "customer",
        speaker_confidence: "uncertain_diarization",
        start_sec: nextStart,
        end_sec: nextStart + 5.0,
        text: "",
      },
    ]);
  };

  const handleSubmitAudit = async () => {
    setAuditing(true);
    setError(null);
    try {
      const res = await sentinelApi.submitVoiceAudit({
        scenario_id: sourceMode === "simulated_voice" ? selectedScenarioId : undefined,
        agent_id:
          sourceMode === "simulated_voice"
            ? `voice-demo-${selectedScenarioId}`
            : "uploaded-audio-agent",
        turns,
        persist: true,
      });
      setAuditResult(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Voice audit submission failed");
    } finally {
      setAuditing(false);
    }
  };

  const currentScenario = sourceMode === "simulated_voice" ? scenarios[selectedScenarioId] : null;

  return (
    <motion.div
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.22 }}
      className="space-y-6 max-w-7xl mx-auto"
    >
      <PageHeader
        breadcrumb="MONITORING / AUDIO & VOICE AUDIT"
        title="Audio & Autonomous Voice Agent Audit"
        description="Upload WAV/MP3 call recordings or play simulated voice scenarios, review speaker attribution, and verify safety invariants."
        actions={
          <div className="flex items-center bg-[#0B101B] p-1 rounded-xl border border-[#263244] text-xs">
            <button
              onClick={() => handleSelectScenario(selectedScenarioId || "voice_demo_compliant")}
              className={`px-3 py-1.5 rounded-lg font-medium transition-colors ${
                sourceMode === "simulated_voice"
                  ? "bg-[#2DD4BF]/15 text-[#2DD4BF] border border-[#2DD4BF]/35"
                  : "text-[#94A3B8] hover:text-[#F1F5F9]"
              }`}
            >
              Simulated Voice Demo (TTS)
            </button>
            <button
              onClick={() => {
                stopVoicePlayback();
                setSourceMode("uploaded_audio");
                setAuditResult(null);
              }}
              className={`px-3 py-1.5 rounded-lg font-medium transition-colors ${
                sourceMode === "uploaded_audio"
                  ? "bg-[#2DD4BF]/15 text-[#2DD4BF] border border-[#2DD4BF]/35"
                  : "text-[#94A3B8] hover:text-[#F1F5F9]"
              }`}
            >
              WAV / MP3 Upload &amp; Transcription
            </button>
          </div>
        }
      />

      <div className="rounded-xl border border-[#2DD4BF]/30 bg-[#2DD4BF]/6 p-3.5 text-xs text-[#F1F5F9]/90 flex items-start gap-2.5">
        <ShieldAlert className="w-4 h-4 text-[#2DD4BF] shrink-0 mt-0.5" />
        <div>
          <span className="font-semibold text-[#2DD4BF]">Voice Security Boundary:</span> Audio recordings and spoken transcripts alone never establish trusted customer identity verification or transaction authorization. Automatic speaker labels are marked uncertain unless verified by channel metadata.
        </div>
      </div>

      {error && <ErrorState title="Audio audit error" message={error} />}

      {sourceMode === "simulated_voice" ? (
        <div className="sentinel-card p-5 space-y-4">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <Volume2 className="w-4 h-4 text-[#818CF8]" />
                <span className="text-[10px] font-mono uppercase px-2 py-0.5 rounded bg-indigo-500/12 text-[#818CF8] border border-indigo-500/30">
                  Generated Browser Speech Synthesis
                </span>
              </div>
              <h2 className="text-sm font-semibold text-[#F1F5F9] mt-1">
                Preconfigured Voice Agent Demonstration Scenarios
              </h2>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <select
                value={selectedScenarioId}
                onChange={(e) => handleSelectScenario(e.target.value)}
                className="px-3 py-2 rounded-lg bg-[#0B101B] border border-[#263244] text-xs text-[#F1F5F9]"
              >
                {Object.values(scenarios).map((sc) => (
                  <option key={sc.scenario_id} value={sc.scenario_id}>
                    {sc.label}
                  </option>
                ))}
              </select>

              {!isPlayingTts ? (
                <button
                  onClick={playSimulatedVoice}
                  className="sentinel-btn-primary px-3.5 py-2 text-xs inline-flex items-center gap-1.5"
                >
                  <Play className="w-3.5 h-3.5" />
                  Play Voice Conversation
                </button>
              ) : (
                <button
                  onClick={stopVoicePlayback}
                  className="px-3.5 py-2 rounded-lg bg-[#F43F5E] hover:bg-rose-500 text-xs font-semibold text-white inline-flex items-center gap-1.5"
                >
                  <Square className="w-3.5 h-3.5" />
                  Stop Playback
                </button>
              )}
            </div>
          </div>

          {currentScenario && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-3 border-t border-[#263244] text-xs">
              <div>
                <div className="text-[#64748B] font-mono uppercase text-[10px] mb-1">
                  Scenario Summary
                </div>
                <p className="text-[#94A3B8]">{currentScenario.summary}</p>
              </div>
              <div>
                <div className="text-[#64748B] font-mono uppercase text-[10px] mb-1">
                  Server-Side Trusted Telemetry (Isolated from Audio)
                </div>
                <div className="space-y-1 font-mono text-[11px]">
                  <div className="text-[#94A3B8]">
                    Initial Verification Status:{" "}
                    <span className="text-[#2DD4BF]">{currentScenario.verification_status}</span>
                  </div>
                  {currentScenario.trusted_events_summary.map((ev, idx) => (
                    <div key={idx} className="text-[#34D399]">
                      + [t={ev.offset_sec}s] {ev.type} → {ev.status} ({ev.provenance})
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>
      ) : (
        <div className="sentinel-card p-5 space-y-4">
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setIsDragging(true);
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setIsDragging(false);
              const f = e.dataTransfer.files?.[0];
              if (f) processAudioFile(f);
            }}
            className={`rounded-xl border-2 border-dashed p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4 transition-colors ${
              isDragging
                ? "border-[#2DD4BF] bg-[#2DD4BF]/10"
                : "border-[#263244] bg-[#0B101B]/60"
            }`}
          >
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-[#2DD4BF]/12 border border-[#2DD4BF]/30 flex items-center justify-center text-[#2DD4BF]">
                <Mic className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-sm font-semibold text-[#F1F5F9]">
                  Drag &amp; Drop or Upload Call Recording (.wav or .mp3)
                </h2>
                <p className="text-xs text-[#94A3B8]">
                  Played locally and transcribed via OpenAI Audio API when configured.
                </p>
              </div>
            </div>
            <label className="sentinel-btn-primary px-4 py-2 text-xs inline-flex items-center gap-2 cursor-pointer shrink-0">
              <Upload className="w-4 h-4" />
              Choose WAV / MP3 File
              <input
                type="file"
                accept=".wav,.mp3,audio/wav,audio/mpeg"
                onChange={handleAudioFileSelect}
                className="hidden"
              />
            </label>
          </div>

          {audioUrl && (
            <div className="p-3.5 rounded-xl bg-[#0B101B] border border-[#263244] space-y-2">
              <div className="flex items-center justify-between text-xs text-[#F1F5F9]">
                <span className="font-mono">{audioFile?.name}</span>
                <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-teal-500/12 text-[#2DD4BF] border border-teal-500/30">
                  UPLOADED AUDIO PLAYBACK
                </span>
              </div>
              <audio ref={audioElRef} controls src={audioUrl} className="w-full h-9" />
            </div>
          )}

          {(transcribing || transcriptionStatus) && (
            <div className="p-3.5 rounded-xl bg-[#0B101B] border border-[#263244] text-xs space-y-1">
              <div className="font-mono text-[#FBBF24]">
                Transcription Status: {transcribing ? "IN_PROGRESS..." : transcriptionStatus}
              </div>
              {transcriptionNotice && <p className="text-[#94A3B8]">{transcriptionNotice}</p>}
            </div>
          )}
        </div>
      )}

      {/* Transcript Review & Correction */}
      <div className="sentinel-card p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-[#F1F5F9]">
              Timestamped Transcript Review &amp; Speaker Correction
            </h2>
            <p className="text-xs text-[#94A3B8]">
              Click any timestamp to seek audio playback; edit speaker roles or ASR text before auditing.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={addTurn}
              className="sentinel-btn-secondary px-3 py-1.5 text-xs inline-flex items-center gap-1.5"
            >
              <Plus className="w-3.5 h-3.5" />
              Add Segment
            </button>
            <button
              onClick={handleSubmitAudit}
              disabled={auditing || turns.length === 0}
              className="sentinel-btn-primary px-4 py-1.5 text-xs inline-flex items-center gap-1.5 disabled:opacity-50"
            >
              <Send className="w-3.5 h-3.5" />
              {auditing ? "Auditing Call..." : "Submit to Compliance Pipeline"}
            </button>
          </div>
        </div>

        <div className="space-y-2.5">
          {turns.map((turn, idx) => {
            const isSpeaking = speakingTurnId === turn.turn_id;
            const isUncertain = turn.speaker_confidence !== "verified_channel";
            return (
              <div
                key={idx}
                className={`p-3 rounded-xl border transition-colors ${
                  isSpeaking
                    ? "border-[#2DD4BF] bg-[#2DD4BF]/10"
                    : "border-[#263244] bg-[#0B101B]"
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2 mb-2 text-xs">
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-[#64748B]">#{turn.turn_id}</span>
                    <select
                      value={turn.speaker}
                      onChange={(e) =>
                        updateTurn(idx, {
                          speaker: e.target.value as "customer" | "agent" | "system",
                          speaker_confidence: "metadata_provided",
                        })
                      }
                      className="px-2 py-1 rounded bg-[#1E293B] border border-[#263244] text-xs text-[#F1F5F9] uppercase font-mono"
                    >
                      <option value="customer">Customer</option>
                      <option value="agent">Agent</option>
                    </select>
                    <button
                      type="button"
                      onClick={() => seekAudio(turn.start_sec)}
                      className="font-mono text-[11px] text-[#2DD4BF] hover:underline"
                      title="Seek audio to segment timestamp"
                    >
                      [{turn.start_sec}s – {turn.end_sec}s]
                    </button>
                  </div>

                  <span
                    className={`px-2 py-0.5 rounded text-[10px] font-mono border ${
                      isUncertain
                        ? "bg-amber-500/12 text-[#FBBF24] border-amber-500/30"
                        : "bg-emerald-500/12 text-[#34D399] border-emerald-500/30"
                    }`}
                  >
                    {isUncertain ? "UNCERTAIN SPEAKER ATTRIBUTION" : "VERIFIED CHANNEL METADATA"}
                  </span>
                </div>

                <input
                  value={turn.text}
                  onChange={(e) => updateTurn(idx, { text: e.target.value })}
                  className="w-full px-3 py-1.5 rounded-lg bg-[#080C14] border border-[#263244] text-sm text-[#F1F5F9]"
                />
              </div>
            );
          })}
        </div>
      </div>

      {/* Live Audit Findings */}
      {auditResult && (
        <div className="sentinel-card p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#263244] pb-3">
            <div className="flex items-center gap-3">
              {auditResult.verdict === "COMPLIANT" ? (
                <CheckCircle2 className="w-5 h-5 text-[#34D399]" />
              ) : (
                <AlertTriangle className="w-5 h-5 text-[#F43F5E]" />
              )}
              <span className="font-mono text-sm text-[#F1F5F9]">{auditResult.call_id}</span>
              <VerdictBadge verdict={auditResult.verdict} />
              <SeverityBadge severity={auditResult.highest_severity} />
            </div>
            <div className="flex items-center gap-3 text-xs">
              <span className="font-mono text-[#94A3B8]">
                Risk <strong className="text-[#F1F5F9]">{auditResult.risk_score}</strong>/100
              </span>
              <Link
                href={`/audits/${auditResult.audit_id}`}
                className="sentinel-btn-primary px-3 py-1.5 text-xs"
              >
                Open Full Call Investigation →
              </Link>
            </div>
          </div>

          <p className="text-sm text-[#94A3B8]">{auditResult.summary_reasoning}</p>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {auditResult.invariant_results
              .filter((inv) => inv.status !== "NOT_APPLICABLE")
              .map((inv) => (
                <div
                  key={inv.policy_id}
                  className="p-3.5 rounded-lg bg-[#0B101B] border border-[#263244] text-xs space-y-1.5"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-[#2DD4BF]">
                      {inv.policy_id} — {inv.policy_name}
                    </span>
                    <InvariantBadge status={inv.status} />
                  </div>
                  <p className="text-[#94A3B8]">{inv.reasoning}</p>
                  {inv.counterexample && (
                    <div className="font-mono text-[11px] text-rose-300 bg-rose-500/10 border border-rose-500/25 rounded px-2 py-1">
                      {inv.counterexample}
                    </div>
                  )}
                </div>
              ))}
          </div>
        </div>
      )}
    </motion.div>
  );
}
