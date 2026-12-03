import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
  View,
  Text,
  ScrollView,
  Modal,
  ActivityIndicator,
  Alert,
  TextInput,
  TouchableOpacity,
  Image,
  Linking,
} from 'react-native';
import { useRouter, useLocalSearchParams } from 'expo-router';
import {
  Star,
  CheckCircle2,
  Stethoscope,
  Video,
  Building2,
  CreditCard,
  Smartphone,
  Landmark,
  ShieldCheck,
  Lock,
  Search,
  X,
  MapPin,
  QrCode,
  ExternalLink,
  AlertCircle,
  RefreshCw,
} from 'lucide-react-native';
import { Card } from '../components/UI';
import { Button } from '../components/Button';
import { MotionView, MotionPressable } from '../components/Motion';
import { ScreenHeader } from '../components/ScreenHeader';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../lib/theme-context';
import { useAuth } from '../lib/auth-context';
import { api } from '../lib/api';
import { resolveMediaUrl } from '../lib/api-config';
import { filterFutureSlotsIST } from '../lib/date-time';

interface BookingDoctor {
  id: string;
  name: string;
  specialty: string;
  photoUrl?: string | null;
  rating: number;
  reviews: number;
  fee: number;
  hospitalName?: string;
  clinicAddress?: string;
  payoutUpiId?: string;
  hasCustomQr?: boolean;
}

interface DayAvailability {
  slots: string[];
  allSlots: string[];
  bookedSlots: string[];
  slotDurationMinutes: number;
  isBlockedOrClosed: boolean;
  vacationMode: boolean;
}

interface UPIQRPayload {
  appointmentId: string;
  orderId: string;
  amount: number;
  vpa: string;
  doctorName: string;
  doctorSpecialty: string;
  hospitalName: string;
  clinicAddress: string;
  medicalLicenseNumber: string;
  qrImage: string;
  uploadedQrImage?: string | null;
  uploadedQrLabel?: string;
  hasUploadedQr: boolean;
  upiUri: string;
  intentLinks: {
    generic: string;
    phonepe: string;
    gpay: string;
    paytm: string;
    bhim: string;
  };
  settlementType: 'DIRECT_DOCTOR_VPA' | 'DIRECT_DOCTOR_SCANNER' | 'DIRECT_BANK_SETTLEMENT';
}

const POPULAR_BANKS = [
  'HDFC Bank',
  'ICICI Bank',
  'State Bank of India (SBI)',
  'Axis Bank',
  'Kotak Mahindra Bank',
  'Punjab National Bank',
];

type PaymentMethod = 'UPI' | 'CARD' | 'NETBANKING';

const IST_ISO_FORMATTER = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Kolkata',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

function formatIstIsoDate(date: Date): string {
  return IST_ISO_FORMATTER.format(date);
}

