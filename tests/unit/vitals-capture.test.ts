import {
  parseVitalsTranscript,
  sanitizeExtractedVitals,
  parseImagePayload,
  parseAudioPayload,
  getModelCandidates,
  normalizeTemperatureFahrenheit,
} from '../../src/services/vitals-capture.service';

describe('Vitals Smart Capture Service Unit Tests', () => {
  describe('parseVitalsTranscript (English & Hinglish voice log)', () => {
    it('extracts Hinglish BP, fasting sugar, pulse, SpO2, and weight accurately', () => {
      const result = parseVitalsTranscript(
        'BP 134 by 86, khali pet sugar 118, pulse 76, spo2 98%, wajan 72.5 kg'
      );

      expect(result.confidence).toBe('high');
      expect(result.vitals.systolicBp).toBe(134);
      expect(result.vitals.diastolicBp).toBe(86);
      expect(result.vitals.bloodGlucose).toBe(118);
      expect(result.vitals.glucoseType).toBe('FASTING');
      expect(result.vitals.heartRate).toBe(76);
      expect(result.vitals.spO2).toBe(98);
      expect(result.vitals.weight).toBe(72.5);
    });

    it('detects post-prandial sugar and automatically converts Celsius fever to Fahrenheit', () => {
      const result = parseVitalsTranscript('khane ke baad sugar 164 aur bukhar 38.2 C');

      expect(result.vitals.bloodGlucose).toBe(164);
      expect(result.vitals.glucoseType).toBe('POST_PRANDIAL');
      expect(result.vitals.temperature).toBe(100.8);
      expect(result.warnings.some((w) => w.includes('Celsius'))).toBe(true);
    });

    it('converts pounds to kilograms and extracts bare bpm', () => {
      const result = parseVitalsTranscript('weight 154 lbs, 74 bpm');

      expect(result.vitals.weight).toBe(69.9);
      expect(result.vitals.heartRate).toBe(74);
    });

    it('ignores calendar dates so DD/MM/YYYY is never mistaken for blood pressure', () => {
      const result = parseVitalsTranscript('Checked on 29/11/2026 feeling fine');

      expect(result.vitals.systolicBp).toBeUndefined();
      expect(result.vitals.diastolicBp).toBeUndefined();
    });

    it('returns low confidence and warning on empty input', () => {
      const result = parseVitalsTranscript('   ');

      expect(result.confidence).toBe('low');
      expect(result.vitals).toEqual({});
      expect(result.warnings.length).toBeGreaterThan(0);
    });
  });

  describe('sanitizeExtractedVitals & temperature normalization', () => {
    it('rejects inverted BP where systolic <= diastolic and drops out-of-range vitals', () => {
      const warnings: string[] = [];
      const clean = sanitizeExtractedVitals(
        {
          systolicBp: 80,
          diastolicBp: 120,
          spO2: 112,
          heartRate: 450,
          temperature: 140,
        },
        warnings
      );

      expect(clean.systolicBp).toBeUndefined();
      expect(clean.diastolicBp).toBeUndefined();
      expect(clean.spO2).toBeUndefined();
      expect(clean.heartRate).toBeUndefined();
      expect(clean.temperature).toBeUndefined();
      expect(warnings.some((w) => w.includes('systolic'))).toBe(true);
    });

    it('normalizes 37.0 C to 98.6 F cleanly', () => {
      const norm = normalizeTemperatureFahrenheit(37.0, 'C');
      expect(norm.value).toBe(98.6);
      expect(norm.convertedFromCelsius).toBe(true);
    });
  });

  describe('parseImagePayload validation', () => {
    it('accepts valid JPEG data URI and normalizes image/jpg mime type', () => {
      const res = parseImagePayload('data:image/jpg;base64,/9j/4AAQSkZJRg==');
      expect('error' in res).toBe(false);
      if (!('error' in res)) {
        expect(res.mimeType).toBe('image/jpeg');
        expect(res.data).toBe('/9j/4AAQSkZJRg==');
      }
    });

    it('rejects unsupported file formats such as PDF or SVG', () => {
      const res = parseImagePayload('data:application/pdf;base64,JVBERi0xLjQ=');
      expect('error' in res).toBe(true);
    });

    it('rejects oversized image payloads (>4.5 MB)', () => {
      const huge = 'data:image/png;base64,' + 'A'.repeat(6_500_000);
      const res = parseImagePayload(huge);
      expect('error' in res).toBe(true);
    });
  });

  describe('parseAudioPayload & Gemini model priority', () => {
    it('strips codec parameters like audio/webm;codecs=opus cleanly', () => {
      const res = parseAudioPayload('data:audio/webm;codecs=opus;base64,GkXfo59ChoEBQveBAULygQ==');
      expect('error' in res).toBe(false);
      if (!('error' in res)) {
        expect(res.mimeType).toBe('audio/webm');
      }
    });

    it('honors configured GEMINI_MODEL first with active fallback chain', () => {
      const prev = process.env.GEMINI_MODEL;
      process.env.GEMINI_MODEL = 'gemini-3.5-flash-lite';
      const candidates = getModelCandidates();
      expect(candidates[0]).toBe('gemini-3.5-flash-lite');
      expect(candidates).toContain('gemini-flash-lite-latest');
      process.env.GEMINI_MODEL = prev;
    });
  });
});
