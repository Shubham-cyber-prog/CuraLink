'use client';

import React, { useState, useRef, useEffect, useCallback } from 'react';
import Image from 'next/image';
import {
  Camera,
  Mic,
  MicOff,
  Bluetooth,
  Activity,
  X,
  CheckCircle2,
  AlertTriangle,
  Sparkles,
  Upload,
  Loader2,
  RotateCcw,
  Flashlight,
  Hand,
  Save,
  ArrowRight,
  Info,
} from 'lucide-react';
import { api } from '@/lib/api';

export type SmartCaptureTab = 'ppg' | 'photo' | 'voice' | 'ble';

export interface CapturedVitalsDraft {
  systolicBp?: number;
  diastolicBp?: number;
  bloodGlucose?: number;
  glucoseType?: 'FASTING' | 'POST_PRANDIAL' | 'RANDOM';
  weight?: number;
  heartRate?: number;
  spO2?: number;
  temperature?: number;
  notes?: string;
}

interface SmartCaptureModalProps {
  isOpen: boolean;
  initialTab?: SmartCaptureTab;
  onClose: () => void;
  onApplyToForm: (draft: CapturedVitalsDraft) => void;
  onSaveDirectly: (draft: CapturedVitalsDraft) => Promise<void>;
}

interface SamplePoint {
  t: number;
  val: number;
}

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  0: SpeechRecognitionAlternativeLike;
  isFinal: boolean;
}

interface SpeechRecognitionEventLike {
  results: ArrayLike<SpeechRecognitionResultLike>;
}

interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

/**
 * Decode Bluetooth SIG IEEE-11073 16-bit SFLOAT (used by BP cuffs & pulse oximeters).
 */
function decodeSfloat16(raw: number): number | undefined {
  // Special IEEE-11073 sentinel values: NaN (0x07FF), NRes (0x0800), +/-INF, RFU
  if (
    raw === 0x07ff ||
    raw === 0x0800 ||
    raw === 0x07fe ||
    raw === 0x0802 ||
    raw === 0x0801
  ) {
    return undefined;
  }
  let mantissa = raw & 0x0fff;
  if (mantissa >= 0x0800) mantissa -= 0x1000;
  let exponent = (raw >> 12) & 0x0f;
  if (exponent >= 0x08) exponent -= 0x10;
  return mantissa * Math.pow(10, exponent);
}

/**
 * Resize image client-side before sending to Gemini Vision OCR so photos remain fast (<300 KB).
 */