export default function DoctorBookingScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{
    doctorId?: string;
    name?: string;
    specialty?: string;
    fee?: string;
    rating?: string;
    reviewCount?: string;
    hospitalName?: string;
    clinicAddress?: string;
    photoUrl?: string;
  }>();
  const insets = useSafeAreaInsets();
  const { isDark } = useTheme();
  const { user } = useAuth();

  const [selectedDoctor, setSelectedDoctor] = useState<BookingDoctor | null>(null);
  const [selectedDateIdx, setSelectedDateIdx] = useState(0);
  const [selectedTime, setSelectedTime] = useState<string | null>(null);
  const [consultationMode, setConsultationMode] = useState<'VIDEO' | 'IN_PERSON'>('VIDEO');
  const [patientNote, setPatientNote] = useState('');

  // Live Doctor Schedule Slots
  const [loadingSlots, setLoadingSlots] = useState(false);
  const [dayAvailability, setDayAvailability] = useState<DayAvailability | null>(null);

  // Created Appointment Cache (prevents 409 duplicate creation errors on retries)
  const [pendingAppt, setPendingAppt] = useState<{
    id: string;
    key: string;
  } | null>(null);

  // Payment States
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('UPI');
  const [qrDetails, setQrDetails] = useState<UPIQRPayload | null>(null);
  const [loadingQr, setLoadingQr] = useState(false);
  const [utrRef, setUtrRef] = useState('');
  const [upiId, setUpiId] = useState('');
  const [cardNumber, setCardNumber] = useState('');
  const [cardHolder, setCardHolder] = useState(user?.name || '');
  const [cardExpiry, setCardExpiry] = useState('');
  const [cardCvv, setCardCvv] = useState('');
  const [selectedBank, setSelectedBank] = useState('HDFC Bank');

  const [isBooking, setIsBooking] = useState(false);
  const [bookingError, setBookingError] = useState<string | null>(null);
  const [receiptData, setReceiptData] = useState<any | null>(null);
  const [showConfirmModal, setShowConfirmModal] = useState(false);
  const [doctorList, setDoctorList] = useState<BookingDoctor[]>([]);
  const [doctorSearch, setDoctorSearch] = useState('');
  const [loadingDoctors, setLoadingDoctors] = useState(false);
  const autoCheckedDoctorRef = React.useRef<string | null>(null);

  // Generate 7 days starting from today strictly in Asia/Kolkata (IST)
  const upcomingDates = useMemo(() => {
    const days: Array<{ iso: string; dayLabel: string; numLabel: string; fullLabel: string; isToday: boolean }> = [];
    const baseMs = Date.now();

    for (let i = 0; i < 7; i++) {
      const d = new Date(baseMs + i * 86400000);
      const iso = formatIstIsoDate(d);
      days.push({
        iso,
        dayLabel:
          i === 0
            ? 'Today'
            : i === 1
            ? 'Tmrw'
            : d.toLocaleDateString('en-IN', { weekday: 'short', timeZone: 'Asia/Kolkata' }),
        numLabel: d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' }),
        fullLabel: d.toLocaleDateString('en-IN', {
          weekday: 'short',
          day: 'numeric',
          month: 'short',
          year: 'numeric',
          timeZone: 'Asia/Kolkata',
        }),
        isToday: i === 0,
      });
    }
    return days;
  }, []);

  const filteredDoctorList = useMemo(() => {
    const q = doctorSearch.trim().toLowerCase();
    if (!q) return doctorList;
    return doctorList.filter(
      (d) =>
        d.name.toLowerCase().includes(q) ||
        d.specialty.toLowerCase().includes(q) ||
        (d.hospitalName || '').toLowerCase().includes(q) ||
        (d.clinicAddress || '').toLowerCase().includes(q)
    );
  }, [doctorList, doctorSearch]);

  // Reset cached pending appointment/QR if slot changes
  useEffect(() => {
    const chosenDate = upcomingDates[selectedDateIdx]?.iso || '';
    const currentKey = `${selectedDoctor?.id || ''}|${chosenDate}|${selectedTime || ''}|${consultationMode}`;
    if (pendingAppt && pendingAppt.key !== currentKey) {
      setPendingAppt(null);
      setQrDetails(null);
    }
  }, [selectedDoctor?.id, selectedDateIdx, selectedTime, consultationMode, upcomingDates, pendingAppt]);

  // Fetch doctor from URL params if provided
  useEffect(() => {
    if (params.doctorId && params.name) {
      setSelectedDoctor({
        id: params.doctorId,
        name: params.name.startsWith('Dr.') ? params.name : `Dr. ${params.name}`,
        specialty: params.specialty || 'General Practice',
        fee: params.fee ? parseInt(params.fee, 10) : 500,
        rating: params.rating ? parseFloat(params.rating) : 0,
        reviews: params.reviewCount ? parseInt(params.reviewCount, 10) : 0,
        hospitalName: params.hospitalName || 'CuraLink Clinic Partner',
        clinicAddress: params.clinicAddress || 'Online Video / Partner Clinic',
        photoUrl: resolveMediaUrl(params.photoUrl),
      });
    }
  }, [params]);

  useEffect(() => {
    async function fetchVerifiedDoctors() {
      setLoadingDoctors(true);
      try {
        const res = await api.get<any[]>('/doctors');
        if (res.data && Array.isArray(res.data)) {
          const mapped: BookingDoctor[] = res.data.map((d: any) => {
            const rawName = d.name || 'Specialist';
            return {
              id: d.id || d.userId,
              name: rawName.startsWith('Dr.') ? rawName : `Dr. ${rawName}`,
              specialty: d.specialization || d.specialty || 'General Practice',
              rating: typeof d.rating === 'number' && d.rating > 0 ? d.rating : 0,
              reviews: typeof d.reviewCount === 'number' ? d.reviewCount : 0,
              fee: d.consultationFee || 500,
              hospitalName: d.hospitalName || d.hospital || (d.city ? `Partner Clinic, ${d.city}` : 'CuraLink Clinic Partner'),
              clinicAddress: d.clinicAddress || (d.city ? `${d.city}` : 'Online Telehealth'),
              photoUrl: resolveMediaUrl(d.photoUrl || d.avatarUrl),
              payoutUpiId: d.payoutUpiId,
              hasCustomQr: Boolean(d.hasCustomQr),
            };
          });
          setDoctorList(mapped);
        }
      } catch (err) {
        console.error('Failed to load doctors for booking:', err);
      } finally {
        setLoadingDoctors(false);
      }
    }

    fetchVerifiedDoctors();
  }, []);

  // Fetch live schedule slots configured by the selected doctor for selectedDate
  const loadDateAvailability = useCallback(async () => {
    const docId = selectedDoctor?.id;
    const dateIso = upcomingDates[selectedDateIdx]?.iso;
    if (!docId || !dateIso) return;

    setLoadingSlots(true);
    setBookingError(null);
    try {
      const res = await api.get<DayAvailability>(
        `/doctors/${docId}/availability?date=${encodeURIComponent(dateIso)}&timezone=Asia/Kolkata`
      );
      if (res?.success && res.data) {
        const d = res.data;
        const rawSlots = Array.isArray(d.slots) ? d.slots : [];
        const rawAllSlots = Array.isArray(d.allSlots) ? d.allSlots : rawSlots;
        const slots = filterFutureSlotsIST(dateIso, rawSlots);
        const allSlots = filterFutureSlotsIST(dateIso, rawAllSlots);

        // If Today has zero remaining open slots (e.g. afternoon/evening), automatically jump to first open upcoming date
        if (
          selectedDateIdx === 0 &&
          slots.length === 0 &&
          !d.vacationMode &&
          autoCheckedDoctorRef.current !== docId
        ) {
          autoCheckedDoctorRef.current = docId;
          for (let idx = 1; idx < Math.min(4, upcomingDates.length); idx++) {
            const nextIso = upcomingDates[idx]?.iso;
            if (!nextIso) continue;
            const probe = await api
              .get<DayAvailability>(
                `/doctors/${docId}/availability?date=${encodeURIComponent(nextIso)}&timezone=Asia/Kolkata`
              )
              .catch(() => null);
            const probeFutureSlots = filterFutureSlotsIST(
              nextIso,
              Array.isArray(probe?.data?.slots) ? probe.data.slots : []
            );
            if (probe?.success && probeFutureSlots.length > 0) {
              setSelectedDateIdx(idx);
              return;
            }
          }
        }

        setDayAvailability({
          slots,
          allSlots,
          bookedSlots: Array.isArray(d.bookedSlots) ? d.bookedSlots : [],
          slotDurationMinutes: d.slotDurationMinutes || 30,
          isBlockedOrClosed: Boolean(d.isBlockedOrClosed),
          vacationMode: Boolean(d.vacationMode),
        });
        setSelectedTime((prev) => (prev && slots.includes(prev) ? prev : slots[0] || null));
      } else {
        setDayAvailability(null);
      }
    } catch {
      setDayAvailability(null);
    } finally {
      setLoadingSlots(false);
    }
  }, [selectedDoctor?.id, selectedDateIdx, upcomingDates]);

  useEffect(() => {
    loadDateAvailability();
  }, [loadDateAvailability]);

  // Clear pending reservation and QR scanner whenever doctor/date/time/mode changes
  useEffect(() => {
    setPendingAppt(null);
    setQrDetails(null);
    setBookingError(null);
  }, [selectedDoctor?.id, selectedDateIdx, selectedTime, consultationMode]);

  // Create or reuse pending appointment cleanly (eliminating duplicate collision errors)
  const ensureAppointmentCreated = async (): Promise<string> => {
    if (!selectedDoctor || !selectedTime) {
      throw new Error('Please choose an available consultation date and time slot.');
    }

    const chosenDate = upcomingDates[selectedDateIdx]?.iso || formatIstIsoDate(new Date());
    const currentKey = `${selectedDoctor.id}|${chosenDate}|${selectedTime}|${consultationMode}`;

    if (pendingAppt && pendingAppt.key === currentKey) {
      return pendingAppt.id;
    }

    try {
      const bookRes = await api.post<any>('/appointments/book', {
        doctorId: selectedDoctor.id,
        date: chosenDate,
        time: selectedTime,
        timezone: 'Asia/Kolkata',
        note: patientNote.trim() || undefined,
        type: consultationMode === 'VIDEO' ? 'VIDEO' : 'IN_PERSON',
      });

      const appointmentId = bookRes.data?.id || bookRes.data?.appointment?.id;
      if (!bookRes.success || !appointmentId) {
        throw new Error(bookRes.message || 'Failed to reserve appointment slot.');
      }
      setPendingAppt({ id: appointmentId, key: currentKey });
      return appointmentId;
    } catch (err: any) {
      const msg = String(err?.message || '');
      if (msg.toLowerCase().includes('already') || msg.toLowerCase().includes('scheduled')) {
        const myAppts = await api.get<any[]>('/appointments/my-appointments').catch(() => null);
        if (Array.isArray(myAppts?.data)) {
          const match = myAppts.data.find((a: any) => {
            const aDate = typeof a.date === 'string' ? a.date.split('T')[0] : '';
            return (
              a.status === 'PENDING' &&
              a.time === selectedTime &&
              aDate === chosenDate &&
              (a.doctorId === selectedDoctor.id || a.doctor?.id === selectedDoctor.id || a.doctor?.userId === selectedDoctor.id)
            );
          });
          if (match?.id) {
            setPendingAppt({ id: match.id, key: currentKey });
            return match.id;
          }
        }
        // Slot may have just been taken — refresh slots so next free slot is ready
        loadDateAvailability();
      }
      throw err;
    }
  };

  // Load Dynamic UPI QR or Doctor's Uploaded Scanner QR
  const handleLoadUpiQr = async (existingApptId?: string) => {
    setBookingError(null);
    setLoadingQr(true);
    try {
      const apptId = existingApptId || (await ensureAppointmentCreated());
      const res = await api.post<UPIQRPayload>('/payments/upipay/create-qr', {
        appointmentId: apptId,
      });
      if (!res?.success || !res.data) {
        throw new Error(res?.message || 'Could not load payment QR scanner.');
      }
      setQrDetails(res.data);
    } catch (err: any) {
      const errMsg = err?.message || 'Unable to generate payment QR.';
      setBookingError(errMsg);
      Alert.alert('QR Payment Notice', errMsg);
    } finally {
      setLoadingQr(false);
    }
  };

  const handleOpenUpiApp = async (uri: string, appLabel: string) => {
    if (!uri) return;
    try {
      const canOpen = await Linking.canOpenURL(uri);
      if (canOpen) {
        await Linking.openURL(uri);
      } else {
        Alert.alert(
          `${appLabel} Not Installed`,
          'Scan the QR code directly or use any installed UPI app on your phone to pay.'
        );
      }
    } catch {
      Alert.alert('UPI Launch', 'Please scan the QR image or tap Confirm Payment below.');
    }
  };

  const handleBookAndPay = async () => {
    setBookingError(null);
    if (!selectedDoctor || !selectedTime) {
      const msg = 'Please choose an available appointment date and time slot.';
      setBookingError(msg);
      Alert.alert('Select a Slot', msg);
      return;
    }

    const chosenDate = upcomingDates[selectedDateIdx]?.iso || formatIstIsoDate(new Date());

    if (paymentMethod === 'CARD') {
      const cleanCard = cardNumber.replace(/\D/g, '');
      if (cleanCard.length < 12 || !cardHolder.trim() || !/^\d{2}\/\d{2}$/.test(cardExpiry) || cardCvv.length < 3) {
        const msg = 'Please verify your 16-digit card number, cardholder name, MM/YY expiry, and CVV.';
        setBookingError(msg);
        Alert.alert('Invalid Card Details', msg);
        return;
      }
    }

    setIsBooking(true);
    try {
      const appointmentId = await ensureAppointmentCreated();

      if (paymentMethod === 'UPI') {
        if (!qrDetails) {
          setIsBooking(false);
          await handleLoadUpiQr(appointmentId);
          return;
        }

        const verifyRes = await api.post<any>('/payments/upipay/verify', {
          appointmentId,
          utr: utrRef.trim() || undefined,
          upiId: upiId.trim() || undefined,
        });
        if (!verifyRes.success) throw new Error(verifyRes.message || 'UPI payment verification failed.');
        const receipt = verifyRes.data?.receipt || {};
        setReceiptData({
          receiptId: receipt.receiptNumber || receipt.transactionId || `CL-${appointmentId.slice(-6).toUpperCase()}`,
          transactionId: receipt.transactionId || utrRef.trim(),
          appointmentId,
          doctorName: receipt.doctorName || qrDetails?.doctorName || selectedDoctor.name,
          specialty: receipt.doctorSpecialty || selectedDoctor.specialty,
          amount: receipt.amount || selectedDoctor.fee,
          method: 'UPI / Scanner',
          date: chosenDate,
          time: selectedTime,
          mode: consultationMode,
          hospitalName: receipt.hospitalName || qrDetails?.hospitalName || selectedDoctor.hospitalName,
          clinicAddress: receipt.clinicAddress || qrDetails?.clinicAddress || selectedDoctor.clinicAddress,
          settlementType: qrDetails?.settlementType,
          opdToken: consultationMode === 'IN_PERSON' ? `OPD-${appointmentId.slice(-4).toUpperCase()}` : undefined,
        });
      } else {
        const payPayload: Record<string, unknown> = {
          appointmentId,
          method: paymentMethod,
        };
        if (paymentMethod === 'CARD') payPayload.cardLast4 = cardNumber.replace(/\D/g, '').slice(-4) || '4242';
        if (paymentMethod === 'NETBANKING') payPayload.bankName = selectedBank;

        const payRes = await api.post<any>('/payments/checkout', payPayload);
        if (!payRes.success) throw new Error(payRes.message || 'Payment checkout failed.');
        const receipt = payRes?.data?.receipt || payRes?.data?.payment;
        setReceiptData({
          receiptId: receipt?.receiptId || receipt?.id || `RCPT-${Date.now().toString().slice(-6)}`,
          appointmentId,
          doctorName: selectedDoctor.name,
          specialty: selectedDoctor.specialty,
          amount: selectedDoctor.fee,
          method: paymentMethod,
          date: chosenDate,
          time: selectedTime,
          mode: consultationMode,
          hospitalName: selectedDoctor.hospitalName || 'CuraLink Partner Hospital',
          clinicAddress: selectedDoctor.clinicAddress || 'Hospital OPD Block',
          opdToken: consultationMode === 'IN_PERSON' ? `OPD-${appointmentId.slice(-4).toUpperCase()}` : undefined,
        });
      }

      setShowConfirmModal(true);
    } catch (err: any) {
      const errMsg = err?.message || 'Could not complete checkout. Please check slot availability or retry.';
      setBookingError(errMsg);
      if (
        errMsg.toLowerCase().includes('booked') ||
        errMsg.toLowerCase().includes('passed') ||
        errMsg.toLowerCase().includes('available')
      ) {
        setPendingAppt(null);
        setQrDetails(null);
        loadDateAvailability();
      }
      Alert.alert('Booking / Payment Notice', errMsg);
    } finally {
      setIsBooking(false);
    }
  };

  const handleFinish = () => {
    setShowConfirmModal(false);
    router.replace('/(tabs)/appointments');
  };

  if (selectedDoctor) {
    const initial = selectedDoctor.name.replace(/^Dr\.?\s*/i, '').charAt(0).toUpperCase();
    const chosenDateObj = upcomingDates[selectedDateIdx];
    const openSlots = filterFutureSlotsIST(chosenDateObj?.iso, dayAvailability?.slots || []);

    return (
      <View className="flex-1 bg-[#F6F8F9] dark:bg-[#071320]">
        <ScreenHeader
          title="Book Consultation & Pay"
          subtitle="Real-time doctor schedule & direct UPI/QR settlement"
          onBack={() => (params.doctorId ? router.back() : setSelectedDoctor(null))}
        />

        <ScrollView
          contentContainerStyle={{
            padding: 20,
            paddingBottom: Math.max(insets.bottom + 36, 52),
            gap: 18,
          }}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          {/* Doctor Info Card */}
          <MotionView delay={30}>
            <Card className="flex-row items-center gap-4 border border-[#E2E8F0] dark:border-[#163656]">
              <View className="h-16 w-16 items-center justify-center rounded-2xl bg-[#006D77] shadow-sm overflow-hidden">
                {selectedDoctor.photoUrl ? (
                  <Image source={{ uri: selectedDoctor.photoUrl }} className="h-full w-full" resizeMode="cover" />
                ) : (
                  <Text className="font-inter-bold text-2xl text-white">{initial}</Text>
                )}
              </View>
              <View className="flex-1">
                <View className="flex-row items-center gap-1.5">
                  <Text className="font-inter-bold text-lg text-[#0B1F33] dark:text-white" numberOfLines={1}>
                    {selectedDoctor.name}
                  </Text>
                  <ShieldCheck size={16} color="#006D77" />
                </View>
                <Text className="font-inter-medium text-xs text-[#006D77] dark:text-[#83C5BE]">
                  {selectedDoctor.specialty}
                </Text>
                <View className="mt-1 flex-row items-center gap-1">
                  <Star size={13} color="#F59E0B" fill="#F59E0B" />
                  <Text className="font-inter-bold text-xs text-[#0B1F33] dark:text-white">
                    {selectedDoctor.rating > 0 ? selectedDoctor.rating.toFixed(1) : 'New'}
                  </Text>
                  <Text className="font-inter text-xs text-slate-400">
                    ({selectedDoctor.reviews} verified reviews)
                  </Text>
                </View>
              </View>
            </Card>
          </MotionView>

          {/* 1. Consultation Mode */}
          <MotionView delay={60} className="space-y-2">
            <Text className="font-inter-bold text-sm text-[#0B1F33] dark:text-white">
              1. Select Consultation Type
            </Text>
            <View className="flex-row gap-3">
              {[
                { id: 'VIDEO', label: 'HD Video Call', icon: Video, desc: 'Direct WebRTC link' },
                { id: 'IN_PERSON', label: 'Clinic Visit', icon: Building2, desc: 'At doctor clinic' },
              ].map((m) => {
                const active = consultationMode === m.id;
                const Icon = m.icon;
                return (
                  <View key={m.id} className="flex-1">
                    <MotionPressable
                      onPress={() => setConsultationMode(m.id as 'VIDEO' | 'IN_PERSON')}
                      className={`items-center rounded-2xl border p-3.5 ${
                        active
                          ? 'border-[#006D77] bg-[#EAF4F5] dark:bg-[#112A44] dark:border-[#83C5BE]'
                          : 'border-[#E2E8F0] dark:border-[#163656] bg-white dark:bg-[#0B1F33]'
                      }`}
                    >
                      <Icon size={20} color={active ? (isDark ? '#83C5BE' : '#006D77') : '#64748B'} />
                      <Text
                        className={`font-inter-bold text-xs mt-1.5 ${
                          active ? 'text-[#006D77] dark:text-[#83C5BE]' : 'text-[#0B1F33] dark:text-slate-200'
                        }`}
                      >
                        {m.label}
                      </Text>
                      <Text className="font-inter text-[10px] text-slate-400 mt-0.5">{m.desc}</Text>
                    </MotionPressable>
                  </View>
                );
              })}
            </View>
          </MotionView>

          {/* 2. Choose Date */}
          <MotionView delay={90} className="space-y-2">
            <View className="flex-row items-center justify-between">
              <Text className="font-inter-bold text-sm text-[#0B1F33] dark:text-white">
                2. Select Consultation Date
              </Text>
              <Text className="font-inter text-xs text-[#006D77] dark:text-[#83C5BE]">IST Timezone</Text>
            </View>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 10 }}>
              {upcomingDates.map((d, i) => {
                const active = selectedDateIdx === i;
                return (
                  <MotionPressable
                    key={d.iso}
                    onPress={() => setSelectedDateIdx(i)}
                    className={`w-24 items-center rounded-2xl border px-3 py-3 ${
                      active
                        ? 'border-[#006D77] bg-[#006D77]'
                        : 'border-[#E2E8F0] dark:border-[#163656] bg-white dark:bg-[#0B1F33]'
                    }`}
                  >
                    <Text className={`font-inter-medium text-[11px] ${active ? 'text-[#83C5BE]' : 'text-slate-400'}`}>
                      {d.dayLabel}
                    </Text>
                    <Text className={`font-inter-bold text-sm mt-0.5 ${active ? 'text-white' : 'text-[#0B1F33] dark:text-white'}`}>
                      {d.numLabel}
                    </Text>
                  </MotionPressable>
                );
              })}
            </ScrollView>
          </MotionView>

          {/* 3. Doctor-Controlled Real Time Slots */}
          <MotionView delay={120} className="space-y-2">
            <View className="flex-row items-center justify-between">
              <Text className="font-inter-bold text-sm text-[#0B1F33] dark:text-white">
                3. Available Time Slot ({chosenDateObj?.dayLabel})
              </Text>
              {dayAvailability && (
                <Text className="font-inter text-[11px] text-slate-400">
                  {dayAvailability.slotDurationMinutes}-min slots
                </Text>
              )}
            </View>

            {loadingSlots ? (
              <Card className="p-4 flex-row items-center justify-center gap-2 border border-[#E2E8F0] dark:border-[#163656]">
                <ActivityIndicator size="small" color="#006D77" />
                <Text className="font-inter text-xs text-slate-500">Checking doctor&apos;s live availability...</Text>
              </Card>
            ) : dayAvailability?.vacationMode || dayAvailability?.isBlockedOrClosed ? (
              <Card className="p-4 items-center border border-amber-200 dark:border-amber-900 bg-amber-50/50 dark:bg-amber-950/20">
                <Text className="font-inter-semibold text-xs text-amber-800 dark:text-amber-300 text-center">
                  {dayAvailability.vacationMode
                    ? `${selectedDoctor.name} is temporarily on vacation and not accepting new slots right now.`
                    : `No clinic hours configured or date marked closed on ${chosenDateObj?.numLabel}. Please choose another date.`}
                </Text>
              </Card>
            ) : openSlots.length === 0 ? (
              <Card className="p-4 items-center border border-amber-200 dark:border-amber-900 bg-amber-50/50 dark:bg-amber-950/20">
                <Text className="font-inter text-xs text-amber-800 dark:text-amber-300 text-center">
                  All slots on {chosenDateObj?.numLabel} are filled or elapsed. Please select another date above.
                </Text>
              </Card>
            ) : (
              <View className="flex-row flex-wrap gap-2.5">
                {openSlots.map((time) => {
                  const active = selectedTime === time;
                  return (
                    <MotionPressable
                      key={time}
                      onPress={() => setSelectedTime(time)}
                      className={`rounded-full border px-4 py-2.5 ${
                        active
                          ? 'border-[#006D77] bg-[#006D77]'
                          : 'border-[#E2E8F0] dark:border-[#163656] bg-white dark:bg-[#0B1F33]'
                      }`}
                    >
                      <Text
                        className={`font-inter-semibold text-xs ${
                          active ? 'text-white' : 'text-[#0B1F33] dark:text-slate-200'
                        }`}
                      >
                        {time}
                      </Text>
                    </MotionPressable>
                  );
                })}
              </View>
            )}
          </MotionView>

          {/* 4. Pre-Visit Symptom Note */}
          <MotionView delay={150} className="space-y-1.5">
            <Text className="font-inter-bold text-sm text-[#0B1F33] dark:text-white">
              4. Pre-Visit Symptom Intake Note (Sent to Doctor)
            </Text>
            <View className="rounded-2xl border border-[#E2E8F0] dark:border-[#163656] bg-white dark:bg-[#0B1F33] p-3">
              <TextInput
                value={patientNote}
                onChangeText={setPatientNote}
                placeholder="e.g., Fever 101°F for 2 days, persistent dry cough, BP history..."
                placeholderTextColor="#94A3B8"
                className="font-inter text-xs text-[#0B1F33] dark:text-white"
                multiline
                numberOfLines={2}
              />
            </View>
          </MotionView>

          {/* 5. Real Payment Method (Doctor QR Scanner / UPI / Card / NetBanking) */}
          <MotionView delay={180} className="space-y-3">
            <View className="flex-row items-center justify-between">
              <Text className="font-inter-bold text-sm text-[#0B1F33] dark:text-white">
                5. Secure Direct Settlement
              </Text>
              <View className="flex-row items-center gap-1">
                <Lock size={12} color="#10B981" />
                <Text className="font-inter text-[11px] text-emerald-600 dark:text-emerald-400">
                  0% Platform Commission
                </Text>
              </View>
            </View>

            <View className="flex-row gap-2.5">
              {[
                { id: 'UPI', label: 'UPI / QR Scan', icon: QrCode },
                { id: 'CARD', label: 'Debit / Card', icon: CreditCard },
                { id: 'NETBANKING', label: 'Net Banking', icon: Landmark },
              ].map((pm) => {
                const active = paymentMethod === pm.id;
                const Icon = pm.icon;
                return (
                  <View key={pm.id} className="flex-1">
                    <MotionPressable
                      onPress={() => setPaymentMethod(pm.id as PaymentMethod)}
                      className={`items-center justify-center gap-1.5 rounded-2xl border py-3 px-2 ${
                        active
                          ? 'border-[#006D77] bg-[#EAF4F5] dark:bg-[#112A44] dark:border-[#83C5BE]'
                          : 'border-[#E2E8F0] dark:border-[#163656] bg-white dark:bg-[#0B1F33]'
                      }`}
                    >
                      <Icon size={18} color={active ? (isDark ? '#83C5BE' : '#006D77') : '#64748B'} />
                      <Text
                        className={`font-inter-semibold text-xs ${
                          active ? 'text-[#006D77] dark:text-[#83C5BE]' : 'text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        {pm.label}
                      </Text>
                    </MotionPressable>
                  </View>
                );
              })}
            </View>

            {/* UPI / Doctor QR Scanner Sub-view */}
            {paymentMethod === 'UPI' && (
              <Card className="p-4 space-y-3 border border-[#E2E8F0] dark:border-[#163656]">
                {!qrDetails ? (
                  <View className="items-center py-3 space-y-3">
                    <QrCode size={36} color={isDark ? '#83C5BE' : '#006D77'} />
                    <Text className="font-inter text-xs text-slate-600 dark:text-slate-300 text-center">
                      Load {selectedDoctor.name}&apos;s verified Payment QR Scanner or dynamic UPI link to complete payment directly.
                    </Text>
                    <TouchableOpacity
                      onPress={handleLoadUpiQr}
                      disabled={loadingQr || !selectedTime}
                      className="px-4 py-2.5 rounded-xl bg-[#006D77] flex-row items-center gap-2 disabled:opacity-50"
                    >
                      {loadingQr ? (
                        <ActivityIndicator size="small" color="#FFFFFF" />
                      ) : (
                        <>
                          <QrCode size={15} color="#FFFFFF" />
                          <Text className="font-inter-bold text-xs text-white">
                            Show Doctor QR &amp; Pay ₹{selectedDoctor.fee}
                          </Text>
                        </>
                      )}
                    </TouchableOpacity>
                  </View>
                ) : (
                  <View className="space-y-3">
                    <View className="flex-row items-center justify-between">
                      <Text className="font-inter-bold text-xs text-[#006D77] dark:text-[#83C5BE]">
                        {qrDetails.settlementType === 'DIRECT_DOCTOR_SCANNER'
                          ? qrDetails.uploadedQrLabel || 'Clinic Payment Scanner QR'
                          : qrDetails.settlementType === 'DIRECT_DOCTOR_VPA'
                          ? `Direct Doctor UPI (${qrDetails.vpa})`
                          : 'Verified UPI Settlement'}
                      </Text>
                      <TouchableOpacity onPress={handleLoadUpiQr}>
                        <RefreshCw size={14} color="#64748B" />
                      </TouchableOpacity>
                    </View>

                    <View className="items-center bg-white p-3 rounded-2xl border border-slate-200">
                      <Image
                        source={{ uri: qrDetails.uploadedQrImage || qrDetails.qrImage }}
                        className="w-48 h-48"
                        resizeMode="contain"
                      />
                      <Text className="font-inter-semibold text-[11px] text-slate-600 mt-2">
                        Pay ₹{qrDetails.amount} · Order #{qrDetails.orderId}
                      </Text>
                    </View>

                    {/* Direct Mobile UPI App Intents (when VPA intent URI exists) */}
                    {Boolean(qrDetails.upiUri) && (
                      <View className="space-y-1.5">
                        <Text className="font-inter-semibold text-[11px] text-slate-500 dark:text-slate-400">
                          Or tap to pay directly with your UPI app:
                        </Text>
                        <View className="flex-row flex-wrap gap-2">
                          {[
                            { label: 'GPay', uri: qrDetails.intentLinks.gpay },
                            { label: 'PhonePe', uri: qrDetails.intentLinks.phonepe },
                            { label: 'Paytm', uri: qrDetails.intentLinks.paytm },
                            { label: 'Any UPI App', uri: qrDetails.intentLinks.generic },
                          ].map((app) => (
                            <TouchableOpacity
                              key={app.label}
                              onPress={() => handleOpenUpiApp(app.uri, app.label)}
                              className="flex-row items-center gap-1 rounded-full px-3 py-1.5 border border-[#006D77]/30 bg-[#EAF4F5] dark:bg-[#112A44]"
                            >
                              <ExternalLink size={11} color="#006D77" />
                              <Text className="font-inter-bold text-xs text-[#006D77] dark:text-[#83C5BE]">
                                {app.label}
                              </Text>
                            </TouchableOpacity>
                          ))}
                        </View>
                      </View>
                    )}

                    <View className="gap-2.5 pt-1">
                      <TextInput
                        value={utrRef}
                        onChangeText={setUtrRef}
                        placeholder="12-digit UTR / Transaction Ref (optional)"
                        placeholderTextColor="#94A3B8"
                        style={{ minHeight: 46, paddingVertical: 8 }}
                        className="rounded-xl border border-[#DCE5E9] dark:border-[#163656] bg-[#F6F8F9] dark:bg-[#071320] px-3.5 font-inter text-xs text-[#0B1F33] dark:text-white"
                      />
                      <TextInput
                        value={upiId}
                        onChangeText={setUpiId}
                        placeholder="Your paying UPI ID (optional, e.g. name@okaxis)"
                        placeholderTextColor="#94A3B8"
                        autoCapitalize="none"
                        style={{ minHeight: 46, paddingVertical: 8 }}
                        className="rounded-xl border border-[#DCE5E9] dark:border-[#163656] bg-[#F6F8F9] dark:bg-[#071320] px-3.5 font-inter text-xs text-[#0B1F33] dark:text-white"
                      />
                    </View>
                  </View>
                )}
              </Card>
            )}

            {/* Card Option Sub-view */}
            {paymentMethod === 'CARD' && (
              <Card className="p-4 space-y-3 border border-[#E2E8F0] dark:border-[#163656]">
                <TextInput
                  value={cardNumber}
                  onChangeText={(t) => setCardNumber(t.replace(/[^0-9]/g, '').slice(0, 16))}
                  placeholder="Card Number (16 Digits)"
                  placeholderTextColor="#94A3B8"
                  keyboardType="numeric"
                  className="rounded-xl border border-[#DCE5E9] dark:border-[#163656] bg-[#F6F8F9] dark:bg-[#071320] px-3 py-2.5 font-inter text-xs text-[#0B1F33] dark:text-white"
                />
                <TextInput
                  value={cardHolder}
                  onChangeText={setCardHolder}
                  placeholder="Cardholder Full Name"
                  placeholderTextColor="#94A3B8"
                  className="rounded-xl border border-[#DCE5E9] dark:border-[#163656] bg-[#F6F8F9] dark:bg-[#071320] px-3 py-2.5 font-inter text-xs text-[#0B1F33] dark:text-white"
                />
                <View className="flex-row gap-2.5">
                  <TextInput
                    value={cardExpiry}
                    onChangeText={(t) => {
                      let clean = t.replace(/[^0-9]/g, '').slice(0, 4);
                      if (clean.length > 2) clean = `${clean.slice(0, 2)}/${clean.slice(2)}`;
                      setCardExpiry(clean);
                    }}
                    placeholder="MM/YY"
                    placeholderTextColor="#94A3B8"
                    keyboardType="numeric"
                    maxLength={5}
                    className="flex-1 rounded-xl border border-[#DCE5E9] dark:border-[#163656] bg-[#F6F8F9] dark:bg-[#071320] px-3 py-2.5 font-inter text-xs text-[#0B1F33] dark:text-white text-center"
                  />
                  <TextInput
                    value={cardCvv}
                    onChangeText={(t) => setCardCvv(t.replace(/[^0-9]/g, '').slice(0, 3))}
                    placeholder="CVV"
                    placeholderTextColor="#94A3B8"
                    keyboardType="numeric"
                    secureTextEntry
                    maxLength={3}
                    className="flex-1 rounded-xl border border-[#DCE5E9] dark:border-[#163656] bg-[#F6F8F9] dark:bg-[#071320] px-3 py-2.5 font-inter text-xs text-[#0B1F33] dark:text-white text-center"
                  />
                </View>
              </Card>
            )}

            {/* Net Banking Sub-view */}
            {paymentMethod === 'NETBANKING' && (
              <Card className="p-4 space-y-2.5 border border-[#E2E8F0] dark:border-[#163656]">
                <Text className="font-inter-semibold text-xs text-slate-500 dark:text-slate-400">
                  Select your Bank:
                </Text>
                <View className="flex-row flex-wrap gap-2">
                  {POPULAR_BANKS.map((b) => (
                    <TouchableOpacity
                      key={b}
                      onPress={() => setSelectedBank(b)}
                      className={`rounded-full px-3 py-1.5 border ${
                        selectedBank === b
                          ? 'bg-[#006D77] border-[#006D77]'
                          : 'bg-[#F4F7F8] dark:bg-[#071320] border-[#E2E8F0] dark:border-[#163656]'
                      }`}
                    >
                      <Text
                        className={`font-inter-semibold text-xs ${
                          selectedBank === b ? 'text-white' : 'text-[#0B1F33] dark:text-slate-200'
                        }`}
                      >
                        {b}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </View>
              </Card>
            )}
          </MotionView>

          {/* 6. Transparent Fee Summary */}
          <MotionView delay={210}>
            <Card className="p-4 space-y-3 border border-[#E2E8F0] dark:border-[#163656]">
              <View className="flex-row justify-between items-center">
                <Text className="font-inter text-xs text-slate-500 dark:text-slate-400">Doctor Consultation Fee</Text>
                <Text className="font-inter-semibold text-xs text-[#0B1F33] dark:text-white">
                  ₹{selectedDoctor.fee}
                </Text>
              </View>
              <View className="flex-row justify-between items-center">
                <Text className="font-inter text-xs text-slate-500 dark:text-slate-400">
                  Digital E-Prescription &amp; EHR Vault
                </Text>
                <Text className="font-inter-bold text-xs text-emerald-600 dark:text-emerald-400">FREE</Text>
              </View>
              <View className="h-[1px] bg-[#E2E8F0] dark:bg-[#163656]" />
              <View className="flex-row justify-between items-center pt-1">
                <Text className="font-inter-bold text-sm text-[#0B1F33] dark:text-white">Total Payable</Text>
                <Text className="font-inter-bold text-xl text-[#006D77] dark:text-[#83C5BE]">
                  ₹{selectedDoctor.fee}
                </Text>
              </View>
            </Card>
          </MotionView>

          {bookingError ? (
            <View className="rounded-2xl border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/40 p-3.5 flex-row items-start gap-2.5">
              <AlertCircle size={17} color="#E11D48" style={{ marginTop: 1 }} />
              <View className="flex-1">
                <Text className="font-inter-semibold text-xs leading-4 text-rose-700 dark:text-rose-300">
                  {bookingError}
                </Text>
                <View className="mt-2 flex-row flex-wrap gap-2">
                  <TouchableOpacity
                    onPress={loadDateAvailability}
                    className="rounded-lg bg-rose-600 px-3 py-1.5"
                  >
                    <Text className="font-inter-bold text-[11px] text-white">Refresh Slots</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    onPress={() => router.push('/(tabs)/appointments')}
                    className="rounded-lg bg-white dark:bg-[#0B1F33] border border-rose-200 dark:border-rose-800 px-3 py-1.5"
                  >
                    <Text className="font-inter-bold text-[11px] text-rose-700 dark:text-rose-300">
                      View My Visits
                    </Text>
                  </TouchableOpacity>
                </View>
              </View>
            </View>
          ) : null}

          <Button
            title={
              isBooking
                ? 'Confirming Booking...'
                : paymentMethod === 'UPI' && qrDetails
                ? `Verify & Confirm Booking (₹${selectedDoctor.fee})`
                : `Pay ₹${selectedDoctor.fee} & Confirm Booking`
            }
            onPress={handleBookAndPay}
            disabled={!selectedTime || isBooking || loadingQr}
            isLoading={isBooking || loadingQr}
          />
        </ScrollView>

        {/* Clinical Confirmation Invoice Receipt Modal */}
        <Modal visible={showConfirmModal} animationType="none" transparent>
          <View className="flex-1 bg-black/70 justify-end">
            <View
              style={{ paddingBottom: Math.max(insets.bottom, 24) }}
              className="rounded-t-[32px] bg-white dark:bg-[#071320] p-6 border-t border-[#E2E8F0] dark:border-[#163656]"
            >
              <View className="items-center mb-5">
                <View className="mb-3.5 rounded-full bg-emerald-50 dark:bg-emerald-950/60 p-4 border border-emerald-200 dark:border-emerald-800">
                  <CheckCircle2 size={46} color="#10B981" />
                </View>
                <Text className="font-inter-bold text-2xl text-[#0B1F33] dark:text-white">
                  Clinical Invoice &amp; Booking Confirmed
                </Text>
                <Text className="font-inter text-xs text-slate-500 dark:text-slate-400 mt-1">
                  Verified payment receipt issued for your consultation.
                </Text>
              </View>

              {receiptData && (
                <Card className="p-4 space-y-2.5 mb-5 bg-[#F8FAFB] dark:bg-[#0B1F33] border border-[#E2E8F0] dark:border-[#163656]">
                  <View className="flex-row justify-between items-center pb-2 border-b border-[#E2E8F0] dark:border-[#163656]">
                    <Text className="font-inter-semibold text-xs text-slate-500">Receipt No.</Text>
                    <Text className="font-inter-bold text-xs text-[#006D77] dark:text-[#83C5BE]">
                      #{receiptData.receiptId}
                    </Text>
                  </View>
                  <View className="flex-row justify-between items-center">
                    <Text className="font-inter text-xs text-slate-500">Doctor</Text>
                    <Text className="font-inter-bold text-xs text-[#0B1F33] dark:text-white">
                      {receiptData.doctorName} ({receiptData.specialty})
                    </Text>
                  </View>
                  <View className="flex-row justify-between items-center">
                    <Text className="font-inter text-xs text-slate-500">Clinic / Hospital</Text>
                    <Text className="font-inter-semibold text-xs text-[#0B1F33] dark:text-white" numberOfLines={1}>
                      {receiptData.hospitalName}
                    </Text>
                  </View>
                  <View className="flex-row justify-between items-center">
                    <Text className="font-inter text-xs text-slate-500">Slot Scheduled</Text>
                    <Text className="font-inter-bold text-xs text-[#0B1F33] dark:text-white">
                      {chosenDateObj?.fullLabel} · {receiptData.time} IST
                    </Text>
                  </View>
                  {receiptData.transactionId ? (
                    <View className="flex-row justify-between items-center">
                      <Text className="font-inter text-xs text-slate-500">Transaction / UTR</Text>
                      <Text className="font-inter-mono text-xs text-[#0B1F33] dark:text-white">
                        {receiptData.transactionId}
                      </Text>
                    </View>
                  ) : null}
                  <View className="flex-row justify-between items-center pt-2 border-t border-[#E2E8F0] dark:border-[#163656]">
                    <Text className="font-inter-bold text-xs text-[#0B1F33] dark:text-white">Total Paid</Text>
                    <View className="flex-row items-center gap-1.5">
                      <View className="rounded-full bg-emerald-100 dark:bg-emerald-950 px-2 py-0.5">
                        <Text className="font-inter-bold text-[10px] text-emerald-700 dark:text-emerald-300">
                          PAID ({receiptData.method})
                        </Text>
                      </View>
                      <Text className="font-inter-bold text-sm text-[#006D77] dark:text-[#83C5BE]">
                        ₹{receiptData.amount}
                      </Text>
                    </View>
                  </View>

                  {receiptData.mode === 'IN_PERSON' && (
                    <View className="mt-2 pt-2 border-t border-[#E2E8F0] dark:border-[#163656] space-y-1">
                      <Text className="font-inter-bold text-[11px] text-[#006D77] dark:text-[#83C5BE]">
                        OPD Pass #{receiptData.opdToken} · {receiptData.clinicAddress}
                      </Text>
                    </View>
                  )}
                </Card>
              )}

              <Button title="View in Appointments" onPress={handleFinish} />
            </View>
          </View>
        </Modal>
      </View>
    );
  }

  // Doctor selection list when opened without params
  return (
    <View className="flex-1 bg-[#F6F8F9] dark:bg-[#071320]">
      <ScreenHeader title="Select Verified Specialist" subtitle="Board-Certified Doctors & Hospitals" />

      <View className="px-5 pt-3 pb-1">
        <View className="flex-row items-center rounded-2xl border border-[#DCE5E9] dark:border-[#163656] bg-white dark:bg-[#0B1F33] px-3.5 py-2.5 shadow-2xs">
          <Search size={16} color={isDark ? '#83C5BE' : '#006D77'} />
          <TextInput
            value={doctorSearch}
            onChangeText={setDoctorSearch}
            placeholder="Search doctor, specialty, or hospital..."
            placeholderTextColor="#94A3B8"
            className="flex-1 font-inter text-xs text-[#0B1F33] dark:text-white ml-2.5 py-0"
            autoCapitalize="none"
          />
          {doctorSearch.length > 0 && (
            <TouchableOpacity onPress={() => setDoctorSearch('')}>
              <X size={16} color="#94A3B8" />
            </TouchableOpacity>
          )}
        </View>
      </View>

      <ScrollView
        contentContainerStyle={{
          padding: 20,
          paddingTop: 12,
          paddingBottom: Math.max(insets.bottom + 20, 36),
          gap: 12,
        }}
        showsVerticalScrollIndicator={false}
      >
        {loadingDoctors ? (
          <View className="py-20 items-center justify-center">
            <ActivityIndicator size="large" color="#006D77" />
            <Text className="mt-3 font-inter text-xs text-slate-500 dark:text-slate-400">
              Loading verified doctors...
            </Text>
          </View>
        ) : filteredDoctorList.length === 0 ? (
          <Card className="items-center py-12 space-y-2">
            <Stethoscope size={36} color="#94A3B8" />
            <Text className="font-inter-semibold text-base text-[#0B1F33] dark:text-white">
              No Doctors Found
            </Text>
          </Card>
        ) : (
          filteredDoctorList.map((doctor, idx) => {
            const initial = doctor.name.replace(/^Dr\.?\s*/i, '').charAt(0).toUpperCase();
            return (
              <MotionView key={doctor.id} delay={Math.min(idx * 40, 200)}>
                <MotionPressable onPress={() => setSelectedDoctor(doctor)}>
                  <Card className="flex-row items-center gap-4 border border-[#E2E8F0] dark:border-[#163656]">
                    <View className="h-14 w-14 items-center justify-center rounded-2xl bg-[#006D77]">
                      <Text className="font-inter-bold text-lg text-white">{initial}</Text>
                    </View>
                    <View className="flex-1">
                      <View className="flex-row items-start justify-between">
                        <View className="flex-1 pr-2">
                          <Text className="font-inter-bold text-[#0B1F33] dark:text-white text-base" numberOfLines={1}>
                            {doctor.name}
                          </Text>
                          <Text className="font-inter-medium text-xs text-[#006D77] dark:text-[#83C5BE]">
                            {doctor.specialty}
                          </Text>
                        </View>
                        <Text className="font-inter-bold text-[#006D77] dark:text-[#83C5BE] text-base">
                          ₹{doctor.fee}
                        </Text>
                      </View>
                      {doctor.hospitalName ? (
                        <View className="flex-row items-center gap-1 mt-0.5">
                          <Building2 size={11} color="#64748B" />
                          <Text className="font-inter-medium text-[11px] text-slate-500 dark:text-slate-400" numberOfLines={1}>
                            {doctor.hospitalName}
                          </Text>
                        </View>
                      ) : null}
                      <View className="flex-row items-center gap-1 mt-1">
                        <Star size={12} color="#F59E0B" fill="#F59E0B" />
                        <Text className="font-inter-bold text-xs text-[#0B1F33] dark:text-white">
                          {doctor.rating > 0 ? doctor.rating.toFixed(1) : 'New'}
                        </Text>
                        <Text className="font-inter text-[11px] text-slate-400">• Tap to book &amp; pay</Text>
                      </View>
                    </View>
                  </Card>
                </MotionPressable>
              </MotionView>
            );
          })
        )}
      </ScrollView>
    </View>
  );
}
