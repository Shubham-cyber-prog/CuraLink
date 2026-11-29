import { GoogleGenerativeAI } from '@google/generative-ai';

export type GlucoseType = 'FASTING' | 'POST_PRANDIAL' | 'RANDOM';

export interface ExtractedVitals {
  systolicBp?: number;
  diastolicBp?: number;
  bloodGlucose?: number;
  glucoseType?: GlucoseType;
  weight?: number;
  heartRate?: number;
  spO2?: number;
  temperature?: number; // Always normalized to °F
  notes?: string;
}

export interface VitalsExtractionResult {
  vitals: ExtractedVitals;
  detectedDevice?: string;
  confidence: 'high' | 'medium' | 'low';
  source: 'gemini_vision' | 'deterministic_parser' | 'gemini_voice';
  warnings: string[];
  rawSummary?: string;
}

const VALID_GLUCOSE_TYPES = new Set<GlucoseType>(['FASTING', 'POST_PRANDIAL', 'RANDOM']);
const ALLOWED_IMAGE_MIME_TYPES = new Set(['image/jpeg', 'image/jpg', 'image/png', 'image/webp']);
const ALLOWED_AUDIO_MIME_TYPES = new Set([
  'audio/webm',
  'audio/mp4',
  'audio/m4a',
  'audio/x-m4a',
  'audio/aac',
  'audio/mpeg',
  'audio/mp3',
  'audio/wav',
  'audio/ogg',
]);
const MAX_MEDIA_BYTES = 4.5 * 1024 * 1024;

function getGeminiClient(): GoogleGenerativeAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) return null;
  return new GoogleGenerativeAI(apiKey);
}

/**
 * Honor configured GEMINI_MODEL first (e.g. gemini-3.5-flash-lite), then fall back to verified active aliases.
 */
export function getModelCandidates(): string[] {
  const configured = process.env.GEMINI_MODEL?.trim();
  return Array.from(
    new Set([
      configured || 'gemini-3.5-flash-lite',
      'gemini-flash-lite-latest',
      'gemini-3.5-flash-lite',
      'gemini-3.5-flash',
      'gemini-3.8-flash',
    ])
  );
}

async function generateWithTimeout<T>(promise: Promise<T>, timeoutMs = 15000): Promise<T> {
  return Promise.race([
    promise,
    new Promise<T>((_, reject) =>
      setTimeout(() => reject(new Error(`Gemini request timed out after ${timeoutMs}ms`)), timeoutMs)
    ),
  ]);
}

function toFiniteNumber(val: unknown): number | undefined {
  if (val === null || val === undefined || val === '') return undefined;
  const num = typeof val === 'number' ? val : Number(String(val).replace(/[^\d.-]/g, ''));
  return Number.isFinite(num) ? num : undefined;
}

/**
 * Normalize temperature to °F (matching vitals.validator.ts 85-115 °F range).
 * Automatically converts plausible Celsius values (32-44) or explicit 'C' unit to °F.
 */
export function normalizeTemperatureFahrenheit(
  value: unknown,
  explicitUnit?: string
): { value?: number; convertedFromCelsius: boolean } {
  const num = toFiniteNumber(value);
  if (num === undefined) return { convertedFromCelsius: false };

  const unit = (explicitUnit || '').toLowerCase().trim();
  const isCelsius =
    unit.startsWith('c') || (!unit.startsWith('f') && num >= 32 && num <= 44);

  const tempF = isCelsius ? Number(((num * 9) / 5 + 32).toFixed(1)) : Number(num.toFixed(1));
  if (tempF < 85 || tempF > 115) {
    return { convertedFromCelsius: false };
  }
  return { value: tempF, convertedFromCelsius: isCelsius };
}

/**
 * Enforce identical physiological bounds as src/validators/vitals.validator.ts
 * so extracted values never fail DB validation or represent impossible metrics.
 */
