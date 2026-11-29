import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  View,
  Text,
  ScrollView,
  RefreshControl,
  TouchableOpacity,
  Modal,
  TextInput,
  ActivityIndicator,
  Alert,
  Image,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import Svg, { Polyline, Circle, Line } from 'react-native-svg';
import {
  Activity,
  Heart,
  Droplets,
  Scale,
  Camera,
  Upload,
  Mic,
  Plus,
  Sparkles,
  AlertTriangle,
  CheckCircle2,
  Trash2,
  X,
  Thermometer,
  Save,
} from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ScreenHeader } from '../components/ScreenHeader';
import { Card } from '../components/UI';
import { Button } from '../components/Button';
import { useTheme } from '../lib/theme-context';
import { api } from '../lib/api';
import { pickFromGallery, takePhotoWithCamera } from '../lib/avatar-picker';

interface TrendPoint {
  id: string;
  date: string;
  isoDate: string;
  timestamp: number;
  bloodGlucose: number | null;
  glucoseType?: string | null;
  systolicBp: number | null;
  diastolicBp: number | null;
  weight: number | null;
  heartRate: number | null;
  spO2: number | null;
  temperature?: number | null;
  notes?: string | null;
}

interface ClinicalAlert {
  id: string;
  severity: 'INFO' | 'WARNING' | 'CRITICAL';
  title: string;
  titleHindi?: string;
  message: string;
  messageHindi?: string;
}