async function compressImageFile(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read the selected image file.'));
    reader.onload = () => {
      const img = new window.Image();
      img.onerror = () => reject(new Error('Unsupported or corrupted image file.'));
      img.onload = () => {
        const maxDim = 1280;
        const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
        const width = Math.max(1, Math.round(img.width * scale));
        const height = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Canvas compression unavailable in this browser.'));
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL('image/jpeg', 0.85));
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

function hasAnyVital(draft: CapturedVitalsDraft): boolean {
  return Boolean(
    (draft.systolicBp && draft.diastolicBp) ||
      draft.bloodGlucose ||
      draft.weight ||
      draft.heartRate ||
      draft.spO2 ||
      draft.temperature
  );
}

export default function SmartCaptureModal({
  isOpen,
  initialTab = 'ppg',
  onClose,
  onApplyToForm,
  onSaveDirectly,
}: SmartCaptureModalProps) {
  const [activeTab, setActiveTab] = useState<SmartCaptureTab>(initialTab);
  const [savingDirect, setSavingDirect] = useState(false);

  // ---------------- Camera PPG State ----------------
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);
  const fastEmaRef = useRef<number>(0);
  const slowEmaRef = useRef<number>(0);
  const samplesRef = useRef<SamplePoint[]>([]);
  const startTimeRef = useRef<number>(0);
  const lastFrameTimeRef = useRef<number>(0);

  const [ppgRunning, setPpgRunning] = useState(false);
  const [ppgError, setPpgError] = useState<string | null>(null);
  const [fingerDetected, setFingerDetected] = useState(false);
  const [torchActive, setTorchActive] = useState(false);
  const [ppgProgress, setPpgProgress] = useState(0);
  const [measuredBpm, setMeasuredBpm] = useState<number | null>(null);
  const [ppgConfidence, setPpgConfidence] = useState<'measuring' | 'good' | 'locked'>('measuring');
  const [waveformPoints, setWaveformPoints] = useState<number[]>([]);
  const [ppgHint, setPpgHint] = useState<string>(
    'Gently place your index fingertip over the rear camera lens (near flash).'
  );

  // ---------------- Photo OCR State ----------------
  const [photoPreview, setPhotoPreview] = useState<string | null>(null);
  const [scanningPhoto, setScanningPhoto] = useState(false);
  const [photoError, setPhotoError] = useState<string | null>(null);
  const [detectedDevice, setDetectedDevice] = useState<string | null>(null);
  const [ocrWarnings, setOcrWarnings] = useState<string[]>([]);
  const [ocrDraft, setOcrDraft] = useState<CapturedVitalsDraft>({});

  // ---------------- Voice / Hinglish State ----------------
  const [transcript, setTranscript] = useState('');
  const [isListening, setIsListening] = useState(false);
  const [voiceParsing, setVoiceParsing] = useState(false);
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [voiceWarnings, setVoiceWarnings] = useState<string[]>([]);
  const [voiceDraft, setVoiceDraft] = useState<CapturedVitalsDraft>({});
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const lastOpticalChannelRef = useRef<'green' | 'red' | null>(null);
  const [isRecordingAudio, setIsRecordingAudio] = useState(false);

  // ---------------- Bluetooth BLE State ----------------
  const [bleSupported, setBleSupported] = useState(false);
  const [bleConnecting, setBleConnecting] = useState(false);
  const [bleDeviceName, setBleDeviceName] = useState<string | null>(null);
  const [bleError, setBleError] = useState<string | null>(null);
  const [bleDraft, setBleDraft] = useState<CapturedVitalsDraft>({});
  const [bleProfile, setBleProfile] = useState<'oximeter' | 'bp' | 'hr'>('bp');

  useEffect(() => {
    setBleSupported(typeof navigator !== 'undefined' && 'bluetooth' in navigator);
  }, []);

  useEffect(() => {
    if (isOpen) {
      setActiveTab(initialTab);
    }
  }, [isOpen, initialTab]);

  const stopPpgCamera = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setPpgRunning(false);
    setTorchActive(false);
  }, []);

  const stopVoiceListening = useCallback(() => {
    if (recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {
        // Ignore stop errors if already stopped
      }
      recognitionRef.current = null;
    }
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      try {
        mediaRecorderRef.current.stop();
      } catch {
        // Ignore stop error
      }
    }
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((t) => t.stop());
      mediaStreamRef.current = null;
    }
    setIsListening(false);
    setIsRecordingAudio(false);
  }, []);

  useEffect(() => {
    if (!isOpen || activeTab !== 'ppg') {
      stopPpgCamera();
    }
    if (!isOpen || activeTab !== 'voice') {
      stopVoiceListening();
    }
    return () => {
      stopPpgCamera();
      stopVoiceListening();
    };
  }, [isOpen, activeTab, stopPpgCamera, stopVoiceListening]);

  // Compute real-time BPM from detrended fingertip red-channel PPG signal
  const computeBpmFromWindow = (samples: SamplePoint[]): number | null => {
    if (samples.length < 90) return null; // need ~3 seconds minimum before checking peaks

    const values = samples.map((s) => s.val);
    const mean = values.reduce((a, b) => a + b, 0) / values.length;
    const variance =
      values.reduce((acc, v) => acc + Math.pow(v - mean, 2), 0) / values.length;
    const std = Math.sqrt(variance);
    if (std < 0.05) return null; // flat signal (no pulse modulation)

    const threshold = mean + 0.5 * std;
    const peakTimes: number[] = [];

    for (let i = 2; i < samples.length - 2; i++) {
      const v = samples[i].val;
      if (
        v > threshold &&
        v >= samples[i - 1].val &&
        v >= samples[i - 2].val &&
        v > samples[i + 1].val &&
        v > samples[i + 2].val
      ) {
        const lastPeakTime = peakTimes[peakTimes.length - 1];
        // Minimum refractory period 330 ms (~180 bpm cap prevents dicrotic notch double count)
        if (!lastPeakTime || samples[i].t - lastPeakTime > 330) {
          peakTimes.push(samples[i].t);
        }
      }
    }

    if (peakTimes.length < 4) return null;

    const rrIntervals: number[] = [];
    for (let i = 1; i < peakTimes.length; i++) {
      const rr = peakTimes[i] - peakTimes[i - 1];
      if (rr >= 340 && rr <= 1650) {
        rrIntervals.push(rr);
      }
    }

    if (rrIntervals.length < 3) return null;

    rrIntervals.sort((a, b) => a - b);
    const medianRr = rrIntervals[Math.floor(rrIntervals.length / 2)];
    const bpm = Math.round(60000 / medianRr);
    return bpm >= 38 && bpm <= 185 ? bpm : null;
  };

  const startPpgCamera = async () => {
    setPpgError(null);
    setMeasuredBpm(null);
    setPpgProgress(0);
    setPpgConfidence('measuring');
    setWaveformPoints([]);
    samplesRef.current = [];
    fastEmaRef.current = 0;
    slowEmaRef.current = 0;
    startTimeRef.current = 0;

    if (!navigator.mediaDevices?.getUserMedia) {
      setPpgError(
        'Camera access is unavailable in this browser/context (requires HTTPS or localhost). Use AI Photo Scan or Voice entry instead.'
      );
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: 'environment' },
          width: { ideal: 320 },
          height: { ideal: 240 },
          frameRate: { ideal: 30 },
        },
        audio: false,
      });

      streamRef.current = stream;
      const videoEl = videoRef.current;
      if (!videoEl) return;

      videoEl.srcObject = stream;
      await videoEl.play();
      setPpgRunning(true);

      // Try turning on rear LED flash torch for stronger trans-illumination PPG
      const [track] = stream.getVideoTracks();
      if (track && typeof track.applyConstraints === 'function') {
        try {
          await track.applyConstraints({
            advanced: [{ torch: true } as MediaTrackConstraintSet],
          });
          setTorchActive(true);
        } catch {
          setTorchActive(false);
        }
      }

      const DURATION_MS = 14000;

      const processFrame = (now: number) => {
        if (!streamRef.current || !videoRef.current || !canvasRef.current) return;

        // Throttle to ~30fps
        if (now - lastFrameTimeRef.current >= 28) {
          lastFrameTimeRef.current = now;
          const video = videoRef.current;
          const canvas = canvasRef.current;
          const ctx = canvas.getContext('2d', { willReadFrequently: true });

          if (ctx && video.readyState >= 2) {
            canvas.width = 48;
            canvas.height = 48;
            const sx = Math.max(0, Math.floor((video.videoWidth - 48) / 2));
            const sy = Math.max(0, Math.floor((video.videoHeight - 48) / 2));
            ctx.drawImage(video, sx, sy, 48, 48, 0, 0, 48, 48);

            const pixels = ctx.getImageData(0, 0, 48, 48).data;
            let sumR = 0;
            let sumG = 0;
            let sumB = 0;
            const totalPx = 48 * 48;

            for (let i = 0; i < pixels.length; i += 4) {
              sumR += pixels[i];
              sumG += pixels[i + 1];
              sumB += pixels[i + 2];
            }

            const avgR = sumR / totalPx;
            const avgG = sumG / totalPx;
            const avgB = sumB / totalPx;

            // Real fingertip detection across BOTH mobile LED flash (saturated bright red) & indoor light
            const redDominates = avgR >= 42 && avgR > avgG * 1.12 && avgR > avgB * 1.15;
            const flashSaturated = avgR >= 242 && avgG < 235;
            const hasFinger = redDominates || flashSaturated;
            setFingerDetected(hasFinger);

            if (hasFinger) {
              // When flash saturates Red (245-255), hemoglobin absorption still modulates Green cleanly!
              const activeChannel: 'green' | 'red' = flashSaturated ? 'green' : 'red';
              const opticalVal = flashSaturated ? avgG : avgR - 0.35 * avgG;

              if (!startTimeRef.current || lastOpticalChannelRef.current !== activeChannel) {
                if (!startTimeRef.current) startTimeRef.current = now;
                lastOpticalChannelRef.current = activeChannel;
                fastEmaRef.current = opticalVal;
                slowEmaRef.current = opticalVal;
              }

              // Band-pass approximation via dual EMA: fast removes camera noise, slow removes DC drift
              fastEmaRef.current = fastEmaRef.current * 0.72 + opticalVal * 0.28;
              slowEmaRef.current = slowEmaRef.current * 0.94 + opticalVal * 0.06;
              const acSignal = -(fastEmaRef.current - slowEmaRef.current); // inverted systolic blood absorption peak

              samplesRef.current.push({ t: now, val: acSignal });
              const cutoff = now - 11000;
              if (samplesRef.current.length > 420) {
                samplesRef.current = samplesRef.current.filter((s) => s.t >= cutoff);
              }

              const elapsed = now - startTimeRef.current;
              const pct = Math.min(100, Math.round((elapsed / DURATION_MS) * 100));
              setPpgProgress(pct);

              // Update visible SVG waveform (last 80 points)
              const recent = samplesRef.current.slice(-80).map((s) => s.val);
              setWaveformPoints(recent);

              const bpm = computeBpmFromWindow(samplesRef.current);
              if (bpm) {
                setMeasuredBpm(bpm);
                if (pct >= 98) {
                  setPpgConfidence('locked');
                  setPpgHint(`Steady pulse detected: ${bpm} bpm. Review or save below.`);
                  stopPpgCamera();
                  return;
                } else {
                  setPpgConfidence('good');
                  setPpgHint('Hold still... measuring beat-to-beat rhythm.');
                }
              } else {
                setPpgHint('Hold fingertip steady & gently cover camera lens...');
              }
            } else {
              lastOpticalChannelRef.current = null;
              setPpgHint(
                avgR >= 245 && avgG >= 235
                  ? 'White glare detected — cover lens completely with fingertip.'
                  : 'Place fingertip gently over camera lens under light or flash.'
              );
            }
          }
        }

        rafRef.current = requestAnimationFrame(processFrame);
      };

      rafRef.current = requestAnimationFrame(processFrame);
    } catch (err: any) {
      setPpgError(
        err?.name === 'NotAllowedError'
          ? 'Camera permission denied. Allow camera access or use AI Photo Scan / Voice Log.'
          : err?.message || 'Unable to start camera sensor.'
      );
      stopPpgCamera();
    }
  };

  // ---------------- Photo OCR Handlers ----------------
  const handlePhotoSelected = async (file: File | undefined) => {
    if (!file) return;
    setPhotoError(null);
    setOcrWarnings([]);
    setDetectedDevice(null);
    setOcrDraft({});
    setScanningPhoto(true);

    try {
      const compressedDataUri = await compressImageFile(file);
      setPhotoPreview(compressedDataUri);

      const response = await api.post('/vitals/extract-from-image', {
        imageBase64: compressedDataUri,
      });

      const data = response.data || response;
      setDetectedDevice(data.detectedDevice || null);
      setOcrWarnings(Array.isArray(data.warnings) ? data.warnings : []);
      setOcrDraft(data.vitals || {});

      if (!hasAnyVital(data.vitals || {})) {
        setPhotoError(
          data.warnings?.[0] ||
            'No legible numbers were detected. Retake a clearer close-up of the screen without glare.'
        );
      }
    } catch (err: any) {
      setPhotoError(err?.message || 'Failed to read device photo.');
    } finally {
      setScanningPhoto(false);
    }
  };

  // ---------------- Voice Handlers ----------------
  const startAudioRecording = async () => {
    setVoiceError(null);
    setVoiceWarnings([]);
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setVoiceError(
        'Microphone recording is unavailable in this HTTP/browser context. Type your vitals below instead (supports English & Hinglish).'
      );
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      mediaStreamRef.current = stream;
      audioChunksRef.current = [];
      const recorder = new MediaRecorder(stream);

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          audioChunksRef.current.push(ev.data);
        }
      };

      recorder.onstop = async () => {
        setIsRecordingAudio(false);
        stream.getTracks().forEach((t) => t.stop());
        mediaStreamRef.current = null;
        if (audioChunksRef.current.length === 0) return;

        const audioBlob = new Blob(audioChunksRef.current, {
          type: recorder.mimeType || 'audio/webm',
        });
        setVoiceParsing(true);
        try {
          const base64Audio: string = await new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onloadend = () => resolve(String(reader.result));
            reader.onerror = () => reject(new Error('Failed to encode audio clip.'));
            reader.readAsDataURL(audioBlob);
          });

          const response = await api.post('/vitals/extract-from-audio', {
            audioBase64: base64Audio,
            mimeType: recorder.mimeType || 'audio/webm',
          });
          const data = response.data || response;
          if (data.rawSummary) setTranscript(data.rawSummary);
          setVoiceDraft(data.vitals || {});
          setVoiceWarnings(Array.isArray(data.warnings) ? data.warnings : []);
          if (!hasAnyVital(data.vitals || {})) {
            setVoiceError(
              data.warnings?.[0] ||
                'Could not extract vital values from audio. Speak clearly or type below.'
            );
          }
        } catch (err: any) {
          setVoiceError(err?.message || 'Failed to analyze recorded audio.');
        } finally {
          setVoiceParsing(false);
        }
      };

      mediaRecorderRef.current = recorder;
      recorder.start();
      setIsRecordingAudio(true);
    } catch (err: any) {
      setVoiceError(
        err?.name === 'NotAllowedError'
          ? 'Microphone permission blocked. Allow mic access or type below.'
          : err?.message || 'Could not start audio recording.'
      );
      setIsRecordingAudio(false);
    }
  };

  const stopAudioRecording = () => {
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop();
    }
    setIsRecordingAudio(false);
  };

  const startVoiceRecognition = () => {
    setVoiceError(null);
    const w = window as unknown as {
      SpeechRecognition?: new () => SpeechRecognitionLike;
      webkitSpeechRecognition?: new () => SpeechRecognitionLike;
    };
    const SpeechRec = w.SpeechRecognition || w.webkitSpeechRecognition;

    if (!SpeechRec) {
      // Automatically use MediaRecorder -> Gemini Multimodal Audio on Safari/Firefox/unsupported browsers
      void startAudioRecording();
      return;
    }

    try {
      const recognition = new SpeechRec();
      recognition.lang = 'en-IN';
      recognition.interimResults = true;
      recognition.continuous = false;

      recognition.onresult = (event: SpeechRecognitionEventLike) => {
        let combined = '';
        for (let i = 0; i < event.results.length; i++) {
          combined += event.results[i][0].transcript + ' ';
        }
        const cleanText = combined.trim();
        setTranscript(cleanText);
      };

      recognition.onerror = (ev) => {
        if (ev.error === 'not-allowed') {
          setVoiceError('Microphone permission blocked. Allow mic access or type below.');
        } else {
          // Seamless fallback to Gemini Audio Recorder if Web Speech service fails
          void startAudioRecording();
        }
        setIsListening(false);
      };

      recognition.onend = () => {
        setIsListening(false);
      };

      recognitionRef.current = recognition;
      recognition.start();
      setIsListening(true);
    } catch {
      void startAudioRecording();
    }
  };

  const handleParseVoice = async (textOverride?: string) => {
    const input = (textOverride ?? transcript).trim();
    if (!input) {
      setVoiceError('Speak or type at least one reading first.');
      return;
    }
    setVoiceParsing(true);
    setVoiceError(null);
    setVoiceWarnings([]);
    try {
      const response = await api.post('/vitals/parse-voice', { transcript: input });
      const data = response.data || response;
      setVoiceDraft(data.vitals || {});
      setVoiceWarnings(Array.isArray(data.warnings) ? data.warnings : []);
      if (!hasAnyVital(data.vitals || {})) {
        setVoiceError(
          data.warnings?.[0] ||
            'Could not extract vital values. Try e.g. "BP 126/82, pulse 74, sugar 112 fasting".'
        );
      }
    } catch (err: any) {
      setVoiceError(err?.message || 'Could not parse voice input.');
    } finally {
      setVoiceParsing(false);
    }
  };

  // ---------------- Web Bluetooth BLE Handlers ----------------
  const connectBluetoothDevice = async (profile: 'oximeter' | 'bp' | 'hr') => {
    setBleProfile(profile);
    setBleError(null);
    setBleDeviceName(null);

    if (!bleSupported) {
      setBleError('Web Bluetooth is not supported in this browser.');
      return;
    }

    const navBle = (navigator as unknown as {
      bluetooth: {
        requestDevice: (opts: { filters: { services: string[] }[] }) => Promise<{
          name?: string;
          gatt?: {
            connect: () => Promise<{
              getPrimaryService: (service: string) => Promise<{
                getCharacteristic: (char: string) => Promise<{
                  startNotifications?: () => Promise<void>;
                  readValue?: () => Promise<DataView>;
                  addEventListener: (
                    type: string,
                    cb: (ev: { target: { value?: DataView } }) => void
                  ) => void;
                }>;
              }>;
            }>;
          };
        }>;
      };
    }).bluetooth;

    setBleConnecting(true);
    try {
      const serviceMap = {
        bp: { service: 'blood_pressure', char: 'blood_pressure_measurement' },
        oximeter: { service: 'pulse_oximeter', char: 'plx_spot_check_measurement' },
        hr: { service: 'heart_rate', char: 'heart_rate_measurement' },
      } as const;

      const selected = serviceMap[profile];
      const device = await navBle.requestDevice({
        filters: [{ services: [selected.service] }],
      });

      setBleDeviceName(device.name || 'Wireless Health Monitor');
      if (!device.gatt) {
        throw new Error('Selected device does not expose GATT telemetry.');
      }

      const server = await device.gatt.connect();
      const service = await server.getPrimaryService(selected.service);

      const parseCharacteristic = (data: DataView) => {
        if (profile === 'hr') {
          const flags = data.getUint8(0);
          const isUint16 = (flags & 0x01) !== 0;
          const hr = isUint16 ? data.getUint16(1, true) : data.getUint8(1);
          if (hr >= 25 && hr <= 300) {
            setBleDraft((prev) => ({
              ...prev,
              heartRate: hr,
              notes: `Synced via Bluetooth (${device.name || 'HR Monitor'})`,
            }));
          }
        } else if (profile === 'bp') {
          const flags = data.getUint8(0);
          const isKpa = (flags & 0x01) !== 0;
          const factor = isKpa ? 7.50062 : 1;
          const sysRaw = decodeSfloat16(data.getUint16(1, true));
          const diaRaw = decodeSfloat16(data.getUint16(3, true));
          let offset = 7;
          if ((flags & 0x02) !== 0) offset += 7; // timestamp present
          let pulse: number | undefined;
          if ((flags & 0x04) !== 0 && data.byteLength >= offset + 2) {
            const pr = decodeSfloat16(data.getUint16(offset, true));
            if (pr && pr >= 25 && pr <= 300) pulse = Math.round(pr);
          }

          if (sysRaw && diaRaw) {
            const sys = Math.round(sysRaw * factor);
            const dia = Math.round(diaRaw * factor);
            setBleDraft((prev) => ({
              ...prev,
              systolicBp: sys,
              diastolicBp: dia,
              ...(pulse ? { heartRate: pulse } : {}),
              notes: `Synced via Bluetooth (${device.name || 'BP Cuff'})`,
            }));
          }
        } else if (profile === 'oximeter') {
          const spo2Raw = decodeSfloat16(data.getUint16(1, true));
          const prRaw = decodeSfloat16(data.getUint16(3, true));
          setBleDraft((prev) => ({
            ...prev,
            ...(spo2Raw && spo2Raw >= 50 && spo2Raw <= 100
              ? { spO2: Number(spo2Raw.toFixed(1)) }
              : {}),
            ...(prRaw && prRaw >= 25 && prRaw <= 300 ? { heartRate: Math.round(prRaw) } : {}),
            notes: `Synced via Bluetooth (${device.name || 'Pulse Oximeter'})`,
          }));
        }
      };

      const char = await service.getCharacteristic(selected.char);
      char.addEventListener('characteristicvaluechanged', (ev) => {
        if (ev.target?.value) {
          parseCharacteristic(ev.target.value);
        }
      });

      if (char.startNotifications) {
        await char.startNotifications();
      } else if (char.readValue) {
        const dv = await char.readValue();
        parseCharacteristic(dv);
      }
    } catch (err: any) {
      if (err?.name !== 'NotFoundError') {
        setBleError(
          err?.message ||
            'Could not read Bluetooth device. Make sure pairing mode is active on the monitor.'
        );
      }
    } finally {
      setBleConnecting(false);
    }
  };

  if (!isOpen) return null;

  // Determine active draft per tab
  const currentDraft: CapturedVitalsDraft =
    activeTab === 'ppg'
      ? measuredBpm
        ? { heartRate: measuredBpm, notes: 'Measured via Phone Camera PPG Sensor' }
        : {}
      : activeTab === 'photo'
      ? ocrDraft
      : activeTab === 'voice'
      ? voiceDraft
      : bleDraft;

  const canApply = hasAnyVital(currentDraft);

  const handleSaveNow = async () => {
    if (!canApply || savingDirect) return;
    setSavingDirect(true);
    try {
      await onSaveDirectly(currentDraft);
      onClose();
    } finally {
      setSavingDirect(false);
    }
  };

  const renderEditableDraft = (
    draft: CapturedVitalsDraft,
    setDraft: React.Dispatch<React.SetStateAction<CapturedVitalsDraft>>
  ) => (
    <div className="mt-4 p-4 rounded-xl bg-teal-50/60 dark:bg-teal-950/20 border border-teal-200 dark:border-teal-800/40 space-y-3">
      <div className="flex items-center justify-between">
        <span className="text-xs font-bold uppercase tracking-wider text-teal-800 dark:text-teal-300 flex items-center gap-1.5">
          <CheckCircle2 className="w-3.5 h-3.5" /> Extracted Readings (Verify &amp; Edit if needed)
        </span>
      </div>
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 text-xs">
        <div>
          <label className="block text-[11px] font-semibold text-slate-500 mb-1">Systolic BP</label>
          <input
            type="number"
            value={draft.systolicBp ?? ''}
            onChange={(e) =>
              setDraft((d) => ({
                ...d,
                systolicBp: e.target.value ? Number(e.target.value) : undefined,
              }))
            }
            placeholder="e.g. 122"
            className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 font-semibold text-slate-900 dark:text-white"
          />
        </div>
        <div>
          <label className="block text-[11px] font-semibold text-slate-500 mb-1">Diastolic BP</label>
          <input
            type="number"
            value={draft.diastolicBp ?? ''}
            onChange={(e) =>
              setDraft((d) => ({
                ...d,
                diastolicBp: e.target.value ? Number(e.target.value) : undefined,
              }))
            }
            placeholder="e.g. 80"
            className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 font-semibold text-slate-900 dark:text-white"
          />
        </div>
        <div>
          <label className="block text-[11px] font-semibold text-slate-500 mb-1">Pulse (bpm)</label>
          <input
            type="number"
            value={draft.heartRate ?? ''}
            onChange={(e) =>
              setDraft((d) => ({
                ...d,
                heartRate: e.target.value ? Number(e.target.value) : undefined,
              }))
            }
            placeholder="e.g. 74"
            className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 font-semibold text-slate-900 dark:text-white"
          />
        </div>
        <div>
          <label className="block text-[11px] font-semibold text-slate-500 mb-1">SpO2 (%)</label>
          <input
            type="number"
            value={draft.spO2 ?? ''}
            onChange={(e) =>
              setDraft((d) => ({
                ...d,
                spO2: e.target.value ? Number(e.target.value) : undefined,
              }))
            }
            placeholder="e.g. 98"
            className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 font-semibold text-slate-900 dark:text-white"
          />
        </div>
        <div>
          <label className="block text-[11px] font-semibold text-slate-500 mb-1">
            Glucose (mg/dL)
          </label>
          <input
            type="number"
            value={draft.bloodGlucose ?? ''}
            onChange={(e) =>
              setDraft((d) => ({
                ...d,
                bloodGlucose: e.target.value ? Number(e.target.value) : undefined,
              }))
            }
            placeholder="e.g. 108"
            className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 font-semibold text-slate-900 dark:text-white"
          />
        </div>
        <div>
          <label className="block text-[11px] font-semibold text-slate-500 mb-1">
            Weight (kg) / Temp (°F)
          </label>
          <div className="flex gap-1.5">
            <input
              type="number"
              step="0.1"
              value={draft.weight ?? ''}
              onChange={(e) =>
                setDraft((d) => ({
                  ...d,
                  weight: e.target.value ? Number(e.target.value) : undefined,
                }))
              }
              placeholder="kg"
              className="w-1/2 px-2 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 font-semibold text-slate-900 dark:text-white"
            />
            <input
              type="number"
              step="0.1"
              value={draft.temperature ?? ''}
              onChange={(e) =>
                setDraft((d) => ({
                  ...d,
                  temperature: e.target.value ? Number(e.target.value) : undefined,
                }))
              }
              placeholder="°F"
              className="w-1/2 px-2 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 font-semibold text-slate-900 dark:text-white"
            />
          </div>
        </div>
      </div>
    </div>
  );

  // Build normalized SVG polyline for PPG waveform
  const ppgSvgPoints = (() => {
    if (waveformPoints.length < 2) return '';
    const min = Math.min(...waveformPoints);
    const max = Math.max(...waveformPoints);
    const span = Math.max(0.2, max - min);
    return waveformPoints
      .map((v, i) => {
        const x = (i / (waveformPoints.length - 1)) * 300;
        const y = 52 - ((v - min) / span) * 44;
        return `${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(' ');
  })();

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/70 backdrop-blur-sm">
      <div className="w-full max-w-2xl bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden flex flex-col max-h-[92vh]">
        {/* Header */}
        <div className="px-6 py-4 bg-gradient-to-r from-[#0B1F33] to-[#006D77] text-white flex items-center justify-between shrink-0">
          <div>
            <div className="flex items-center gap-2 text-teal-200 text-xs font-semibold uppercase tracking-wider">
              <Sparkles className="w-3.5 h-3.5" /> Modern Home Measurement
            </div>
            <h2 className="text-lg sm:text-xl font-bold mt-0.5">
              Smart Capture: Phone Sensor, AI Photo &amp; Voice
            </h2>
          </div>
          <button
            onClick={onClose}
            aria-label="Close smart capture modal"
            className="p-2 rounded-full hover:bg-white/15 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Navigation Tabs */}
        <div className="px-4 sm:px-6 pt-3 pb-2 bg-slate-50 dark:bg-slate-950/60 border-b border-slate-200 dark:border-slate-800 flex gap-2 overflow-x-auto shrink-0">
          {[
            { id: 'ppg', label: 'Camera Pulse', icon: Activity },
            { id: 'photo', label: 'AI Photo Scan', icon: Camera },
            { id: 'voice', label: 'Voice / Hinglish', icon: Mic },
            { id: 'ble', label: 'Bluetooth Sync', icon: Bluetooth },
          ].map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id as SmartCaptureTab)}
                className={`flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold whitespace-nowrap transition-all ${
                  active
                    ? 'bg-teal-700 text-white shadow-sm'
                    : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {tab.label}
              </button>
            );
          })}
        </div>

        {/* Scrollable Content */}
        <div className="p-5 sm:p-6 overflow-y-auto space-y-4">
          {/* TAB 1: CAMERA PPG HEART RATE */}
          {activeTab === 'ppg' && (
            <div className="space-y-4">
              <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-800 flex items-start gap-3">
                <Hand className="w-5 h-5 text-teal-600 shrink-0 mt-0.5" />
                <div className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                  <strong className="text-slate-900 dark:text-white">How it works (Camera PPG):</strong>{' '}
                  Cover the phone&apos;s rear camera lens gently with your fingertip. Optical absorption
                  detects each heartbeat wave directly in your browser — no wearable needed.{' '}
                  <span className="text-slate-500">
                    (For BP, sugar &amp; SpO2, use AI Photo Scan with your home monitor.)
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-center">
                {/* Camera Feed + Torch Badge */}
                <div className="relative rounded-2xl overflow-hidden bg-slate-950 aspect-[4/3] border border-slate-800 flex items-center justify-center">
                  <video
                    ref={videoRef}
                    playsInline
                    muted
                    className={`w-full h-full object-cover ${ppgRunning ? 'opacity-100' : 'opacity-20'}`}
                  />
                  <canvas ref={canvasRef} className="hidden" />

                  {!ppgRunning && (
                    <div className="absolute inset-0 flex flex-col items-center justify-center text-center p-4 text-slate-300">
                      <Activity className="w-10 h-10 text-teal-400 mb-2" />
                      <p className="text-xs font-medium max-w-[200px]">
                        Tap Start Camera Pulse, then press fingertip softly on lens.
                      </p>
                    </div>
                  )}

                  {ppgRunning && (
                    <div className="absolute top-2.5 left-2.5 right-2.5 flex items-center justify-between text-[11px]">
                      <span
                        className={`px-2 py-0.5 rounded-full font-bold backdrop-blur-md ${
                          fingerDetected
                            ? 'bg-emerald-500/80 text-white'
                            : 'bg-amber-500/85 text-slate-950'
                        }`}
                      >
                        {fingerDetected ? 'Finger Detected' : 'Place Finger'}
                      </span>
                      {torchActive && (
                        <span className="px-2 py-0.5 rounded-full bg-white/20 text-white font-semibold flex items-center gap-1 backdrop-blur-md">
                          <Flashlight className="w-3 h-3" /> Flash On
                        </span>
                      )}
                    </div>
                  )}
                </div>

                {/* Live BPM Readout + PPG Waveform */}
                <div className="p-4 rounded-2xl bg-slate-950 text-white border border-slate-800 flex flex-col justify-between h-full min-h-[190px]">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-slate-400">Live Optical Pulse</span>
                    <span
                      className={`text-[11px] font-bold px-2 py-0.5 rounded-full ${
                        ppgConfidence === 'locked'
                          ? 'bg-emerald-500/20 text-emerald-300'
                          : ppgConfidence === 'good'
                          ? 'bg-teal-500/20 text-teal-300'
                          : 'bg-slate-800 text-slate-400'
                      }`}
                    >
                      {ppgConfidence === 'locked'
                        ? 'Locked'
                        : ppgConfidence === 'good'
                        ? 'Stabilizing'
                        : 'Waiting'}
                    </span>
                  </div>

                  <div className="my-2 flex items-baseline gap-2">
                    <span className="text-5xl font-black tracking-tight text-teal-300">
                      {measuredBpm ?? '--'}
                    </span>
                    <span className="text-sm font-semibold text-slate-400">bpm</span>
                  </div>

                  <div className="h-14 w-full bg-slate-900/90 rounded-xl p-1 overflow-hidden border border-slate-800">
                    {ppgSvgPoints ? (
                      <svg viewBox="0 0 300 60" className="w-full h-full">
                        <polyline
                          fill="none"
                          stroke="#2dd4bf"
                          strokeWidth="2.5"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          points={ppgSvgPoints}
                        />
                      </svg>
                    ) : (
                      <div className="h-full flex items-center justify-center text-[11px] text-slate-500">
                        Pulse waveform appears here
                      </div>
                    )}
                  </div>

                  <div className="mt-3">
                    <div className="w-full bg-slate-800 h-1.5 rounded-full overflow-hidden">
                      <div
                        className="bg-teal-400 h-full transition-all duration-200"
                        style={{ width: `${ppgProgress}%` }}
                      />
                    </div>
                    <p className="text-[11px] text-slate-300 mt-1.5">{ppgHint}</p>
                  </div>
                </div>
              </div>

              {ppgError && (
                <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-300 flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  <span>{ppgError}</span>
                </div>
              )}

              <div className="flex flex-wrap gap-2.5">
                {!ppgRunning ? (
                  <button
                    type="button"
                    onClick={startPpgCamera}
                    className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-bold shadow-sm"
                  >
                    <Activity className="w-4 h-4" />
                    {measuredBpm ? 'Measure Again' : 'Start Camera Pulse (14s)'}
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={stopPpgCamera}
                    className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold"
                  >
                    <RotateCcw className="w-4 h-4" /> Stop Camera
                  </button>
                )}
              </div>
            </div>
          )}

          {/* TAB 2: AI PHOTO OCR */}
          {activeTab === 'photo' && (
            <div className="space-y-4">
              <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-800 text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                <strong className="text-slate-900 dark:text-white">
                  Snap any home monitor or smartwatch screen:
                </strong>{' '}
                Upload a photo of your Omron/Dr. Morepen BP cuff, Accu-Chek glucometer, pulse
                oximeter, thermometer, weighing scale, or watch app. Gemini Vision reads the exact
                digits for you automatically.
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="cursor-pointer flex flex-col items-center justify-center p-5 rounded-2xl border-2 border-dashed border-teal-300 dark:border-teal-800 bg-teal-50/40 dark:bg-teal-950/20 hover:bg-teal-50 dark:hover:bg-teal-950/40 transition-colors text-center">
                  <Camera className="w-6 h-6 text-teal-700 dark:text-teal-400 mb-1.5" />
                  <span className="text-xs font-bold text-slate-900 dark:text-white">
                    Take Device Photo
                  </span>
                  <span className="text-[11px] text-slate-500 mt-0.5">
                    Opens rear camera on mobile
                  </span>
                  <input
                    type="file"
                    accept="image/*"
                    capture="environment"
                    className="hidden"
                    onChange={(e) => handlePhotoSelected(e.target.files?.[0])}
                  />
                </label>

                <label className="cursor-pointer flex flex-col items-center justify-center p-5 rounded-2xl border-2 border-dashed border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors text-center">
                  <Upload className="w-6 h-6 text-slate-600 dark:text-slate-300 mb-1.5" />
                  <span className="text-xs font-bold text-slate-900 dark:text-white">
                    Upload Gallery / Screenshot
                  </span>
                  <span className="text-[11px] text-slate-500 mt-0.5">
                    BP monitor, watch or lab slip
                  </span>
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    className="hidden"
                    onChange={(e) => handlePhotoSelected(e.target.files?.[0])}
                  />
                </label>
              </div>

              {scanningPhoto && (
                <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/40 flex items-center gap-3 text-xs font-semibold text-teal-700 dark:text-teal-300">
                  <Loader2 className="w-4 h-4 animate-spin" /> Reading medical display with Gemini
                  Vision...
                </div>
              )}

              {photoPreview && (
                <div className="flex items-center gap-4 p-3 rounded-xl bg-slate-50 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-800">
                  <Image
                    src={photoPreview}
                    alt="Uploaded medical device display"
                    width={96}
                    height={72}
                    unoptimized
                    className="w-24 h-18 object-cover rounded-lg border border-slate-200 dark:border-slate-700 shrink-0"
                  />
                  <div className="text-xs space-y-1">
                    <p className="font-bold text-slate-900 dark:text-white">
                      {detectedDevice || 'Monitor photo captured'}
                    </p>
                    {ocrWarnings.map((w, i) => (
                      <p key={i} className="text-amber-700 dark:text-amber-300">
                        {w}
                      </p>
                    ))}
                  </div>
                </div>
              )}

              {photoError && (
                <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-300 flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  <span>{photoError}</span>
                </div>
              )}

              {hasAnyVital(ocrDraft) && renderEditableDraft(ocrDraft, setOcrDraft)}
            </div>
          )}

          {/* TAB 3: VOICE / HINGLISH LOG */}
          {activeTab === 'voice' && (
            <div className="space-y-4">
              <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-800 text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                <strong className="text-slate-900 dark:text-white">
                  Speak or type in English or Hinglish:
                </strong>{' '}
                Just dictate what your home monitor shows — we automatically understand terms like{' '}
                <em>&ldquo;khali pet sugar&rdquo;</em>, <em>&ldquo;BP 130 by 85&rdquo;</em>, and{' '}
                <em>&ldquo;bukhar 38.1 C&rdquo;</em>.
              </div>

              <div className="flex flex-wrap gap-1.5">
                {[
                  'BP 128 by 82, pulse 74',
                  'Khali pet sugar 112, weight 69.5 kg',
                  'SpO2 98%, bukhar 100.4 F',
                ].map((sample) => (
                  <button
                    key={sample}
                    type="button"
                    onClick={() => {
                      setTranscript(sample);
                      handleParseVoice(sample);
                    }}
                    className="px-2.5 py-1 rounded-full text-[11px] font-medium bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-teal-50 dark:hover:bg-teal-950/40 hover:text-teal-700 transition-colors"
                  >
                    Try: &ldquo;{sample}&rdquo;
                  </button>
                ))}
              </div>

              <div className="flex flex-col sm:flex-row gap-2">
                <textarea
                  rows={3}
                  value={transcript}
                  onChange={(e) => setTranscript(e.target.value)}
                  placeholder='e.g. "BP 132 by 84, fasting sugar 110, pulse 76, spo2 98"'
                  className="flex-1 p-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-white outline-none focus:ring-2 focus:ring-teal-500"
                />
                <div className="flex sm:flex-col gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={
                      isRecordingAudio
                        ? stopAudioRecording
                        : isListening
                        ? stopVoiceListening
                        : startVoiceRecognition
                    }
                    className={`flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl text-xs font-bold transition-all ${
                      isListening || isRecordingAudio
                        ? 'bg-rose-600 text-white animate-pulse'
                        : 'bg-slate-900 dark:bg-slate-700 text-white hover:bg-slate-800'
                    }`}
                  >
                    {isListening || isRecordingAudio ? (
                      <MicOff className="w-4 h-4" />
                    ) : (
                      <Mic className="w-4 h-4" />
                    )}
                    {isRecordingAudio ? 'Finish Audio' : isListening ? 'Stop Mic' : 'Speak'}
                  </button>
                  <button
                    type="button"
                    disabled={voiceParsing || (!transcript.trim() && !isRecordingAudio)}
                    onClick={() => (isRecordingAudio ? stopAudioRecording() : handleParseVoice())}
                    className="flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-teal-700 hover:bg-teal-800 disabled:opacity-50 text-white text-xs font-bold"
                  >
                    {voiceParsing ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Sparkles className="w-4 h-4" />
                    )}
                    Extract
                  </button>
                </div>
              </div>

              {voiceWarnings.length > 0 && (
                <div className="text-xs text-amber-700 dark:text-amber-300 space-y-1">
                  {voiceWarnings.map((w, i) => (
                    <p key={i}>• {w}</p>
                  ))}
                </div>
              )}

              {voiceError && (
                <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-300 flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  <span>{voiceError}</span>
                </div>
              )}

              {hasAnyVital(voiceDraft) && renderEditableDraft(voiceDraft, setVoiceDraft)}
            </div>
          )}

          {/* TAB 4: BLUETOOTH BLE */}
          {activeTab === 'ble' && (
            <div className="space-y-4">
              {!bleSupported ? (
                <div className="p-4 rounded-2xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 text-xs text-amber-800 dark:text-amber-200 space-y-2">
                  <p className="font-bold flex items-center gap-1.5">
                    <Info className="w-4 h-4" /> Web Bluetooth requires Chrome or Edge
                  </p>
                  <p>
                    Safari (iOS/macOS) and Firefox restrict direct Bluetooth device pairing. You can
                    still log readings in 3 seconds using the <strong>AI Photo Scan</strong> or{' '}
                    <strong>Voice</strong> tabs above!
                  </p>
                </div>
              ) : (
                <>
                  <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-800 text-xs text-slate-600 dark:text-slate-300">
                    Connect Bluetooth SIG compatible BP cuffs, pulse oximeters, or chest/wrist HR
                    sensors directly without installing third-party phone apps.
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    {[
                      { id: 'bp', title: 'Bluetooth BP Cuff', sub: 'GATT 0x1810' },
                      { id: 'oximeter', title: 'Pulse Oximeter', sub: 'GATT 0x1822' },
                      { id: 'hr', title: 'Heart Rate Sensor', sub: 'GATT 0x180D' },
                    ].map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        disabled={bleConnecting}
                        onClick={() => connectBluetoothDevice(opt.id as 'bp' | 'oximeter' | 'hr')}
                        className={`p-3.5 rounded-2xl border text-left transition-all ${
                          bleProfile === opt.id && bleDeviceName
                            ? 'border-teal-500 bg-teal-50/70 dark:bg-teal-950/30'
                            : 'border-slate-200 dark:border-slate-700 hover:border-teal-500'
                        }`}
                      >
                        <Bluetooth className="w-4 h-4 text-teal-600 mb-1.5" />
                        <div className="text-xs font-bold text-slate-900 dark:text-white">
                          {opt.title}
                        </div>
                        <div className="text-[11px] text-slate-400">{opt.sub}</div>
                      </button>
                    ))}
                  </div>

                  {bleConnecting && (
                    <div className="flex items-center gap-2 text-xs text-teal-700 dark:text-teal-300 font-semibold">
                      <Loader2 className="w-4 h-4 animate-spin" /> Waiting for Bluetooth monitor
                      pairing...
                    </div>
                  )}

                  {bleDeviceName && (
                    <p className="text-xs font-semibold text-emerald-700 dark:text-emerald-300">
                      Connected to: {bleDeviceName} — take a measurement on your device now.
                    </p>
                  )}

                  {bleError && (
                    <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-300">
                      {bleError}
                    </div>
                  )}

                  {hasAnyVital(bleDraft) && renderEditableDraft(bleDraft, setBleDraft)}
                </>
              )}
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div className="px-6 py-4 bg-slate-50 dark:bg-slate-950/70 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800"
          >
            Cancel
          </button>

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              disabled={!canApply || savingDirect}
              onClick={() => {
                onApplyToForm(currentDraft);
                onClose();
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl border border-teal-600 text-teal-700 dark:text-teal-300 hover:bg-teal-50 dark:hover:bg-teal-950/40 disabled:opacity-40 text-xs font-bold"
            >
              Review in Log Form <ArrowRight className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              disabled={!canApply || savingDirect}
              onClick={handleSaveNow}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-teal-700 hover:bg-teal-800 disabled:opacity-40 text-white text-xs font-bold shadow-sm"
            >
              {savingDirect ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Save className="w-3.5 h-3.5" />
              )}
              Save Reading Now
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