export function sanitizeExtractedVitals(
  raw: Record<string, unknown>,
  warnings: string[] = []
): ExtractedVitals {
  const clean: ExtractedVitals = {};

  const sys = toFiniteNumber(raw.systolicBp);
  const dia = toFiniteNumber(raw.diastolicBp);
  if (sys !== undefined && dia !== undefined) {
    const sysInt = Math.round(sys);
    const diaInt = Math.round(dia);
    if (sysInt >= 40 && sysInt <= 300 && diaInt >= 20 && diaInt <= 200) {
      if (sysInt > diaInt) {
        clean.systolicBp = sysInt;
        clean.diastolicBp = diaInt;
      } else {
        warnings.push('Ignored BP pair because systolic was not higher than diastolic.');
      }
    }
  } else if (sys !== undefined || dia !== undefined) {
    warnings.push('Both systolic and diastolic BP numbers are required together.');
  }

  const glucose = toFiniteNumber(raw.bloodGlucose);
  if (glucose !== undefined && glucose >= 20 && glucose <= 1000) {
    clean.bloodGlucose = Number(glucose.toFixed(1));
    const gTypeRaw = String(raw.glucoseType || '').toUpperCase().trim() as GlucoseType;
    if (VALID_GLUCOSE_TYPES.has(gTypeRaw)) {
      clean.glucoseType = gTypeRaw;
    }
  }

  const weight = toFiniteNumber(raw.weight);
  if (weight !== undefined) {
    const unit = String(raw.weightUnit || '').toLowerCase();
    const weightKg = unit.includes('lb') || unit.includes('pound')
      ? Number((weight * 0.453592).toFixed(1))
      : Number(weight.toFixed(1));
    if (weightKg >= 1 && weightKg <= 500) {
      clean.weight = weightKg;
    }
  }

  const hr = toFiniteNumber(raw.heartRate);
  if (hr !== undefined) {
    const hrInt = Math.round(hr);
    if (hrInt >= 25 && hrInt <= 300) {
      clean.heartRate = hrInt;
    }
  }

  const spo2 = toFiniteNumber(raw.spO2);
  if (spo2 !== undefined && spo2 >= 50 && spo2 <= 100) {
    clean.spO2 = Number(spo2.toFixed(1));
  }

  const tempResult = normalizeTemperatureFahrenheit(
    raw.temperature,
    typeof raw.temperatureUnit === 'string' ? raw.temperatureUnit : undefined
  );
  if (tempResult.value !== undefined) {
    clean.temperature = tempResult.value;
    if (tempResult.convertedFromCelsius) {
      warnings.push(`Converted body temperature from Celsius to ${tempResult.value} °F.`);
    }
  }

  if (typeof raw.notes === 'string' && raw.notes.trim()) {
    clean.notes = raw.notes.trim().slice(0, 500);
  }

  return clean;
}

function detectGlucoseTypeFromText(text: string): GlucoseType | undefined {
  const lower = text.toLowerCase();
  if (
    /\b(fasting|fbs|khali\s*pet|khaali\s*pet|empty\s*stomach|before\s*(?:food|meal|breakfast|khana))\b/.test(
      lower
    )
  ) {
    return 'FASTING';
  }
  if (
    /\b(pp|ppbs|post\s*-?\s*prandial|postprandial|after\s*(?:food|meal|lunch|dinner|breakfast|khana)|khan[ae]\s*ke\s*baad)\b/.test(
      lower
    )
  ) {
    return 'POST_PRANDIAL';
  }
  if (/\b(random|rbs|anytime)\b/.test(lower)) {
    return 'RANDOM';
  }
  return undefined;
}

/**
 * Deterministic zero-latency parser supporting English & Hinglish spoken vitals.
 * Handles examples like:
 * - "BP 132 by 84, khali pet sugar 118, pulse 76"
 * - "blood pressure 124/78 spo2 98 weight 68.5 kg temp 100.4 F"
 * - "subah khali pet sugar hai 105 aur bukhar 38.2 C"
 */