interface ExtractedDraft {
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

export default function MobileVitalsScreen() {
  const insets = useSafeAreaInsets();
  const { isDark } = useTheme();

  const [timeRange, setTimeRange] = useState<'7' | '14' | '30' | 'all'>('30');
  const [activeMetric, setActiveMetric] = useState<'glucose' | 'bp' | 'weight'>('bp');
  const [timeSeries, setTimeSeries] = useState<TrendPoint[]>([]);
  const [alerts, setAlerts] = useState<ClinicalAlert[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  // Manual Log Modal
  const [showLogModal, setShowLogModal] = useState(false);
  const [savingLog, setSavingLog] = useState(false);
  const [logForm, setLogForm] = useState({
    bloodGlucose: '',
    glucoseType: 'FASTING' as 'FASTING' | 'POST_PRANDIAL' | 'RANDOM',
    systolicBp: '',
    diastolicBp: '',
    weight: '',
    heartRate: '',
    spO2: '',
    temperature: '',
    notes: '',
  });

  // Smart Home Capture Modal (AI Photo OCR + Voice/Hinglish Parser)
  const [showSmartModal, setShowSmartModal] = useState(false);
  const [smartTab, setSmartTab] = useState<'photo' | 'voice'>('photo');
  const [photoPreview, setPhotoPreview] = useState<string | null>(null);
  const [scanningPhoto, setScanningPhoto] = useState(false);
  const [detectedDevice, setDetectedDevice] = useState<string | null>(null);
  const [smartWarnings, setSmartWarnings] = useState<string[]>([]);
  const [voiceInput, setVoiceInput] = useState('');
  const [parsingVoice, setParsingVoice] = useState(false);
  const [extractedDraft, setExtractedDraft] = useState<ExtractedDraft>({});
  const [savingDraft, setSavingDraft] = useState(false);

  const fetchVitals = useCallback(async () => {
    try {
      const res = await api.get<any>(`/vitals/trends?days=${timeRange}`);
      if (res?.success && res.data) {
        setTimeSeries(Array.isArray(res.data.timeSeries) ? res.data.timeSeries : []);
        setAlerts(Array.isArray(res.data.insights?.alerts) ? res.data.insights.alerts : []);
      }
    } catch (err) {
      console.warn('Could not load vitals:', err);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [timeRange]);

  useEffect(() => {
    fetchVitals();
  }, [fetchVitals]);

  // Independent latest recorded non-null readings (ZERO hardcoded fake values)
  const latest = useMemo(() => {
    let glucose: TrendPoint | undefined;
    let bp: TrendPoint | undefined;
    let weight: TrendPoint | undefined;
    let heartRate: TrendPoint | undefined;
    let spO2: TrendPoint | undefined;
    let temperature: TrendPoint | undefined;

    for (let i = timeSeries.length - 1; i >= 0; i--) {
      const pt = timeSeries[i];
      if (!glucose && pt.bloodGlucose != null) glucose = pt;
      if (!bp && pt.systolicBp != null && pt.diastolicBp != null) bp = pt;
      if (!weight && pt.weight != null) weight = pt;
      if (!heartRate && pt.heartRate != null) heartRate = pt;
      if (!spO2 && pt.spO2 != null) spO2 = pt;
      if (!temperature && pt.temperature != null) temperature = pt;
    }
    return { glucose, bp, weight, heartRate, spO2, temperature };
  }, [timeSeries]);

  const chartSeries = useMemo(() => {
    const filtered = timeSeries.filter((p) => {
      if (activeMetric === 'glucose') return p.bloodGlucose != null;
      if (activeMetric === 'bp') return p.systolicBp != null && p.diastolicBp != null;
      return p.weight != null;
    });

    if (filtered.length === 0) return null;

    const vals: number[] = [];
    filtered.forEach((p) => {
      if (activeMetric === 'glucose' && p.bloodGlucose != null) vals.push(p.bloodGlucose);
      if (activeMetric === 'bp' && p.systolicBp != null && p.diastolicBp != null) {
        vals.push(p.systolicBp, p.diastolicBp);
      }
      if (activeMetric === 'weight' && p.weight != null) vals.push(p.weight);
    });

    const minV = Math.max(0, Math.min(...vals) - 10);
    const maxV = Math.max(...vals) + 10;
    const span = Math.max(10, maxV - minV);
    const W = 300;
    const H = 140;
    const padX = 14;
    const padY = 16;

    const mapPoint = (idx: number, val: number) => {
      const x =
        filtered.length === 1
          ? W / 2
          : padX + (idx / (filtered.length - 1)) * (W - padX * 2);
      const y = padY + (1 - (val - minV) / span) * (H - padY * 2);
      return { x, y, val };
    };

    const primary = filtered.map((p, i) => {
      const val =
        activeMetric === 'glucose'
          ? p.bloodGlucose!
          : activeMetric === 'bp'
          ? p.systolicBp!
          : p.weight!;
      return mapPoint(i, val);
    });

    const secondary =
      activeMetric === 'bp'
        ? filtered.map((p, i) => mapPoint(i, p.diastolicBp!))
        : [];

    return {
      W,
      H,
      primaryStr: primary.map((pt) => `${pt.x.toFixed(1)},${pt.y.toFixed(1)}`).join(' '),
      secondaryStr: secondary.map((pt) => `${pt.x.toFixed(1)},${pt.y.toFixed(1)}`).join(' '),
      primary,
      secondary,
    };
  }, [timeSeries, activeMetric]);

  const handleScanDevicePhoto = async (useCamera: boolean) => {
    const res = useCamera
      ? await takePhotoWithCamera({ allowsEditing: false, quality: 0.75 })
      : await pickFromGallery({ allowsEditing: false, quality: 0.75 });

    if (!res.success) {
      if (res.isUnsupportedInExpoGo) {
        Alert.alert(
          'Expo Go Image Limitation',
          'Camera/Gallery OCR requires an Expo dev build (npx expo run:android). Meanwhile, use the Voice / Hinglish Quick Dictation tab right here!'
        );
      } else if (res.error && res.error !== 'Cancelled') {
        Alert.alert('Photo Error', res.error);
      }
      return;
    }

    if (!res.dataUrl) return;
    setPhotoPreview(res.dataUrl);
    setDetectedDevice(null);
    setSmartWarnings([]);
    setExtractedDraft({});
    setScanningPhoto(true);

    try {
      const response = await api.post<any>('/vitals/extract-from-image', {
        imageBase64: res.dataUrl,
      });
      const data = response?.data || response;
      setDetectedDevice(data.detectedDevice || 'Monitor photo captured');
      setSmartWarnings(Array.isArray(data.warnings) ? data.warnings : []);
      setExtractedDraft(data.vitals || {});

      if (!hasAnyDraft(data.vitals || {})) {
        Alert.alert(
          'No Clear Numbers Read',
          data.warnings?.[0] || 'Retake a closer glare-free photo of your monitor screen.'
        );
      }
    } catch (err: any) {
      Alert.alert('AI OCR Error', err?.message || 'Could not extract digits from photo.');
    } finally {
      setScanningPhoto(false);
    }
  };

  const handleParseVoiceText = async (overrideText?: string) => {
    const text = (overrideText ?? voiceInput).trim();
    if (!text) {
      Alert.alert('Enter or Dictate Readings', 'Use your keyboard mic or type your vitals first.');
      return;
    }

    setParsingVoice(true);
    setSmartWarnings([]);
    try {
      const response = await api.post<any>('/vitals/parse-voice', { transcript: text });
      const data = response?.data || response;
      setExtractedDraft(data.vitals || {});
      setSmartWarnings(Array.isArray(data.warnings) ? data.warnings : []);
      if (!hasAnyDraft(data.vitals || {})) {
        Alert.alert(
          'No Values Matched',
          data.warnings?.[0] || 'Try e.g. "BP 128 by 82, pulse 74, khali pet sugar 112".'
        );
      }
    } catch (err: any) {
      Alert.alert('Parse Error', err?.message || 'Could not parse voice input.');
    } finally {
      setParsingVoice(false);
    }
  };

  const hasAnyDraft = (d: ExtractedDraft) =>
    Boolean(
      (d.systolicBp && d.diastolicBp) ||
        d.bloodGlucose ||
        d.weight ||
        d.heartRate ||
        d.spO2 ||
        d.temperature
    );

  const handleSaveExtractedDraft = async () => {
    if (!hasAnyDraft(extractedDraft)) return;
    setSavingDraft(true);
    try {
      const payload: Record<string, unknown> = {
        recordedAt: new Date().toISOString(),
        notes: extractedDraft.notes || (smartTab === 'photo' ? 'Captured via AI Device Photo Scan' : 'Logged via Voice Quick Dictation'),
      };
      if (extractedDraft.bloodGlucose != null) {
        payload.bloodGlucose = extractedDraft.bloodGlucose;
        payload.glucoseType = extractedDraft.glucoseType || 'RANDOM';
      }
      if (extractedDraft.systolicBp != null) payload.systolicBp = extractedDraft.systolicBp;
      if (extractedDraft.diastolicBp != null) payload.diastolicBp = extractedDraft.diastolicBp;
      if (extractedDraft.weight != null) payload.weight = extractedDraft.weight;
      if (extractedDraft.heartRate != null) payload.heartRate = extractedDraft.heartRate;
      if (extractedDraft.spO2 != null) payload.spO2 = extractedDraft.spO2;
      if (extractedDraft.temperature != null) payload.temperature = extractedDraft.temperature;

      const res = await api.post('/vitals', payload);
      if (!res?.success) throw new Error(res?.message || 'Failed to save vital log');
      setShowSmartModal(false);
      setExtractedDraft({});
      setPhotoPreview(null);
      setVoiceInput('');
      await fetchVitals();
      Alert.alert('Saved!', 'Your smart-captured vitals have been logged to PostgreSQL.');
    } catch (err: any) {
      Alert.alert('Save Failed', err?.message || 'Could not save captured vitals.');
    } finally {
      setSavingDraft(false);
    }
  };

  const handleManualSave = async () => {
    if ((logForm.systolicBp && !logForm.diastolicBp) || (!logForm.systolicBp && logForm.diastolicBp)) {
      Alert.alert('BP Pair Required', 'Enter both Systolic and Diastolic BP numbers together.');
      return;
    }
    if (
      !logForm.bloodGlucose &&
      !logForm.systolicBp &&
      !logForm.weight &&
      !logForm.heartRate &&
      !logForm.spO2 &&
      !logForm.temperature
    ) {
      Alert.alert('Enter Reading', 'Enter at least one vital metric before saving.');
      return;
    }

    setSavingLog(true);
    try {
      const payload: Record<string, unknown> = {
        recordedAt: new Date().toISOString(),
        notes: logForm.notes.trim() || undefined,
      };
      if (logForm.bloodGlucose) {
        payload.bloodGlucose = parseFloat(logForm.bloodGlucose);
        payload.glucoseType = logForm.glucoseType;
      }
      if (logForm.systolicBp) payload.systolicBp = parseInt(logForm.systolicBp, 10);
      if (logForm.diastolicBp) payload.diastolicBp = parseInt(logForm.diastolicBp, 10);
      if (logForm.weight) payload.weight = parseFloat(logForm.weight);
      if (logForm.heartRate) payload.heartRate = parseInt(logForm.heartRate, 10);
      if (logForm.spO2) payload.spO2 = parseFloat(logForm.spO2);
      if (logForm.temperature) payload.temperature = parseFloat(logForm.temperature);

      const res = await api.post('/vitals', payload);
      if (!res?.success) throw new Error(res?.message || 'Save failed');

      setShowLogModal(false);
      setLogForm({
        bloodGlucose: '',
        glucoseType: 'FASTING',
        systolicBp: '',
        diastolicBp: '',
        weight: '',
        heartRate: '',
        spO2: '',
        temperature: '',
        notes: '',
      });
      await fetchVitals();
      Alert.alert('Logged', 'Vitals recorded and AI trend insights updated.');
    } catch (err: any) {
      Alert.alert('Save Error', err?.message || 'Could not log vitals.');
    } finally {
      setSavingLog(false);
    }
  };

  const handleDelete = (id: string) => {
    Alert.alert('Delete Entry', 'Remove this vital reading from your history?', [
      { text: 'Keep', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          try {
            await api.delete(`/vitals/${id}`);
            await fetchVitals();
          } catch (err: any) {
            Alert.alert('Error', err?.message || 'Could not delete entry.');
          }
        },
      },
    ]);
  };

  return (
    <View className="flex-1 bg-[#F6F8F9] dark:bg-[#071320]">
      <ScreenHeader
        title="Health Vitals & AI RPM"
        subtitle="Real readings & Smart Home Capture"
      />

      <ScrollView
        contentContainerStyle={{
          padding: 18,
          paddingBottom: Math.max(insets.bottom + 40, 60),
          gap: 16,
        }}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => {
              setRefreshing(true);
              fetchVitals();
            }}
            colors={['#006D77']}
          />
        }
        showsVerticalScrollIndicator={false}
      >
        {/* Smart Home Capture Bar ("Ghar Baithe Kaise Naapein") */}
        <Card className="p-4 bg-[#0B1F33] border border-[#163656] space-y-3">
          <View className="flex-row items-center justify-between">
            <View className="flex-1 pr-2">
              <View className="flex-row items-center gap-1.5">
                <Sparkles size={14} color="#83C5BE" />
                <Text className="font-inter-bold text-xs uppercase tracking-wider text-[#83C5BE]">
                  Smart Capture at Home
                </Text>
              </View>
              <Text className="font-inter-bold text-base text-white mt-0.5">
                Ghar Baithe Kaise Naapein?
              </Text>
              <Text className="font-inter text-[11px] text-slate-300 mt-0.5">
                Snap your Omron BP, Glucometer or Oximeter photo for AI OCR — or dictate in Hinglish!
              </Text>
            </View>
          </View>

          <View className="flex-row gap-2.5">
            <TouchableOpacity
              onPress={() => {
                setSmartTab('photo');
                setShowSmartModal(true);
              }}
              className="flex-1 py-2.5 px-3 rounded-xl bg-[#006D77] flex-row items-center justify-center gap-1.5"
            >
              <Camera size={15} color="#FFFFFF" />
              <Text className="font-inter-bold text-xs text-white">AI Photo Scan</Text>
            </TouchableOpacity>
            <TouchableOpacity
              onPress={() => {
                setSmartTab('voice');
                setShowSmartModal(true);
              }}
              className="flex-1 py-2.5 px-3 rounded-xl bg-white/15 border border-white/20 flex-row items-center justify-center gap-1.5"
            >
              <Mic size={15} color="#83C5BE" />
              <Text className="font-inter-bold text-xs text-white">Hinglish Dictate</Text>
            </TouchableOpacity>
            <TouchableOpacity
              onPress={() => setShowLogModal(true)}
              className="py-2.5 px-3 rounded-xl bg-white items-center justify-center flex-row gap-1"
            >
              <Plus size={15} color="#0B1F33" />
              <Text className="font-inter-bold text-xs text-[#0B1F33]">Log</Text>
            </TouchableOpacity>
          </View>
        </Card>

        {/* AI Early Warning Alerts */}
        {alerts.length > 0 && (
          <Card className="p-4 bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900 space-y-2">
            <View className="flex-row items-center gap-2">
              <AlertTriangle size={16} color="#E11D48" />
              <Text className="font-inter-bold text-xs text-rose-700 dark:text-rose-300">
                AI Trend Deterioration Alert
              </Text>
            </View>
            {alerts.slice(0, 2).map((a) => (
              <Text key={a.id} className="font-inter text-xs text-slate-700 dark:text-slate-200">
                • <Text className="font-inter-bold">{a.title}:</Text> {a.message}
              </Text>
            ))}
          </Card>
        )}

        {/* Real 4-Card KPI Summary (Zero hardcoded fake values) */}
        <View className="flex-row flex-wrap gap-3">
          <TouchableOpacity
            onPress={() => setActiveMetric('glucose')}
            style={{ width: '48%' }}
            className={`p-4 rounded-2xl border ${
              activeMetric === 'glucose'
                ? 'bg-white dark:bg-[#0B1F33] border-[#006D77]'
                : 'bg-white dark:bg-[#0B1F33] border-[#E2E8F0] dark:border-[#163656]'
            }`}
          >
            <View className="flex-row items-center justify-between">
              <Text className="font-inter-semibold text-xs text-slate-500">Glucose</Text>
              <Droplets size={15} color="#006D77" />
            </View>
            <Text className="font-inter-bold text-2xl text-[#0B1F33] dark:text-white mt-2">
              {latest.glucose?.bloodGlucose ?? '--'}{' '}
              <Text className="font-inter text-xs text-slate-400">mg/dL</Text>
            </Text>
            <Text className="font-inter text-[11px] text-slate-400 mt-1">
              {latest.glucose ? `Logged ${latest.glucose.date}` : 'Not recorded yet'}
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            onPress={() => setActiveMetric('bp')}
            style={{ width: '48%' }}
            className={`p-4 rounded-2xl border ${
              activeMetric === 'bp'
                ? 'bg-white dark:bg-[#0B1F33] border-rose-500'
                : 'bg-white dark:bg-[#0B1F33] border-[#E2E8F0] dark:border-[#163656]'
            }`}
          >
            <View className="flex-row items-center justify-between">
              <Text className="font-inter-semibold text-xs text-slate-500">Blood Pressure</Text>
              <Heart size={15} color="#E11D48" />
            </View>
            <Text className="font-inter-bold text-2xl text-[#0B1F33] dark:text-white mt-2">
              {latest.bp ? `${latest.bp.systolicBp}/${latest.bp.diastolicBp}` : '--/--'}{' '}
              <Text className="font-inter text-xs text-slate-400">mmHg</Text>
            </Text>
            <Text className="font-inter text-[11px] text-slate-400 mt-1">
              {latest.bp
                ? (latest.bp.systolicBp || 0) >= 140 || (latest.bp.diastolicBp || 0) >= 90
                  ? `High (${latest.bp.date})`
                  : (latest.bp.systolicBp || 0) >= 120 || (latest.bp.diastolicBp || 0) >= 80
                  ? `Elevated (${latest.bp.date})`
                  : `Normal (${latest.bp.date})`
                : 'Not recorded yet'}
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            onPress={() => setActiveMetric('weight')}
            style={{ width: '48%' }}
            className={`p-4 rounded-2xl border ${
              activeMetric === 'weight'
                ? 'bg-white dark:bg-[#0B1F33] border-indigo-500'
                : 'bg-white dark:bg-[#0B1F33] border-[#E2E8F0] dark:border-[#163656]'
            }`}
          >
            <View className="flex-row items-center justify-between">
              <Text className="font-inter-semibold text-xs text-slate-500">Weight</Text>
              <Scale size={15} color="#6366F1" />
            </View>
            <Text className="font-inter-bold text-2xl text-[#0B1F33] dark:text-white mt-2">
              {latest.weight?.weight ?? '--'}{' '}
              <Text className="font-inter text-xs text-slate-400">kg</Text>
            </Text>
            <Text className="font-inter text-[11px] text-slate-400 mt-1">
              {latest.weight ? `Logged ${latest.weight.date}` : 'Not recorded yet'}
            </Text>
          </TouchableOpacity>

          <View
            style={{ width: '48%' }}
            className="p-4 rounded-2xl border bg-white dark:bg-[#0B1F33] border-[#E2E8F0] dark:border-[#163656]"
          >
            <View className="flex-row items-center justify-between">
              <Text className="font-inter-semibold text-xs text-slate-500">Pulse &amp; SpO2</Text>
              <Activity size={15} color="#D97706" />
            </View>
            <Text className="font-inter-bold text-xl text-[#0B1F33] dark:text-white mt-2">
              {latest.heartRate?.heartRate ?? '--'}{' '}
              <Text className="font-inter text-xs text-slate-400">bpm</Text> |{' '}
              {latest.spO2?.spO2 != null ? `${latest.spO2.spO2}%` : '--%'}
            </Text>
            <Text className="font-inter text-[11px] text-slate-400 mt-1">
              {latest.temperature?.temperature != null
                ? `Temp: ${latest.temperature.temperature} °F`
                : latest.spO2
                ? `Logged ${latest.spO2.date}`
                : 'Not recorded yet'}
            </Text>
          </View>
        </View>

        {/* Chart & Timeframe Selector */}
        <Card className="p-4 border border-[#E2E8F0] dark:border-[#163656] space-y-3">
          <View className="flex-row items-center justify-between">
            <Text className="font-inter-bold text-sm text-[#0B1F33] dark:text-white capitalize">
              {activeMetric === 'bp' ? 'Blood Pressure' : activeMetric} Trend
            </Text>
            <View className="flex-row gap-1 bg-[#F6F8F9] dark:bg-[#071320] p-1 rounded-xl">
              {(['7', '14', '30', 'all'] as const).map((r) => (
                <TouchableOpacity
                  key={r}
                  onPress={() => setTimeRange(r)}
                  className={`px-2.5 py-1 rounded-lg ${timeRange === r ? 'bg-[#006D77]' : ''}`}
                >
                  <Text className={`font-inter-bold text-[10px] ${timeRange === r ? 'text-white' : 'text-slate-500'}`}>
                    {r === 'all' ? 'All' : `${r}D`}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>
          </View>

          {loading ? (
            <View className="h-36 items-center justify-center">
              <ActivityIndicator color="#006D77" />
            </View>
          ) : !chartSeries ? (
            <View className="h-36 items-center justify-center space-y-2">
              <Activity size={28} color="#94A3B8" />
              <Text className="font-inter text-xs text-slate-400">
                No readings recorded in this range yet.
              </Text>
            </View>
          ) : (
            <View className="items-center">
              <Svg width="100%" height={140} viewBox={`0 0 ${chartSeries.W} ${chartSeries.H}`}>
                <Line x1="10" y1="30" x2="290" y2="30" stroke={isDark ? '#1E293B' : '#E2E8F0'} strokeDasharray="4" />
                <Line x1="10" y1="75" x2="290" y2="75" stroke={isDark ? '#1E293B' : '#E2E8F0'} strokeDasharray="4" />
                <Line x1="10" y1="120" x2="290" y2="120" stroke={isDark ? '#1E293B' : '#E2E8F0'} />
                <Polyline
                  fill="none"
                  stroke={activeMetric === 'bp' ? '#E11D48' : activeMetric === 'weight' ? '#6366F1' : '#006D77'}
                  strokeWidth="2.5"
                  points={chartSeries.primaryStr}
                />
                {chartSeries.secondaryStr ? (
                  <Polyline
                    fill="none"
                    stroke="#0EA5E9"
                    strokeWidth="2"
                    strokeDasharray="4"
                    points={chartSeries.secondaryStr}
                  />
                ) : null}
                {chartSeries.primary.map((pt, idx) => (
                  <Circle
                    key={idx}
                    cx={pt.x}
                    cy={pt.y}
                    r="4"
                    fill={activeMetric === 'bp' ? '#E11D48' : activeMetric === 'weight' ? '#6366F1' : '#006D77'}
                  />
                ))}
              </Svg>
            </View>
          )}
        </Card>

        {/* History List */}
        <Card className="p-4 border border-[#E2E8F0] dark:border-[#163656] space-y-3">
          <Text className="font-inter-bold text-sm text-[#0B1F33] dark:text-white">
            Recorded History ({timeSeries.length})
          </Text>
          {timeSeries.length === 0 ? (
            <Text className="font-inter text-xs text-slate-400 py-4 text-center">
              Tap AI Photo Scan or + Log above to add your first reading.
            </Text>
          ) : (
            timeSeries
              .slice()
              .reverse()
              .map((log) => (
                <View
                  key={log.id}
                  className="p-3 rounded-2xl bg-[#F6F8F9] dark:bg-[#112A44] flex-row items-center justify-between"
                >
                  <View className="flex-1 space-y-1 pr-2">
                    <Text className="font-inter-bold text-xs text-[#0B1F33] dark:text-white">
                      {log.date}
                      {log.notes ? ` · ${log.notes}` : ''}
                    </Text>
                    <Text className="font-inter text-[11px] text-slate-600 dark:text-slate-300">
                      {[
                        log.systolicBp && log.diastolicBp ? `BP ${log.systolicBp}/${log.diastolicBp}` : null,
                        log.bloodGlucose ? `Glucose ${log.bloodGlucose} mg/dL` : null,
                        log.heartRate ? `HR ${log.heartRate} bpm` : null,
                        log.spO2 != null ? `SpO2 ${log.spO2}%` : null,
                        log.weight ? `Wt ${log.weight} kg` : null,
                        log.temperature != null ? `Temp ${log.temperature}°F` : null,
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </Text>
                  </View>
                  <TouchableOpacity onPress={() => handleDelete(log.id)} className="p-2">
                    <Trash2 size={15} color="#E11D48" />
                  </TouchableOpacity>
                </View>
              ))
          )}
        </Card>
      </ScrollView>

      {/* Smart Capture Modal (AI Photo OCR + Hinglish Voice) */}
      <Modal visible={showSmartModal} animationType="slide" transparent>
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          className="flex-1 bg-black/70 justify-end"
        >
          <View
            style={{ paddingBottom: Math.max(insets.bottom, 20), maxHeight: '90%' }}
            className="rounded-t-[28px] bg-white dark:bg-[#071320] p-5 border-t border-slate-200 dark:border-slate-800 space-y-4"
          >
            <View className="flex-row items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
              <View className="flex-row items-center gap-2">
                <Sparkles size={18} color="#006D77" />
                <Text className="font-inter-bold text-base text-[#0B1F33] dark:text-white">
                  Smart Home Vitals Capture
                </Text>
              </View>
              <TouchableOpacity onPress={() => setShowSmartModal(false)}>
                <X size={20} color="#64748B" />
              </TouchableOpacity>
            </View>

            <View className="flex-row gap-2">
              {[
                { id: 'photo', label: 'AI Device Photo Scan', icon: Camera },
                { id: 'voice', label: 'Voice / Hinglish', icon: Mic },
              ].map((t) => {
                const Icon = t.icon;
                const active = smartTab === t.id;
                return (
                  <TouchableOpacity
                    key={t.id}
                    onPress={() => setSmartTab(t.id as 'photo' | 'voice')}
                    className={`flex-1 py-2.5 rounded-xl border flex-row items-center justify-center gap-1.5 ${
                      active
                        ? 'bg-[#006D77] border-[#006D77]'
                        : 'bg-[#F6F8F9] dark:bg-[#0B1F33] border-slate-200 dark:border-slate-700'
                    }`}
                  >
                    <Icon size={14} color={active ? '#FFFFFF' : '#64748B'} />
                    <Text className={`font-inter-bold text-xs ${active ? 'text-white' : 'text-slate-600 dark:text-slate-300'}`}>
                      {t.label}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            <ScrollView showsVerticalScrollIndicator={false} className="space-y-4">
              {smartTab === 'photo' ? (
                <View className="space-y-3">
                  <Text className="font-inter text-xs text-slate-500 dark:text-slate-400">
                    Click or upload a photo of your Omron BP monitor, glucometer, oximeter, weighing scale, or watch app.
                  </Text>
                  <View className="flex-row gap-2.5">
                    <TouchableOpacity
                      onPress={() => handleScanDevicePhoto(true)}
                      className="flex-1 py-3.5 rounded-xl bg-[#EAF4F5] dark:bg-[#112A44] border border-[#006D77] items-center justify-center flex-row gap-1.5"
                    >
                      <Camera size={16} color="#006D77" />
                      <Text className="font-inter-bold text-xs text-[#006D77] dark:text-[#83C5BE]">
                        Open Camera
                      </Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      onPress={() => handleScanDevicePhoto(false)}
                      className="flex-1 py-3.5 rounded-xl bg-[#F6F8F9] dark:bg-[#0B1F33] border border-slate-300 dark:border-slate-700 items-center justify-center flex-row gap-1.5"
                    >
                      <Upload size={16} color="#475569" />
                      <Text className="font-inter-bold text-xs text-slate-700 dark:text-slate-200">
                        Pick Photo
                      </Text>
                    </TouchableOpacity>
                  </View>

                  {scanningPhoto && (
                    <View className="py-4 flex-row items-center justify-center gap-2">
                      <ActivityIndicator size="small" color="#006D77" />
                      <Text className="font-inter-semibold text-xs text-[#006D77]">
                        Reading screen with Gemini Vision AI...
                      </Text>
                    </View>
                  )}

                  {photoPreview && (
                    <View className="flex-row items-center gap-3 p-3 rounded-xl bg-[#F6F8F9] dark:bg-[#0B1F33]">
                      <Image source={{ uri: photoPreview }} className="w-20 h-16 rounded-lg" resizeMode="cover" />
                      <View className="flex-1">
                        <Text className="font-inter-bold text-xs text-[#0B1F33] dark:text-white">
                          {detectedDevice || 'Monitor Captured'}
                        </Text>
                        {smartWarnings.map((w, i) => (
                          <Text key={i} className="font-inter text-[11px] text-amber-600">
                            {w}
                          </Text>
                        ))}
                      </View>
                    </View>
                  )}
                </View>
              ) : (
                <View className="space-y-3">
                  <Text className="font-inter text-xs text-slate-500 dark:text-slate-400">
                    Use your phone keyboard mic or type naturally in Hindi/English (Hinglish):
                  </Text>
                  <View className="flex-row flex-wrap gap-1.5">
                    {[
                      'BP 128 by 82, pulse 74',
                      'Khali pet sugar 112, weight 69.5 kg',
                      'SpO2 98%, bukhar 100.4 F',
                    ].map((chip) => (
                      <TouchableOpacity
                        key={chip}
                        onPress={() => {
                          setVoiceInput(chip);
                          handleParseVoiceText(chip);
                        }}
                        className="px-2.5 py-1 rounded-full bg-[#F6F8F9] dark:bg-[#112A44] border border-slate-200 dark:border-slate-700"
                      >
                        <Text className="font-inter text-[11px] text-[#006D77] dark:text-[#83C5BE]">
                          Try: &ldquo;{chip}&rdquo;
                        </Text>
                      </TouchableOpacity>
                    ))}
                  </View>

                  <TextInput
                    value={voiceInput}
                    onChangeText={setVoiceInput}
                    multiline
                    numberOfLines={3}
                    placeholder='e.g. "BP 134 by 86, khali pet sugar 118, pulse 76"'
                    placeholderTextColor="#94A3B8"
                    className="p-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F6F8F9] dark:bg-[#0B1F33] text-xs text-[#0B1F33] dark:text-white"
                  />

                  <Button
                    title={parsingVoice ? 'Extracting Vitals...' : 'Extract Numbers via AI'}
                    onPress={() => handleParseVoiceText()}
                    isLoading={parsingVoice}
                    disabled={parsingVoice || !voiceInput.trim()}
                  />
                </View>
              )}

              {hasAnyDraft(extractedDraft) && (
                <View className="p-3.5 rounded-2xl bg-teal-50/70 dark:bg-teal-950/30 border border-teal-200 dark:border-teal-800 space-y-2 mt-2">
                  <View className="flex-row items-center gap-1.5">
                    <CheckCircle2 size={14} color="#006D77" />
                    <Text className="font-inter-bold text-xs text-[#006D77] dark:text-[#83C5BE]">
                      Extracted Readings (Ready to Save)
                    </Text>
                  </View>
                  <Text className="font-inter text-xs text-[#0B1F33] dark:text-white">
                    {[
                      extractedDraft.systolicBp && extractedDraft.diastolicBp
                        ? `BP: ${extractedDraft.systolicBp}/${extractedDraft.diastolicBp} mmHg`
                        : null,
                      extractedDraft.heartRate ? `Pulse: ${extractedDraft.heartRate} bpm` : null,
                      extractedDraft.spO2 != null ? `SpO2: ${extractedDraft.spO2}%` : null,
                      extractedDraft.bloodGlucose != null
                        ? `Sugar: ${extractedDraft.bloodGlucose} mg/dL (${extractedDraft.glucoseType || 'RANDOM'})`
                        : null,
                      extractedDraft.weight != null ? `Weight: ${extractedDraft.weight} kg` : null,
                      extractedDraft.temperature != null ? `Temp: ${extractedDraft.temperature} °F` : null,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </Text>
                  <Button
                    title={savingDraft ? 'Saving...' : 'Save Reading Now'}
                    icon={Save}
                    onPress={handleSaveExtractedDraft}
                    isLoading={savingDraft}
                  />
                </View>
              )}
            </ScrollView>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* Manual Log Modal */}
      <Modal visible={showLogModal} animationType="slide" transparent>
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          className="flex-1 bg-black/70 justify-end"
        >
          <View
            style={{ paddingBottom: Math.max(insets.bottom, 20), maxHeight: '90%' }}
            className="rounded-t-[28px] bg-white dark:bg-[#071320] p-5 border-t border-slate-200 dark:border-slate-800 space-y-3"
          >
            <View className="flex-row items-center justify-between pb-2 border-b border-slate-100 dark:border-slate-800">
              <Text className="font-inter-bold text-base text-[#0B1F33] dark:text-white">
                Log Today&apos;s Vitals Manually
              </Text>
              <TouchableOpacity onPress={() => setShowLogModal(false)}>
                <X size={20} color="#64748B" />
              </TouchableOpacity>
            </View>

            <ScrollView showsVerticalScrollIndicator={false} className="space-y-3">
              <View className="flex-row gap-2.5">
                <TextInput
                  value={logForm.systolicBp}
                  onChangeText={(v) => setLogForm((p) => ({ ...p, systolicBp: v }))}
                  keyboardType="numeric"
                  placeholder="Systolic BP (e.g. 120)"
                  placeholderTextColor="#94A3B8"
                  className="flex-1 px-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F6F8F9] dark:bg-[#0B1F33] text-xs text-[#0B1F33] dark:text-white"
                />
                <TextInput
                  value={logForm.diastolicBp}
                  onChangeText={(v) => setLogForm((p) => ({ ...p, diastolicBp: v }))}
                  keyboardType="numeric"
                  placeholder="Diastolic BP (e.g. 80)"
                  placeholderTextColor="#94A3B8"
                  className="flex-1 px-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F6F8F9] dark:bg-[#0B1F33] text-xs text-[#0B1F33] dark:text-white"
                />
              </View>

              <View className="flex-row gap-2.5">
                <TextInput
                  value={logForm.bloodGlucose}
                  onChangeText={(v) => setLogForm((p) => ({ ...p, bloodGlucose: v }))}
                  keyboardType="decimal-pad"
                  placeholder="Blood Glucose (mg/dL)"
                  placeholderTextColor="#94A3B8"
                  className="flex-1 px-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F6F8F9] dark:bg-[#0B1F33] text-xs text-[#0B1F33] dark:text-white"
                />
                <View className="flex-row gap-1 items-center">
                  {(['FASTING', 'POST_PRANDIAL', 'RANDOM'] as const).map((t) => (
                    <TouchableOpacity
                      key={t}
                      onPress={() => setLogForm((p) => ({ ...p, glucoseType: t }))}
                      className={`px-2 py-2 rounded-lg border ${
                        logForm.glucoseType === t
                          ? 'bg-[#006D77] border-[#006D77]'
                          : 'border-slate-200 dark:border-slate-700'
                      }`}
                    >
                      <Text
                        className={`font-inter-bold text-[10px] ${
                          logForm.glucoseType === t ? 'text-white' : 'text-slate-500'
                        }`}
                      >
                        {t === 'POST_PRANDIAL' ? 'PP' : t === 'FASTING' ? 'Fasting' : 'Rand'}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </View>
              </View>

              <View className="flex-row gap-2.5">
                <TextInput
                  value={logForm.heartRate}
                  onChangeText={(v) => setLogForm((p) => ({ ...p, heartRate: v }))}
                  keyboardType="numeric"
                  placeholder="Heart Rate (bpm)"
                  placeholderTextColor="#94A3B8"
                  className="flex-1 px-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F6F8F9] dark:bg-[#0B1F33] text-xs text-[#0B1F33] dark:text-white"
                />
                <TextInput
                  value={logForm.spO2}
                  onChangeText={(v) => setLogForm((p) => ({ ...p, spO2: v }))}
                  keyboardType="decimal-pad"
                  placeholder="SpO2 (%)"
                  placeholderTextColor="#94A3B8"
                  className="flex-1 px-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F6F8F9] dark:bg-[#0B1F33] text-xs text-[#0B1F33] dark:text-white"
                />
              </View>

              <View className="flex-row gap-2.5">
                <TextInput
                  value={logForm.weight}
                  onChangeText={(v) => setLogForm((p) => ({ ...p, weight: v }))}
                  keyboardType="decimal-pad"
                  placeholder="Weight (kg)"
                  placeholderTextColor="#94A3B8"
                  className="flex-1 px-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F6F8F9] dark:bg-[#0B1F33] text-xs text-[#0B1F33] dark:text-white"
                />
                <TextInput
                  value={logForm.temperature}
                  onChangeText={(v) => setLogForm((p) => ({ ...p, temperature: v }))}
                  keyboardType="decimal-pad"
                  placeholder="Temp (°F, e.g. 98.6)"
                  placeholderTextColor="#94A3B8"
                  className="flex-1 px-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F6F8F9] dark:bg-[#0B1F33] text-xs text-[#0B1F33] dark:text-white"
                />
              </View>

              <TextInput
                value={logForm.notes}
                onChangeText={(v) => setLogForm((p) => ({ ...p, notes: v }))}
                placeholder="Notes (optional, e.g. sitting after 5m rest)"
                placeholderTextColor="#94A3B8"
                className="px-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F6F8F9] dark:bg-[#0B1F33] text-xs text-[#0B1F33] dark:text-white"
              />
            </ScrollView>

            <Button
              title={savingLog ? 'Saving Vitals...' : 'Save Vitals Log'}
              onPress={handleManualSave}
              isLoading={savingLog}
              disabled={savingLog}
            />
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </View>
  );
}
