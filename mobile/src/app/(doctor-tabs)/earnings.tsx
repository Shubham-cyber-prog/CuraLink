import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  View,
  Text,
  ScrollView,
  RefreshControl,
  TouchableOpacity,
  ActivityIndicator,
  Alert,
  Modal,
  TextInput,
  Image,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import {
  IndianRupee,
  TrendingUp,
  CreditCard,
  Building2,
  Video,
  UserCheck,
  CheckCircle2,
  ArrowUpRight,
  ShieldCheck,
  QrCode,
  Camera,
  Upload,
  Trash2,
  Settings,
  X,
  AlertCircle,
  Smartphone,
} from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { DoctorTopNav } from '../../components/DoctorTopNav';
import { MotionView } from '../../components/Motion';
import { useTheme } from '../../lib/theme-context';
import { api } from '../../lib/api';
import {
  pickFromGallery,
  takePhotoWithCamera,
} from '../../lib/avatar-picker';

type PeriodType = '1d' | '7d' | '1m' | '1y';

interface ChartBarData {
  label: string;
  amount: number;
  visits: number;
}

interface EarningsData {
  period: PeriodType;
  grossEarnings: number;
  netEarnings: number;
  consultationCount: number;
  avgFee: number;
  pendingPayout: number;
  platformFeePercent: number;
  chartData: ChartBarData[];
  breakdown: {
    video: { percent: number; amount: number };
    clinic: { percent: number; amount: number };
    followup: { percent: number; amount: number };
  };
  recentTransactions: Array<{
    id: string;
    patientName: string;
    amount: number;
    date: string;
    time: string;
    method: string;
    status: string;
    consultationType: string;
  }>;
}

interface DoctorPayoutConfig {
  payoutUpiId: string;
  hospitalName: string;
  clinicAddress: string;
  payoutMode: 'DIRECT_UPI' | 'PLATFORM_ESCROW';
  bankName: string;
  bankAccountNumber: string;
  bankIfsc: string;
  bankAccountName: string;
  consultationFee: number;
  hasCustomQr?: boolean;
  customQrLabel?: string;
  customQrImage?: string | null;
  removeCustomQr?: boolean;
  payoutConfigured?: boolean;
}

const PERIOD_OPTIONS: Array<{ key: PeriodType; label: string; sub: string }> = [
  { key: '1d', label: '1 Day', sub: 'Today' },
  { key: '7d', label: '7 Days', sub: 'This Week' },
  { key: '1m', label: '1 Month', sub: '30 Days' },
  { key: '1y', label: '1 Year', sub: '12 Months' },
];

const EMPTY_EARNINGS: EarningsData = {
  period: '7d',
  grossEarnings: 0,
  netEarnings: 0,
  consultationCount: 0,
  avgFee: 0,
  pendingPayout: 0,
  platformFeePercent: 0,
  chartData: [],
  breakdown: {
    video: { percent: 0, amount: 0 },
    clinic: { percent: 0, amount: 0 },
    followup: { percent: 0, amount: 0 },
  },
  recentTransactions: [],
};