export function parseVitalsTranscript(transcript: string): VitalsExtractionResult {
  const text = (transcript || '').trim();
  const warnings: string[] = [];
  const raw: Record<string, unknown> = {};

  if (!text) {
    return {
      vitals: {},
      confidence: 'low',
      source: 'deterministic_parser',
      warnings: ['Please enter or speak at least one vital reading.'],
    };
  }

  // 1. Blood Pressure (explicit keyword OR unambiguous N/N pair not formatted like DD/MM/YYYY)
  const bpExplicit = text.match(
    /(?:blood\s*pressure|b\.?p\.?|pressure|systolic)\s*(?:is|hai|was|tha|at|:|=)?\s*(\d{2,3})\s*(?:\/|by|over|upon|to|aur|and|-|\s)\s*(\d{2,3})/i
  );
  if (bpExplicit) {
    raw.systolicBp = Number(bpExplicit[1]);
    raw.diastolicBp = Number(bpExplicit[2]);
  } else {
    // Strip dates like 12/05/2026 before checking bare NN/NN
    const withoutDates = text.replace(/\b\d{1,2}\/\d{1,2}\/\d{2,4}\b/g, ' ');
    const bpBare = withoutDates.match(/\b(\d{2,3})\s*\/\s*(\d{2,3})(?:\s*mmhg)?\b/i);
    if (bpBare) {
      const s = Number(bpBare[1]);
      const d = Number(bpBare[2]);
      if (s >= 70 && s <= 260 && d >= 40 && d <= 150) {
        raw.systolicBp = s;
        raw.diastolicBp = d;
      }
    }
  }

  // 2. Blood Glucose (supports Hinglish prefix like "khali pet sugar 118" or "fbs 110")
  const sugarMatch =
    text.match(
      /(?:blood\s*sugar|blood\s*glucose|sugar|glucose|fbs|ppbs|rbs|madhumeh)(?:\s+(?:fasting|khali\s*pet|khaali\s*pet|random|pp|post\s*meal|khane\s*ke\s*baad))?\s*(?:level|reading|is|hai|was|tha|:|=)?\s*(\d{2,3}(?:\.\d{1,2})?)\s*(?:mg\/?dl|mg)?/i
    ) ||
    text.match(
      /(?:fasting|khali\s*pet|khaali\s*pet|random|pp|post\s*prandial)\s*(?:sugar|glucose)\s*(?:is|hai|:|=)?\s*(\d{2,3}(?:\.\d{1,2})?)/i
    );
  if (sugarMatch) {
    raw.bloodGlucose = Number(sugarMatch[1]);
    raw.glucoseType = detectGlucoseTypeFromText(text) || 'RANDOM';
  }

  // 3. Heart Rate / Pulse
  const hrMatch =
    text.match(
      /(?:heart\s*rate|pulse\s*rate|pulse|dhadkan|hr)\s*(?:is|hai|was|tha|:|=)?\s*(\d{2,3})\s*(?:bpm)?/i
    ) || text.match(/\b(\d{2,3})\s*bpm\b/i);
  if (hrMatch) {
    raw.heartRate = Number(hrMatch[1]);
  }

  // 4. SpO2 / Oxygen Saturation
  const spo2Match = text.match(
    /(?:spo2|sp\s*o2|oxygen(?:\s*saturation)?|o2(?:\s*level)?|oximeter)\s*(?:is|hai|was|tha|:|=)?\s*(\d{2,3}(?:\.\d)?)\s*%?/i
  );
  if (spo2Match) {
    raw.spO2 = Number(spo2Match[1]);
  }

  // 5. Weight (kg or lbs)
  const weightMatch =
    text.match(
      /(?:body\s*weight|weight|wajan|vajan|wt)\s*(?:is|hai|was|tha|:|=)?\s*(\d{2,3}(?:\.\d{1,2})?)\s*(kg|kgs|kilo|kilogram|kilograms|lb|lbs|pound|pounds)?/i
    ) || text.match(/\b(\d{2,3}(?:\.\d{1,2})?)\s*(kg|kgs|kilo|kilogram|lb|lbs|pound|pounds)\b/i);
  if (weightMatch) {
    raw.weight = Number(weightMatch[1]);
    raw.weightUnit = weightMatch[2] || 'kg';
  }

  // 6. Body Temperature / Fever
  const tempMatch = text.match(
    /(?:temperature|temp|fever|bukhar|bukhaar|taap)\s*(?:is|hai|was|tha|:|=)?\s*(\d{2,3}(?:\.\d{1,2})?)\s*°?\s*(f|fahrenheit|c|celsius|centigrade)?/i
  );
  if (tempMatch) {
    raw.temperature = Number(tempMatch[1]);
    raw.temperatureUnit = tempMatch[2] || '';
  }

  const vitals = sanitizeExtractedVitals(raw, warnings);
  const count = Object.keys(vitals).filter((k) => k !== 'glucoseType' && k !== 'notes').length;

  return {
    vitals,
    confidence: count >= 2 ? 'high' : count === 1 ? 'medium' : 'low',
    source: 'deterministic_parser',
    warnings,
    rawSummary: count > 0 ? `Parsed ${count} reading${count > 1 ? 's' : ''} from your input.` : undefined,
  };
}

function parseJsonResponse(text: string): Record<string, unknown> {
  const cleaned = text.replace(/```json|```/gi, '').trim();
  const parsed = JSON.parse(cleaned);
  return typeof parsed === 'object' && parsed !== null ? parsed : {};
}

/**
 * Gemini voice enrichment fallback when phrasing is unusual or conversational Hindi/regional.
 */
export async function parseVitalsFromVoiceInput(transcript: string): Promise<VitalsExtractionResult> {
  const deterministic = parseVitalsTranscript(transcript);
  const extractedCount = Object.keys(deterministic.vitals).filter(
    (k) => k !== 'glucoseType' && k !== 'notes'
  ).length;

  // Deterministic parser already extracted concrete numbers fast and reliably
  if (extractedCount > 0) {
    return deterministic;
  }

  const client = getGeminiClient();
  if (!client || !transcript.trim()) {
    return {
      ...deterministic,
      warnings:
        deterministic.warnings.length > 0
          ? deterministic.warnings
          : ['Could not identify vital numbers. Try e.g. "BP 128/82, pulse 74, sugar 110 fasting".'],
    };
  }

  const prompt = `You extract medical vitals spoken by a patient in English, Hindi, or Hinglish into strict JSON.
Input: "${transcript.replace(/"/g, '\\"')}"

Return ONLY JSON matching this schema (omit or null any metric NOT explicitly mentioned; NEVER guess or invent numbers):
{
  "systolicBp": number | null,
  "diastolicBp": number | null,
  "bloodGlucose": number | null,
  "glucoseType": "FASTING" | "POST_PRANDIAL" | "RANDOM" | null,
  "weight": number | null,
  "weightUnit": "kg" | "lbs" | null,
  "heartRate": number | null,
  "spO2": number | null,
  "temperature": number | null,
  "temperatureUnit": "F" | "C" | null,
  "notes": string | null
}`;

  for (const modelName of getModelCandidates()) {
    try {
      const model = client.getGenerativeModel({
        model: modelName,
        generationConfig: {
          responseMimeType: 'application/json',
          temperature: 0.1,
        },
      });
      const result = await generateWithTimeout(model.generateContent(prompt));
      const parsed = parseJsonResponse(result.response.text());
      const warnings: string[] = [];
      const vitals = sanitizeExtractedVitals(parsed, warnings);
      const count = Object.keys(vitals).filter((k) => k !== 'glucoseType' && k !== 'notes').length;

      return {
        vitals,
        confidence: count >= 1 ? 'high' : 'low',
        source: 'gemini_voice',
        warnings:
          count === 0
            ? ['No numeric vital readings found in your spoken input.']
            : warnings,
        rawSummary: count > 0 ? `AI extracted ${count} reading${count > 1 ? 's' : ''}.` : undefined,
      };
    } catch {
      continue;
    }
  }

  return deterministic;
}

/**
 * Shared validator for incoming base64 or data-URI media payloads (handles codecs like audio/webm;codecs=opus).
 */
function parseMediaPayload(
  rawPayload: string,
  allowedMimes: Set<string>,
  kindLabel: 'image' | 'audio',
  mimeTypeHint?: string
): { data: string; mimeType: string } | { error: string } {
  const trimmed = (rawPayload || '').trim();
  if (!trimmed) {
    return { error: `${kindLabel === 'image' ? 'Image' : 'Audio'} payload is required.` };
  }

  let mimeType = (mimeTypeHint || (kindLabel === 'image' ? 'image/jpeg' : 'audio/webm'))
    .toLowerCase()
    .split(';')[0]
    .trim();
  let base64Data = trimmed;

  const dataUriMatch = trimmed.match(/^data:([^;]+)(?:;[^,]+)*;base64,(.+)$/i);
  if (dataUriMatch) {
    mimeType = dataUriMatch[1].toLowerCase().trim();
    base64Data = dataUriMatch[2].trim();
  }

  if (mimeType === 'image/jpg') mimeType = 'image/jpeg';
  if (mimeType === 'audio/m4a' || mimeType === 'audio/x-m4a') mimeType = 'audio/mp4';
  if (mimeType === 'audio/mp3') mimeType = 'audio/mpeg';

  if (!allowedMimes.has(mimeType)) {
    return {
      error:
        kindLabel === 'image'
          ? 'Unsupported image format. Please upload a JPEG, PNG, or WebP photo.'
          : 'Unsupported audio format. Please record WebM, MP4/M4A, WAV, OGG, or MP3 audio.',
    };
  }

  const approxBytes = Math.ceil((base64Data.length * 3) / 4);
  if (approxBytes > MAX_MEDIA_BYTES) {
    return {
      error: `${kindLabel === 'image' ? 'Image' : 'Audio clip'} is too large (max 4.5 MB).`,
    };
  }

  if (!/^[A-Za-z0-9+/=\s]+$/.test(base64Data)) {
    return { error: `Invalid base64 ${kindLabel} data.` };
  }

  return { data: base64Data.replace(/\s+/g, ''), mimeType };
}