export default function DoctorEarningsScreen() {
  const { isDark } = useTheme();
  const insets = useSafeAreaInsets();
  const [period, setPeriod] = useState<PeriodType>('7d');
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isWithdrawing, setIsWithdrawing] = useState(false);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [selectedBarIndex, setSelectedBarIndex] = useState<number | null>(null);
  const [data, setData] = useState<EarningsData>(EMPTY_EARNINGS);
  const [lastSynced, setLastSynced] = useState('Syncing...');

  // Payout & Scanner QR Configuration
  const [payoutConfig, setPayoutConfig] = useState<DoctorPayoutConfig>({
    payoutUpiId: '',
    hospitalName: '',
    clinicAddress: '',
    payoutMode: 'DIRECT_UPI',
    bankName: '',
    bankAccountNumber: '',
    bankIfsc: '',
    bankAccountName: '',
    consultationFee: 500,
    hasCustomQr: false,
    customQrLabel: 'Clinic Payment QR Scanner',
    customQrImage: null,
    removeCustomQr: false,
  });
  const [showPayoutModal, setShowPayoutModal] = useState(false);
  const [isSavingPayout, setIsSavingPayout] = useState(false);

  const fetchPayoutSettings = useCallback(async () => {
    try {
      const res = await api.get<DoctorPayoutConfig>('/doctor/me/payout-settings');
      if (res?.success && res.data) {
        setPayoutConfig((prev) => ({
          ...prev,
          ...res.data,
          removeCustomQr: false,
        }));
      }
    } catch {
      // Leave current settings if offline
    }
  }, []);

  const fetchEarnings = useCallback(async (selectedPeriod: PeriodType, isBackground = false) => {
    if (!isBackground) setIsLoading(true);
    try {
      const res = await api.get<EarningsData>(`/doctor/me/earnings?period=${selectedPeriod}`);
      if (res?.success && res.data) {
        setData(res.data);
        setFetchError(null);
        setLastSynced(
          new Date().toLocaleTimeString('en-IN', {
            hour: '2-digit',
            minute: '2-digit',
            second: '2-digit',
          })
        );
        if (res.data.chartData && res.data.chartData.length > 0) {
          let maxIdx = 0;
          let maxVal = -1;
          res.data.chartData.forEach((item, idx) => {
            if (item.amount > maxVal) {
              maxVal = item.amount;
              maxIdx = idx;
            }
          });
          setSelectedBarIndex(maxIdx);
        } else {
          setSelectedBarIndex(null);
        }
      } else {
        setFetchError(res?.message || 'Unable to load earnings from PostgreSQL.');
      }
    } catch (err: any) {
      setFetchError(err?.message || 'Could not reach earnings backend.');
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  }, []);

  useEffect(() => {
    fetchEarnings(period);
    fetchPayoutSettings();
  }, [period, fetchEarnings, fetchPayoutSettings]);

  useEffect(() => {
    const timer = setInterval(() => {
      fetchEarnings(period, true);
    }, 15000);
    return () => clearInterval(timer);
  }, [period, fetchEarnings]);

  const onRefresh = useCallback(() => {
    setIsRefreshing(true);
    fetchEarnings(period);
    fetchPayoutSettings();
  }, [period, fetchEarnings, fetchPayoutSettings]);

  const maxChartAmount = useMemo(() => {
    if (!data.chartData || data.chartData.length === 0) return 1000;
    const maxVal = Math.max(...data.chartData.map((d) => d.amount));
    return maxVal > 0 ? maxVal : 1000;
  }, [data.chartData]);

  const handleInstantWithdraw = () => {
    if (data.pendingPayout <= 0) {
      Alert.alert('No Pending Balance', 'All settled consultation earnings are already cleared.');
      return;
    }

    const destination = payoutConfig.payoutUpiId
      ? `UPI (${payoutConfig.payoutUpiId})`
      : payoutConfig.bankAccountNumber
      ? `${payoutConfig.bankName || 'Bank'} (•••• ${payoutConfig.bankAccountNumber.slice(-4)})`
      : null;

    if (!destination) {
      Alert.alert(
        'Configure Payout Method First',
        'Add your UPI ID, Bank Account, or Payment Scanner QR first before requesting a transfer.',
        [
          { text: 'Cancel', style: 'cancel' },
          { text: 'Configure Now', onPress: () => setShowPayoutModal(true) },
        ]
      );
      return;
    }

    Alert.alert(
      'Confirm Settlement Transfer',
      `Dispatch ₹${data.pendingPayout.toLocaleString('en-IN')} to ${destination}?`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Transfer Now',
          onPress: async () => {
            setIsWithdrawing(true);
            try {
              const res = await api.post<any>('/doctor/me/withdraw', {
                amount: data.pendingPayout,
              });
              if (!res.success) throw new Error(res.message || 'Withdrawal failed');
              Alert.alert(
                'Payout Initiated!',
                `₹${data.pendingPayout.toLocaleString('en-IN')} dispatched to ${destination}. Reference: ${
                  res.data?.referenceId || 'SETTLED'
                }`
              );
              await fetchEarnings(period);
            } catch (err: any) {
              Alert.alert('Withdrawal Error', err?.message || 'Could not process transfer.');
            } finally {
              setIsWithdrawing(false);
            }
          },
        },
      ]
    );
  };

  const handlePickQrScanner = async (fromCamera: boolean) => {
    const res = fromCamera
      ? await takePhotoWithCamera({ allowsEditing: true, aspect: [1, 1], quality: 0.7 })
      : await pickFromGallery({ allowsEditing: true, aspect: [1, 1], quality: 0.7 });

    if (!res.success) {
      if (res.isUnsupportedInExpoGo) {
        Alert.alert(
          'Camera/Gallery Unavailable in Expo Go',
          'Use a development build or upload your scanner QR once from the CuraLink Web Doctor Dashboard.'
        );
      } else if (res.error && res.error !== 'Cancelled') {
        Alert.alert('Upload Notice', res.error);
      }
      return;
    }

    if (res.dataUrl) {
      if (res.dataUrl.length > 740000) {
        Alert.alert('Image Too Large', 'Please crop tightly around your QR code so it stays under 500 KB.');
        return;
      }
      setPayoutConfig((prev) => ({
        ...prev,
        customQrImage: res.dataUrl,
        hasCustomQr: true,
        removeCustomQr: false,
      }));
    }
  };

  const handleSavePayoutSettings = async () => {
    if (
      payoutConfig.payoutUpiId.trim() &&
      !/^[a-zA-Z0-9._-]{2,}@[a-zA-Z]{2,}$/.test(payoutConfig.payoutUpiId.trim())
    ) {
      Alert.alert('Invalid UPI VPA', 'Please enter a valid UPI ID (e.g., dr.sharma@okaxis).');
      return;
    }
    if (
      payoutConfig.bankIfsc.trim() &&
      !/^[A-Z]{4}0[A-Z0-9]{6}$/.test(payoutConfig.bankIfsc.trim().toUpperCase())
    ) {
      Alert.alert('Invalid IFSC Code', 'Please enter a valid 11-character IFSC (e.g., HDFC0001242).');
      return;
    }

    setIsSavingPayout(true);
    try {
      const payload: Record<string, unknown> = {
        payoutUpiId: payoutConfig.payoutUpiId.trim(),
        hospitalName: payoutConfig.hospitalName.trim(),
        clinicAddress: payoutConfig.clinicAddress.trim(),
        payoutMode: payoutConfig.payoutMode,
        bankName: payoutConfig.bankName.trim(),
        bankAccountNumber: payoutConfig.bankAccountNumber.trim(),
        bankIfsc: payoutConfig.bankIfsc.trim().toUpperCase(),
        bankAccountName: payoutConfig.bankAccountName.trim(),
        consultationFee: Number(payoutConfig.consultationFee) || 500,
        customQrLabel: payoutConfig.customQrLabel?.trim() || 'Clinic Payment QR Scanner',
      };
      if (payoutConfig.removeCustomQr) {
        payload.removeCustomQr = true;
        payload.customQrImage = null;
      } else if (payoutConfig.customQrImage) {
        payload.customQrImage = payoutConfig.customQrImage;
      }

      const res = await api.put<DoctorPayoutConfig>('/doctor/me/payout-settings', payload);
      if (!res.success) {
        throw new Error(res.message || 'Could not save payout settings');
      }
      if (res.data) {
        setPayoutConfig((prev) => ({ ...prev, ...res.data, removeCustomQr: false }));
      }
      setShowPayoutModal(false);
      Alert.alert(
        'Payout Settings Saved!',
        'Patients booking you on Web & Mobile will now see your verified UPI / Clinic QR Scanner directly at checkout.'
      );
    } catch (err: any) {
      Alert.alert('Save Error', err?.message || 'Failed to save payout settings.');
    } finally {
      setIsSavingPayout(false);
    }
  };

  const activeBar =
    selectedBarIndex !== null && data.chartData[selectedBarIndex]
      ? data.chartData[selectedBarIndex]
      : data.chartData[0];

  const takeHomePercent = 100 - (data.platformFeePercent || 0);
  const hasDestination = Boolean(
    payoutConfig.payoutUpiId || payoutConfig.customQrImage || payoutConfig.bankAccountNumber
  );

  return (
    <View className="flex-1 bg-[#F8FAFC] dark:bg-[#071320]">
      <DoctorTopNav currentTab="earnings" />

      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingHorizontal: 16, paddingTop: 16, paddingBottom: 110 }}
        refreshControl={
          <RefreshControl
            refreshing={isRefreshing}
            onRefresh={onRefresh}
            colors={['#006D77']}
            tintColor="#006D77"
          />
        }
      >
        {/* Header & Period Filter */}
        <MotionView delay={20}>
          <View className="flex-row items-center justify-between mb-3.5">
            <View className="flex-1 pr-2">
              <View className="flex-row items-center gap-1.5">
                <Text className="font-inter-bold text-xl text-[#0B1F33] dark:text-white">
                  Earnings &amp; Payout QR
                </Text>
                <View className="flex-row items-center gap-1 bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 px-2 py-0.5 rounded-full">
                  <View className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                  <Text className="font-inter-bold text-[9px] text-emerald-700 dark:text-emerald-300">
                    {lastSynced}
                  </Text>
                </View>
              </View>
              <Text className="font-inter text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                100% live PostgreSQL ledger &amp; direct patient QR settlements
              </Text>
            </View>

            <TouchableOpacity
              onPress={() => setShowPayoutModal(true)}
              className="flex-row items-center gap-1.5 px-3 py-2 rounded-xl bg-[#006D77] shadow-xs"
            >
              <QrCode size={14} color="#FFFFFF" />
              <Text className="font-inter-bold text-xs text-white">Setup QR / UPI</Text>
            </TouchableOpacity>
          </View>

          {fetchError && (
            <View className="mb-3 p-3 rounded-2xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 flex-row items-center gap-2">
              <AlertCircle size={16} color="#E11D48" />
              <Text className="font-inter text-xs text-rose-700 dark:text-rose-300 flex-1">
                {fetchError}
              </Text>
            </View>
          )}

          {/* Timeframe Selector */}
          <View className="flex-row rounded-2xl bg-white dark:bg-[#0B1F33] p-1.5 border border-slate-200/90 dark:border-slate-800 shadow-xs mb-4">
            {PERIOD_OPTIONS.map((opt) => {
              const isSelected = period === opt.key;
              return (
                <TouchableOpacity
                  key={opt.key}
                  onPress={() => {
                    setPeriod(opt.key);
                    setSelectedBarIndex(null);
                  }}
                  activeOpacity={0.75}
                  className={`flex-1 py-2 rounded-xl items-center justify-center ${
                    isSelected ? 'bg-[#006D77] shadow-xs' : 'bg-transparent'
                  }`}
                >
                  <Text
                    className={`font-inter-bold text-xs ${
                      isSelected ? 'text-white' : 'text-[#0B1F33] dark:text-slate-300'
                    }`}
                  >
                    {opt.label}
                  </Text>
                  <Text
                    className={`font-inter text-[9px] mt-0.5 ${
                      isSelected ? 'text-teal-100' : 'text-slate-400 dark:text-slate-500'
                    }`}
                  >
                    {opt.sub}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>
        </MotionView>

        {/* Executive Revenue Summary Card */}
        <MotionView delay={40}>
          <View className="rounded-3xl bg-[#006D77] p-5 shadow-md mb-4 relative overflow-hidden">
            <View className="flex-row items-center justify-between mb-3">
              <View className="flex-row items-center gap-2">
                <View className="h-7 w-7 rounded-lg bg-white/20 items-center justify-center">
                  <IndianRupee size={16} color="#FFFFFF" />
                </View>
                <Text className="font-inter-semibold text-xs text-teal-100 uppercase tracking-wider">
                  Net Clinician Revenue
                </Text>
              </View>
              <View className="flex-row items-center gap-1 bg-white/20 px-2.5 py-1 rounded-full">
                <TrendingUp size={12} color="#FFFFFF" />
                <Text className="font-inter-bold text-[11px] text-white">
                  {takeHomePercent}% Take-Home
                </Text>
              </View>
            </View>

            <View className="flex-row items-baseline gap-1.5 my-1">
              {isLoading ? (
                <ActivityIndicator color="#FFFFFF" />
              ) : (
                <>
                  <Text className="font-inter-bold text-4xl text-white">
                    ₹{data.netEarnings.toLocaleString('en-IN')}
                  </Text>
                  <Text className="font-inter-medium text-xs text-teal-100">
                    / {period === '1d' ? 'today' : period === '7d' ? '7 days' : period === '1m' ? 'month' : 'year'}
                  </Text>
                </>
              )}
            </View>

            <View className="mt-3 pt-3 border-t border-white/15 flex-row items-center justify-between">
              <View>
                <Text className="font-inter text-[11px] text-teal-100">Gross Billed</Text>
                <Text className="font-inter-bold text-sm text-white">
                  ₹{data.grossEarnings.toLocaleString('en-IN')}
                </Text>
              </View>
              <View className="h-6 w-[1px] bg-white/20" />
              <View>
                <Text className="font-inter text-[11px] text-teal-100">Completed Visits</Text>
                <Text className="font-inter-bold text-sm text-white">
                  {data.consultationCount} patients
                </Text>
              </View>
              <View className="h-6 w-[1px] bg-white/20" />
              <View>
                <Text className="font-inter text-[11px] text-teal-100">Avg Fee/Visit</Text>
                <Text className="font-inter-bold text-sm text-white">₹{data.avgFee}</Text>
              </View>
            </View>
          </View>
        </MotionView>

        {/* Patient Payment Receiving Setup (QR Scanner & UPI VPA) */}
        <MotionView delay={50}>
          <View className="rounded-3xl bg-white dark:bg-[#0B1F33] p-5 border border-slate-200/90 dark:border-slate-800 shadow-xs mb-4">
            <View className="flex-row items-center justify-between mb-3">
              <View className="flex-row items-center gap-2.5 flex-1">
                <View className="h-9 w-9 rounded-xl bg-teal-50 dark:bg-teal-950/60 items-center justify-center">
                  <QrCode size={18} color={isDark ? '#83C5BE' : '#006D77'} />
                </View>
                <View className="flex-1">
                  <Text className="font-inter-bold text-sm text-[#0B1F33] dark:text-white">
                    Direct Patient Payment Receiver
                  </Text>
                  <Text className="font-inter text-[10px] text-slate-500 dark:text-slate-400">
                    Uploaded QR scanner &amp; UPI VPA shown to booking patients
                  </Text>
                </View>
              </View>
              <TouchableOpacity
                onPress={() => setShowPayoutModal(true)}
                className="px-2.5 py-1 rounded-lg bg-[#EAF4F5] dark:bg-[#112A44]"
              >
                <Text className="font-inter-bold text-[11px] text-[#006D77] dark:text-[#83C5BE]">
                  Edit
                </Text>
              </TouchableOpacity>
            </View>

            <View className="rounded-2xl bg-slate-50 dark:bg-[#112A44] p-3.5 border border-slate-200/70 dark:border-slate-700/60 flex-row items-center gap-3">
              {payoutConfig.customQrImage ? (
                <Image
                  source={{ uri: payoutConfig.customQrImage }}
                  className="w-16 h-16 rounded-xl bg-white border border-slate-200"
                  resizeMode="contain"
                />
              ) : (
                <View className="w-16 h-16 rounded-xl bg-white dark:bg-[#071320] border border-dashed border-slate-300 dark:border-slate-700 items-center justify-center">
                  <QrCode size={24} color="#94A3B8" />
                </View>
              )}

              <View className="flex-1 space-y-1">
                <Text className="font-inter-bold text-xs text-[#0B1F33] dark:text-white">
                  {hasDestination ? 'Active Settlement Target' : 'No Payment QR or UPI Linked Yet'}
                </Text>
                {payoutConfig.payoutUpiId ? (
                  <Text className="font-inter text-[11px] text-emerald-700 dark:text-emerald-300">
                    UPI: {payoutConfig.payoutUpiId}
                  </Text>
                ) : null}
                {payoutConfig.customQrImage ? (
                  <Text className="font-inter text-[11px] text-[#006D77] dark:text-[#83C5BE]">
                    Scanner QR Uploaded ({payoutConfig.customQrLabel || 'Clinic QR'})
                  </Text>
                ) : null}
                {payoutConfig.bankAccountNumber ? (
                  <Text className="font-inter text-[11px] text-slate-500 dark:text-slate-400">
                    {payoutConfig.bankName || 'Bank'} •••• {payoutConfig.bankAccountNumber.slice(-4)}
                  </Text>
                ) : null}
                {!hasDestination && (
                  <Text className="font-inter text-[11px] text-amber-600 dark:text-amber-400">
                    Tap Setup QR / UPI so patients can pay you directly on Web &amp; App.
                  </Text>
                )}
              </View>
            </View>
          </View>
        </MotionView>

        {/* Time-Series Bar Chart */}
        <MotionView delay={60}>
          <View className="rounded-3xl bg-white dark:bg-[#0B1F33] p-5 border border-slate-200/90 dark:border-slate-800 shadow-xs mb-4">
            <View className="flex-row items-center justify-between mb-4">
              <View>
                <Text className="font-inter-bold text-sm text-[#0B1F33] dark:text-white">
                  Revenue Distribution
                </Text>
                <Text className="font-inter text-[11px] text-slate-500 dark:text-slate-400">
                  Real consultation payments for selected range
                </Text>
              </View>

              {activeBar && (
                <View className="bg-teal-50 dark:bg-teal-950/60 border border-teal-200 dark:border-teal-800 px-3 py-1.5 rounded-xl items-end">
                  <Text className="font-inter-bold text-xs text-[#006D77] dark:text-[#83C5BE]">
                    ₹{activeBar.amount.toLocaleString('en-IN')}
                  </Text>
                  <Text className="font-inter text-[10px] text-slate-500 dark:text-slate-400">
                    {activeBar.label} · {activeBar.visits} visits
                  </Text>
                </View>
              )}
            </View>

            {data.chartData.length === 0 ? (
              <View className="h-32 items-center justify-center">
                <Text className="font-inter text-xs text-slate-400">
                  No consultation payments recorded in this period yet.
                </Text>
              </View>
            ) : (
              <>
                <View className="h-44 relative justify-end pt-6 pb-2 px-1 border-b border-slate-100 dark:border-slate-800/80">
                  <View className="flex-row items-end justify-between h-full">
                    {data.chartData.map((item, index) => {
                      const isSelected = selectedBarIndex === index;
                      const isPeak = item.amount === maxChartAmount && maxChartAmount > 0;
                      const heightPercent = Math.max(8, Math.round((item.amount / maxChartAmount) * 100));

                      return (
                        <TouchableOpacity
                          key={`${item.label}-${index}`}
                          onPress={() => setSelectedBarIndex(index)}
                          activeOpacity={0.8}
                          className="flex-1 items-center justify-end h-full px-1"
                        >
                          <View
                            style={{ height: `${heightPercent}%` }}
                            className={`w-full rounded-t-xl overflow-hidden ${
                              isSelected
                                ? 'bg-[#006D77]'
                                : isPeak
                                ? 'bg-[#00808B]'
                                : isDark
                                ? 'bg-[#153450]'
                                : 'bg-[#CBE4E7]'
                            }`}
                          />
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                </View>

                <View className="flex-row items-center justify-between pt-2 px-1">
                  {data.chartData.map((item, index) => (
                    <TouchableOpacity
                      key={`lbl-${item.label}-${index}`}
                      onPress={() => setSelectedBarIndex(index)}
                      className="flex-1 items-center"
                    >
                      <Text
                        className={`font-inter text-[10px] ${
                          selectedBarIndex === index
                            ? 'font-inter-bold text-[#006D77] dark:text-[#83C5BE]'
                            : 'text-slate-400'
                        }`}
                        numberOfLines={1}
                      >
                        {item.label}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </View>
              </>
            )}
          </View>
        </MotionView>

        {/* Channel Breakdown */}
        <MotionView delay={80}>
          <View className="rounded-3xl bg-white dark:bg-[#0B1F33] p-5 border border-slate-200/90 dark:border-slate-800 shadow-xs mb-4 space-y-2.5">
            <Text className="font-inter-bold text-sm text-[#0B1F33] dark:text-white mb-1">
              Consultation Channels
            </Text>
            <View className="flex-row items-center justify-between">
              <View className="flex-row items-center gap-2">
                <Video size={14} color="#006D77" />
                <Text className="font-inter-medium text-xs text-[#0B1F33] dark:text-white">
                  HD Video Consults
                </Text>
              </View>
              <Text className="font-inter-bold text-xs text-[#0B1F33] dark:text-white">
                ₹{data.breakdown.video.amount.toLocaleString('en-IN')} ({data.breakdown.video.percent}%)
              </Text>
            </View>
            <View className="flex-row items-center justify-between">
              <View className="flex-row items-center gap-2">
                <Building2 size={14} color="#0891B2" />
                <Text className="font-inter-medium text-xs text-[#0B1F33] dark:text-white">
                  Clinic / In-Person Visits
                </Text>
              </View>
              <Text className="font-inter-bold text-xs text-[#0B1F33] dark:text-white">
                ₹{data.breakdown.clinic.amount.toLocaleString('en-IN')} ({data.breakdown.clinic.percent}%)
              </Text>
            </View>
            <View className="flex-row items-center justify-between">
              <View className="flex-row items-center gap-2">
                <UserCheck size={14} color="#D97706" />
                <Text className="font-inter-medium text-xs text-[#0B1F33] dark:text-white">
                  Follow-ups
                </Text>
              </View>
              <Text className="font-inter-bold text-xs text-[#0B1F33] dark:text-white">
                ₹{data.breakdown.followup.amount.toLocaleString('en-IN')} ({data.breakdown.followup.percent}%)
              </Text>
            </View>
          </View>
        </MotionView>

        {/* Settlement Action Card */}
        <MotionView delay={100}>
          <View className="rounded-3xl bg-white dark:bg-[#0B1F33] p-5 border border-slate-200/90 dark:border-slate-800 shadow-xs mb-4">
            <View className="flex-row items-center justify-between mb-3">
              <View className="flex-row items-center gap-2">
                <CreditCard size={18} color="#059669" />
                <Text className="font-inter-bold text-sm text-[#0B1F33] dark:text-white">
                  Pending Payout Balance
                </Text>
              </View>
              <Text className="font-inter-bold text-base text-emerald-600 dark:text-emerald-400">
                ₹{data.pendingPayout.toLocaleString('en-IN')}
              </Text>
            </View>

            <TouchableOpacity
              onPress={handleInstantWithdraw}
              disabled={isWithdrawing || data.pendingPayout <= 0}
              activeOpacity={0.8}
              className={`w-full py-3.5 rounded-2xl flex-row items-center justify-center gap-2 ${
                data.pendingPayout > 0 && !isWithdrawing
                  ? 'bg-[#006D77]'
                  : 'bg-slate-200 dark:bg-slate-800'
              }`}
            >
              {isWithdrawing ? (
                <ActivityIndicator size="small" color="#FFFFFF" />
              ) : (
                <>
                  <ArrowUpRight
                    size={16}
                    color={data.pendingPayout > 0 ? '#FFFFFF' : '#94A3B8'}
                  />
                  <Text
                    className={`font-inter-bold text-xs ${
                      data.pendingPayout > 0 ? 'text-white' : 'text-slate-400'
                    }`}
                  >
                    {data.pendingPayout > 0
                      ? `Transfer ₹${data.pendingPayout.toLocaleString('en-IN')} Now`
                      : 'All Earnings Settled'}
                  </Text>
                </>
              )}
            </TouchableOpacity>
          </View>
        </MotionView>

        {/* Real Patient Transactions Ledger */}
        <MotionView delay={120}>
          <View className="rounded-3xl bg-white dark:bg-[#0B1F33] p-5 border border-slate-200/90 dark:border-slate-800 shadow-xs">
            <View className="flex-row items-center justify-between mb-3.5">
              <View>
                <Text className="font-inter-bold text-sm text-[#0B1F33] dark:text-white">
                  Settled Patient Invoices
                </Text>
                <Text className="font-inter text-[11px] text-slate-500 dark:text-slate-400">
                  Real consultation payment log
                </Text>
              </View>
            </View>

            {data.recentTransactions.length === 0 ? (
              <View className="py-6 items-center">
                <Text className="font-inter text-xs text-slate-400">
                  No settled patient transactions found in this timeframe.
                </Text>
              </View>
            ) : (
              <View className="space-y-3">
                {data.recentTransactions.map((item) => (
                  <View
                    key={item.id}
                    className="p-3 rounded-2xl bg-slate-50 dark:bg-[#112A44] border border-slate-100 dark:border-slate-800/80 flex-row items-center justify-between"
                  >
                    <View className="flex-row items-center gap-3 flex-1 pr-2">
                      <View className="h-9 w-9 rounded-xl bg-teal-100/70 dark:bg-teal-950/70 items-center justify-center">
                        <IndianRupee size={15} color="#006D77" />
                      </View>
                      <View className="flex-1">
                        <Text
                          className="font-inter-bold text-xs text-[#0B1F33] dark:text-white"
                          numberOfLines={1}
                        >
                          {item.patientName}
                        </Text>
                        <Text className="font-inter text-[10px] text-slate-500 dark:text-slate-400">
                          {item.date} · {item.time} · {item.method}
                        </Text>
                      </View>
                    </View>

                    <View className="items-end">
                      <Text className="font-inter-bold text-xs text-[#0B1F33] dark:text-white">
                        +₹{item.amount}
                      </Text>
                      <View className="flex-row items-center gap-1 mt-0.5">
                        <CheckCircle2 size={10} color="#059669" />
                        <Text className="font-inter-bold text-[9px] text-emerald-600 dark:text-emerald-400">
                          {item.status}
                        </Text>
                      </View>
                    </View>
                  </View>
                ))}
              </View>
            )}
          </View>
        </MotionView>
      </ScrollView>

      {/* Doctor Payout & Payment Scanner QR Upload Modal */}
      <Modal visible={showPayoutModal} animationType="slide" transparent>
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          className="flex-1 bg-black/70 justify-end"
        >
          <View
            style={{ paddingBottom: Math.max(insets.bottom, 20), maxHeight: '90%' }}
            className="rounded-t-[28px] bg-white dark:bg-[#071320] p-5 border-t border-slate-200 dark:border-slate-800"
          >
            <View className="flex-row items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
              <View className="flex-row items-center gap-2">
                <Settings size={18} color="#006D77" />
                <Text className="font-inter-bold text-base text-[#0B1F33] dark:text-white">
                  Doctor Payment Scanner &amp; Bank Setup
                </Text>
              </View>
              <TouchableOpacity onPress={() => setShowPayoutModal(false)} className="p-1.5">
                <X size={20} color="#64748B" />
              </TouchableOpacity>
            </View>

            <ScrollView showsVerticalScrollIndicator={false} className="py-4 space-y-4">
              {/* Payment Scanner QR Upload */}
              <View className="p-3.5 rounded-2xl bg-[#F6F8F9] dark:bg-[#0B1F33] border border-slate-200 dark:border-slate-800 space-y-2.5">
                <Text className="font-inter-bold text-xs text-[#0B1F33] dark:text-white">
                  1. Upload Clinic / Personal Payment Scanner (GPay, PhonePe, Paytm QR)
                </Text>
                {payoutConfig.customQrImage ? (
                  <View className="flex-row items-center gap-3">
                    <Image
                      source={{ uri: payoutConfig.customQrImage }}
                      className="w-24 h-24 rounded-xl bg-white border border-slate-200"
                      resizeMode="contain"
                    />
                    <View className="flex-1 space-y-2">
                      <TextInput
                        value={payoutConfig.customQrLabel || ''}
                        onChangeText={(t) => setPayoutConfig((p) => ({ ...p, customQrLabel: t }))}
                        placeholder="Label (e.g. Clinic PhonePe QR)"
                        placeholderTextColor="#94A3B8"
                        className="px-3 py-2 rounded-xl bg-white dark:bg-[#071320] border border-slate-200 dark:border-slate-700 text-xs text-[#0B1F33] dark:text-white"
                      />
                      <TouchableOpacity
                        onPress={() =>
                          setPayoutConfig((p) => ({
                            ...p,
                            customQrImage: null,
                            hasCustomQr: false,
                            removeCustomQr: true,
                          }))
                        }
                        className="flex-row items-center gap-1 self-start px-2.5 py-1.5 rounded-lg bg-rose-50 dark:bg-rose-950/40"
                      >
                        <Trash2 size={12} color="#E11D48" />
                        <Text className="font-inter-semibold text-[11px] text-rose-600">
                          Remove QR
                        </Text>
                      </TouchableOpacity>
                    </View>
                  </View>
                ) : (
                  <View className="flex-row gap-2.5">
                    <TouchableOpacity
                      onPress={() => handlePickQrScanner(true)}
                      className="flex-1 py-3 rounded-xl bg-white dark:bg-[#071320] border border-dashed border-[#006D77] items-center justify-center flex-row gap-1.5"
                    >
                      <Camera size={15} color="#006D77" />
                      <Text className="font-inter-bold text-xs text-[#006D77] dark:text-[#83C5BE]">
                        Snap QR Photo
                      </Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      onPress={() => handlePickQrScanner(false)}
                      className="flex-1 py-3 rounded-xl bg-white dark:bg-[#071320] border border-slate-300 dark:border-slate-700 items-center justify-center flex-row gap-1.5"
                    >
                      <Upload size={15} color="#475569" />
                      <Text className="font-inter-bold text-xs text-slate-700 dark:text-slate-200">
                        Gallery Image
                      </Text>
                    </TouchableOpacity>
                  </View>
                )}
              </View>

              {/* Direct UPI VPA & Fee */}
              <View className="space-y-2.5">
                <Text className="font-inter-bold text-xs text-[#0B1F33] dark:text-white">
                  2. Direct UPI ID &amp; Consultation Fee
                </Text>
                <View className="flex-row items-center rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1F33] px-3 py-2.5">
                  <Smartphone size={15} color="#006D77" />
                  <TextInput
                    value={payoutConfig.payoutUpiId}
                    onChangeText={(t) => setPayoutConfig((p) => ({ ...p, payoutUpiId: t }))}
                    placeholder="Doctor / Hospital UPI ID (e.g. dr.sharma@okaxis)"
                    placeholderTextColor="#94A3B8"
                    autoCapitalize="none"
                    className="flex-1 ml-2 text-xs text-[#0B1F33] dark:text-white"
                  />
                </View>

                <TextInput
                  value={payoutConfig.hospitalName}
                  onChangeText={(t) => setPayoutConfig((p) => ({ ...p, hospitalName: t }))}
                  placeholder="Hospital / Clinic Name (printed on receipt)"
                  placeholderTextColor="#94A3B8"
                  className="px-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1F33] text-xs text-[#0B1F33] dark:text-white"
                />

                <TextInput
                  value={payoutConfig.clinicAddress}
                  onChangeText={(t) => setPayoutConfig((p) => ({ ...p, clinicAddress: t }))}
                  placeholder="Clinic OPD Address"
                  placeholderTextColor="#94A3B8"
                  className="px-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1F33] text-xs text-[#0B1F33] dark:text-white"
                />

                <TextInput
                  value={String(payoutConfig.consultationFee || '')}
                  onChangeText={(t) =>
                    setPayoutConfig((p) => ({
                      ...p,
                      consultationFee: parseInt(t.replace(/[^0-9]/g, ''), 10) || 0,
                    }))
                  }
                  keyboardType="numeric"
                  placeholder="Consultation Fee (₹)"
                  placeholderTextColor="#94A3B8"
                  className="px-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1F33] text-xs text-[#0B1F33] dark:text-white"
                />
              </View>

              {/* Optional Bank Account */}
              <View className="space-y-2 pb-4">
                <Text className="font-inter-bold text-xs text-[#0B1F33] dark:text-white">
                  3. Bank Account for Direct IMPS Settlements (Optional)
                </Text>
                <TextInput
                  value={payoutConfig.bankAccountName}
                  onChangeText={(t) => setPayoutConfig((p) => ({ ...p, bankAccountName: t }))}
                  placeholder="Account Holder / Clinic Name"
                  placeholderTextColor="#94A3B8"
                  className="px-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1F33] text-xs text-[#0B1F33] dark:text-white"
                />
                <View className="flex-row gap-2">
                  <TextInput
                    value={payoutConfig.bankName}
                    onChangeText={(t) => setPayoutConfig((p) => ({ ...p, bankName: t }))}
                    placeholder="Bank Name"
                    placeholderTextColor="#94A3B8"
                    className="flex-1 px-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1F33] text-xs text-[#0B1F33] dark:text-white"
                  />
                  <TextInput
                    value={payoutConfig.bankIfsc}
                    onChangeText={(t) => setPayoutConfig((p) => ({ ...p, bankIfsc: t.toUpperCase() }))}
                    placeholder="IFSC Code"
                    placeholderTextColor="#94A3B8"
                    autoCapitalize="characters"
                    className="flex-1 px-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1F33] text-xs text-[#0B1F33] dark:text-white"
                  />
                </View>
                <TextInput
                  value={payoutConfig.bankAccountNumber}
                  onChangeText={(t) => setPayoutConfig((p) => ({ ...p, bankAccountNumber: t }))}
                  placeholder="Account Number"
                  placeholderTextColor="#94A3B8"
                  keyboardType="numeric"
                  className="px-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1F33] text-xs text-[#0B1F33] dark:text-white"
                />
              </View>
            </ScrollView>

            <TouchableOpacity
              onPress={handleSavePayoutSettings}
              disabled={isSavingPayout}
              className="mt-2 py-3.5 rounded-2xl bg-[#006D77] items-center justify-center flex-row gap-2"
            >
              {isSavingPayout ? (
                <ActivityIndicator size="small" color="#FFFFFF" />
              ) : (
                <>
                  <ShieldCheck size={16} color="#FFFFFF" />
                  <Text className="font-inter-bold text-sm text-white">Save Payment Settings</Text>
                </>
              )}
            </TouchableOpacity>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </View>
  );
}