/**
 * Parse and validate incoming base64 or data-URI image payload.
 */
export function parseImagePayload(
  imageBase64: string,
  mimeTypeHint?: string
): { data: string; mimeType: string } | { error: string } {
  return parseMediaPayload(imageBase64, ALLOWED_IMAGE_MIME_TYPES, 'image', mimeTypeHint);
}

/**
 * Parse and validate incoming base64 or data-URI audio clip payload.
 */
export function parseAudioPayload(
  audioBase64: string,
  mimeTypeHint?: string
): { data: string; mimeType: string } | { error: string } {
  return parseMediaPayload(audioBase64, ALLOWED_AUDIO_MIME_TYPES, 'audio', mimeTypeHint);
}

/**
 * Use Gemini Multimodal Audio to listen to spoken Hindi/Hinglish/English recordings
 * and extract structured vitals (works in browsers/apps without Web Speech API).
 */
export async function extractVitalsFromAudio(
  audioBase64: string,
  mimeTypeHint?: string
): Promise<VitalsExtractionResult | { error: string; status: number }> {
  const parsedAudio = parseAudioPayload(audioBase64, mimeTypeHint);
  if ('error' in parsedAudio) {
    return { error: parsedAudio.error, status: 400 };
  }

  const client = getGeminiClient();
  if (!client) {
    return {
      error: 'AI Voice extractor is not configured on the server (missing GEMINI_API_KEY).',
      status: 503,
    };
  }

  const prompt = `Listen carefully to this patient speaking their home health vitals in English, Hindi, or Hinglish.
Convert spoken numbers (e.g., "ek sau tees by assi", "khali pet sugar ek sau barah", "bukhar ek sau ek point do") accurately into JSON.
NEVER invent numbers that were not spoken.

Return ONLY valid JSON:
{
  "transcript": string | null,
  "systolicBp": number | null,
  "diastolicBp": number | null,
  "bloodGlucose": number | null,
  "glucoseType": "FASTING" | "POST_PRANDIAL" | "RANDOM" | null,
  "weight": number | null,
  "weightUnit": "kg" | "lbs" | null,
  "heartRate": number | null,
  "spO2": number | null,
  "temperature": number | null,
  "temperatureUnit": "F" | "C" | null,
  "warning": string | null
}`;

  let lastError: string | null = null;
  for (const modelName of getModelCandidates()) {
    try {
      const model = client.getGenerativeModel({
        model: modelName,
        generationConfig: {
          responseMimeType: 'application/json',
          temperature: 0.1,
        },
      });
      const result = await generateWithTimeout(
        model.generateContent([
          prompt,
          {
            inlineData: {
              mimeType: parsedAudio.mimeType,
              data: parsedAudio.data,
            },
          },
        ])
      );

      const parsed = parseJsonResponse(result.response.text());
      const warnings: string[] = [];
      if (typeof parsed.warning === 'string' && parsed.warning.trim()) {
        warnings.push(parsed.warning.trim());
      }
      const vitals = sanitizeExtractedVitals(parsed, warnings);
      const count = Object.keys(vitals).filter((k) => k !== 'glucoseType' && k !== 'notes').length;

      return {
        vitals,
        confidence: count >= 2 ? 'high' : count === 1 ? 'medium' : 'low',
        source: 'gemini_voice',
        warnings:
          count === 0 && warnings.length === 0
            ? ['Could not hear any numeric vital readings clearly. Speak clearly and try again.']
            : warnings,
        rawSummary:
          typeof parsed.transcript === 'string' && parsed.transcript.trim()
            ? parsed.transcript.trim()
            : undefined,
      };
    } catch (err: any) {
      lastError = err?.message || 'Audio extraction failed';
      continue;
    }
  }

  return {
    error: lastError || 'AI Audio extraction temporarily unavailable.',
    status: 502,
  };
}

/**
 * Use Gemini Multimodal Vision to read LCD / OLED / screenshot displays of home medical devices:
 * BP cuffs (Omron, Dr. Morepen, Beurer), glucometers (Accu-Chek, OneTouch),
 * finger pulse oximeters, digital thermometers, weighing scales, or fitness watch apps.
 */
export async function extractVitalsFromImage(
  imageBase64: string,
  mimeTypeHint?: string
): Promise<VitalsExtractionResult | { error: string; status: number }> {
  const parsedImg = parseImagePayload(imageBase64, mimeTypeHint);
  if ('error' in parsedImg) {
    return { error: parsedImg.error, status: 400 };
  }

  const client = getGeminiClient();
  if (!client) {
    return {
      error: 'AI Vision scanner is not configured on the server (missing GEMINI_API_KEY).',
      status: 503,
    };
  }

  const prompt = `You are a careful medical device OCR assistant helping a patient log readings from a photo of their home monitor (e.g., digital BP monitor, glucometer, fingertip pulse oximeter, thermometer, weighing scale, or smartwatch health screen).

STRICT RULES:
1. Extract ONLY numbers that are CLEARLY VISIBLE on the screen/display in the photo.
2. NEVER guess, estimate, or hallucinate unreadable/glared/cropped numbers. If unclear or not a health device, set metrics to null and explain why in "warning".
3. Common monitor layouts:
   - Digital BP monitors show SYS (top, higher number), DIA (middle, lower number), and PUL (bottom, heart rate bpm).
   - Pulse oximeters show SpO2 (%) and PR (bpm pulse rate). Watch out for decimal vs integer, and don't confuse Perfusion Index (PI% e.g. 2.4%) with SpO2.
   - Weighing scales: note kg vs lbs in "weightUnit".
   - Thermometers: note F vs C in "temperatureUnit".

Return ONLY valid JSON:
{
  "detectedDevice": string | null,
  "confidence": "high" | "medium" | "low",
  "systolicBp": number | null,
  "diastolicBp": number | null,
  "heartRate": number | null,
  "spO2": number | null,
  "bloodGlucose": number | null,
  "glucoseType": "FASTING" | "POST_PRANDIAL" | "RANDOM" | null,
  "weight": number | null,
  "weightUnit": "kg" | "lbs" | null,
  "temperature": number | null,
  "temperatureUnit": "F" | "C" | null,
  "warning": string | null,
  "rawSummary": string | null
}`;

  let lastError: string | null = null;

  for (const modelName of getModelCandidates()) {
    try {
      const model = client.getGenerativeModel({
        model: modelName,
        generationConfig: {
          responseMimeType: 'application/json',
          temperature: 0.1,
        },
      });

      const result = await generateWithTimeout(
        model.generateContent([
          prompt,
          {
            inlineData: {
              mimeType: parsedImg.mimeType,
              data: parsedImg.data,
            },
          },
        ])
      );

      const parsed = parseJsonResponse(result.response.text());
      const warnings: string[] = [];
      if (typeof parsed.warning === 'string' && parsed.warning.trim()) {
        warnings.push(parsed.warning.trim());
      }

      const vitals = sanitizeExtractedVitals(parsed, warnings);
      const count = Object.keys(vitals).filter((k) => k !== 'glucoseType' && k !== 'notes').length;

      const confRaw = String(parsed.confidence || '').toLowerCase();
      const confidence: 'high' | 'medium' | 'low' =
        count === 0
          ? 'low'
          : confRaw === 'high' || confRaw === 'medium' || confRaw === 'low'
          ? (confRaw as 'high' | 'medium' | 'low')
          : 'medium';

      if (count === 0 && warnings.length === 0) {
        warnings.push(
          'Could not clearly read any medical monitor numbers from this image. Try closer lighting with no glare.'
        );
      }

      return {
        vitals,
        detectedDevice:
          typeof parsed.detectedDevice === 'string' && parsed.detectedDevice.trim()
            ? parsed.detectedDevice.trim()
            : undefined,
        confidence,
        source: 'gemini_vision',
        warnings,
        rawSummary:
          typeof parsed.rawSummary === 'string' && parsed.rawSummary.trim()
            ? parsed.rawSummary.trim()
            : undefined,
      };
    } catch (err: any) {
      lastError = err?.message || 'Vision extraction failed';
      continue;
    }
  }

  return {
    error: lastError || 'AI Vision service temporarily unavailable. Please enter vitals manually or try Voice entry.',
    status: 502,
  };
}
