import React, { useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  ScrollView,
  RefreshControl,
  Switch,
  Alert,
  TouchableOpacity,
  TextInput,
  ActivityIndicator,
} from 'react-native';
import {
  Calendar,
  Video,
  Building2,
  CheckCircle2,
  Copy,
  Sun,
  Moon,
  Plus,
  X,
  Clock,
  ShieldCheck,
} from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Card, Badge } from '../../components/UI';
import { Button } from '../../components/Button';
import { MotionView } from '../../components/Motion';
import { DoctorTopNav } from '../../components/DoctorTopNav';
import { useTheme } from '../../lib/theme-context';
import { api } from '../../lib/api';

interface DayShiftConfig {
  key: 'MON' | 'TUE' | 'WED' | 'THU' | 'FRI' | 'SAT' | 'SUN';
  label: string;
  active: boolean;
  morningStart: string;
  morningEnd: string;
  eveningStart: string;
  eveningEnd: string;
  eveningEnabled: boolean;
}

interface DoctorScheduleConfig {
  days: DayShiftConfig[];
  slotDurationMinutes: number;
  bufferMinutes: number;
  vacationMode: boolean;
  acceptingEmergency: boolean;
  blockedDates: string[];
  customDateSlots: Record<string, string[]>;
}

const DEFAULT_DAYS: DayShiftConfig[] = [
  { key: 'MON', label: 'Monday', active: true, morningStart: '09:00', morningEnd: '13:00', eveningStart: '16:00', eveningEnd: '19:30', eveningEnabled: true },
  { key: 'TUE', label: 'Tuesday', active: true, morningStart: '09:00', morningEnd: '13:00', eveningStart: '16:00', eveningEnd: '19:30', eveningEnabled: true },
  { key: 'WED', label: 'Wednesday', active: true, morningStart: '09:00', morningEnd: '13:00', eveningStart: '16:00', eveningEnd: '19:30', eveningEnabled: true },
  { key: 'THU', label: 'Thursday', active: true, morningStart: '09:00', morningEnd: '13:00', eveningStart: '16:00', eveningEnd: '19:30', eveningEnabled: true },
  { key: 'FRI', label: 'Friday', active: true, morningStart: '09:00', morningEnd: '13:00', eveningStart: '16:00', eveningEnd: '19:30', eveningEnabled: true },
  { key: 'SAT', label: 'Saturday', active: true, morningStart: '10:00', morningEnd: '14:00', eveningStart: '16:00', eveningEnd: '18:00', eveningEnabled: false },
  { key: 'SUN', label: 'Sunday', active: false, morningStart: '10:00', morningEnd: '13:00', eveningStart: '17:00', eveningEnd: '19:00', eveningEnabled: false },
];

export default function DoctorScheduleScreen() {
  const insets = useSafeAreaInsets();
  const { isDark } = useTheme();

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [saving, setSaving] = useState(false);

  const [consultationModes, setConsultationModes] = useState<string[]>(['VIDEO', 'IN_PERSON']);
  const [schedule, setSchedule] = useState<DoctorScheduleConfig>({
    days: DEFAULT_DAYS,
    slotDurationMinutes: 30,
    bufferMinutes: 0,
    vacationMode: false,
    acceptingEmergency: true,
    blockedDates: [],
    customDateSlots: {},
  });

  // Add Blocked Date / Custom Slot helpers
  const [newBlockedDate, setNewBlockedDate] = useState('');
  const [customDate, setCustomDate] = useState('');
  const [customTime, setCustomTime] = useState('07:30 PM');

  const fetchScheduleData = useCallback(async () => {
    try {
      const [schedRes, profRes] = await Promise.all([
        api.get<DoctorScheduleConfig>('/doctor/me/schedule').catch(() => null),
        api.get<any>('/doctor/me/profile').catch(() => null),
      ]);

      if (schedRes?.success && schedRes.data) {
        setSchedule({
          days: Array.isArray(schedRes.data.days) ? schedRes.data.days : DEFAULT_DAYS,
          slotDurationMinutes: schedRes.data.slotDurationMinutes || 30,
          bufferMinutes: schedRes.data.bufferMinutes || 0,
          vacationMode: Boolean(schedRes.data.vacationMode),
          acceptingEmergency: schedRes.data.acceptingEmergency !== false,
          blockedDates: Array.isArray(schedRes.data.blockedDates) ? schedRes.data.blockedDates : [],
          customDateSlots: schedRes.data.customDateSlots || {},
        });
      }

      if (profRes?.data?.consultationModes && Array.isArray(profRes.data.consultationModes)) {
        setConsultationModes(profRes.data.consultationModes);
      }
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    fetchScheduleData();
  }, [fetchScheduleData]);

  const toggleDayActive = (index: number) => {
    setSchedule((prev) => ({
      ...prev,
      days: prev.days.map((d, i) => (i === index ? { ...d, active: !d.active } : d)),
    }));
  };

  const toggleEveningShift = (index: number) => {
    setSchedule((prev) => ({
      ...prev,
      days: prev.days.map((d, i) => (i === index ? { ...d, eveningEnabled: !d.eveningEnabled } : d)),
    }));
  };

  const handleApplyWeekdays = () => {
    const mon = schedule.days[0];
    setSchedule((prev) => ({
      ...prev,
      days: prev.days.map((d, i) =>
        i <= 4
          ? {
              ...d,
              active: true,
              morningStart: mon.morningStart,
              morningEnd: mon.morningEnd,
              eveningStart: mon.eveningStart,
              eveningEnd: mon.eveningEnd,
              eveningEnabled: mon.eveningEnabled,
            }
          : d
      ),
    }));
    Alert.alert('Synced', 'Monday shift timings applied to Monday–Friday.');
  };

  const handleToggleMode = (mode: 'VIDEO' | 'IN_PERSON') => {
    setConsultationModes((prev) => {
      if (prev.includes(mode)) {
        if (prev.length === 1) {
          Alert.alert('Required Mode', 'At least one consultation mode must stay active.');
          return prev;
        }
        return prev.filter((m) => m !== mode);
      }
      return [...prev, mode];
    });
  };

  const handleAddBlockedDate = () => {
    const clean = newBlockedDate.trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(clean)) {
      Alert.alert('Format Needed', 'Enter blocked date as YYYY-MM-DD (e.g., 2026-12-25).');
      return;
    }
    if (!schedule.blockedDates.includes(clean)) {
      setSchedule((prev) => ({ ...prev, blockedDates: [...prev.blockedDates, clean].sort() }));
    }
    setNewBlockedDate('');
  };

  const handleAddCustomSlot = async () => {
    const cleanDate = customDate.trim();
    const cleanTime = customTime.trim().toUpperCase();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(cleanDate)) {
      Alert.alert('Invalid Date', 'Enter custom slot date in YYYY-MM-DD format.');
      return;
    }
    if (!/^\d{1,2}:\d{2}\s*(AM|PM)$/.test(cleanTime)) {
      Alert.alert('Invalid Time', 'Enter custom time like "07:30 PM" or "11:00 AM".');
      return;
    }

    try {
      const res = await api.post<DoctorScheduleConfig>('/doctor/me/schedule/custom-slot', {
        date: cleanDate,
        time: cleanTime,
      });
      if (res?.success && res.data) {
        setSchedule(res.data);
        setCustomDate('');
        Alert.alert('Custom Slot Published', `${cleanTime} on ${cleanDate} is now live for patients.`);
      }
    } catch (err: any) {
      Alert.alert('Error', err?.message || 'Could not publish custom date slot.');
    }
  };

  const handleSaveSchedule = async () => {
    setSaving(true);
    try {
      const [schedSave] = await Promise.all([
        api.put('/doctor/me/schedule', schedule),
        api.patch('/doctor/me/profile', { consultationModes }),
      ]);
      if (!schedSave?.success) {
        throw new Error(schedSave?.message || 'Failed to persist schedule');
      }
      Alert.alert(
        'Schedule Published Live!',
        'Your shifts, slot duration, buffer, blocked dates & consultation modes are synced to the live booking calendar.'
      );
    } catch (err: any) {
      Alert.alert('Save Error', err?.message || 'Could not save schedule to server.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <View className="flex-1 bg-[#F6F8F9] dark:bg-[#071320]">
      <DoctorTopNav currentTab="schedule" />

      {loading ? (
        <View className="flex-1 items-center justify-center">
          <ActivityIndicator size="large" color="#006D77" />
        </View>
      ) : (
        <ScrollView
          contentContainerStyle={{
            padding: 20,
            paddingBottom: Math.max(insets.bottom + 110, 125),
            gap: 16,
          }}
          showsVerticalScrollIndicator={false}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => {
                setRefreshing(true);
                fetchScheduleData();
              }}
              colors={['#006D77']}
            />
          }
        >
          {/* 1. Accepting Bookings Toggle */}
          <MotionView delay={30}>
            <Card className="p-4 bg-white dark:bg-[#0B1F33] border border-[#E2E8F0] dark:border-[#163656] flex-row items-center justify-between">
              <View className="flex-row items-center gap-2.5 flex-1 pr-2">
                <View
                  className={`h-10 w-10 rounded-2xl items-center justify-center ${
                    !schedule.vacationMode ? 'bg-emerald-500/15' : 'bg-amber-500/15'
                  }`}
                >
                  <View
                    className={`h-3 w-3 rounded-full ${
                      !schedule.vacationMode ? 'bg-emerald-500' : 'bg-amber-500'
                    }`}
                  />
                </View>
                <View className="flex-1">
                  <Text className="font-inter-bold text-sm text-[#0B1F33] dark:text-white">
                    {!schedule.vacationMode ? 'Accepting Patient Bookings' : 'Vacation Mode Active'}
                  </Text>
                  <Text className="font-inter text-[11px] text-slate-500 dark:text-slate-400">
                    {!schedule.vacationMode
                      ? 'Patients see your open dates & slots live'
                      : 'All public booking slots are temporarily hidden'}
                  </Text>
                </View>
              </View>
              <Switch
                value={!schedule.vacationMode}
                onValueChange={(accepting) =>
                  setSchedule((prev) => ({ ...prev, vacationMode: !accepting }))
                }
                trackColor={{ false: '#94A3B8', true: '#006D77' }}
                thumbColor="#FFFFFF"
              />
            </Card>
          </MotionView>

          {/* 2. Consultation Modes */}
          <MotionView delay={50}>
            <Text className="font-inter-bold text-xs text-[#0B1F33] dark:text-white uppercase tracking-wider mb-2">
              Consultation Modes
            </Text>
            <View className="flex-row gap-2.5">
              {[
                { id: 'VIDEO', label: 'HD Video Consult', icon: Video },
                { id: 'IN_PERSON', label: 'Clinic Visit', icon: Building2 },
              ].map((m) => {
                const active = consultationModes.includes(m.id);
                const Icon = m.icon;
                return (
                  <TouchableOpacity
                    key={m.id}
                    onPress={() => handleToggleMode(m.id as 'VIDEO' | 'IN_PERSON')}
                    className={`flex-1 p-3.5 rounded-2xl border ${
                      active
                        ? 'bg-[#EAF4F5] dark:bg-[#112A44] border-[#006D77] dark:border-[#83C5BE]'
                        : 'bg-white dark:bg-[#0B1F33] border-[#E2E8F0] dark:border-[#163656]'
                    }`}
                  >
                    <View className="flex-row items-center justify-between mb-1">
                      <Icon size={17} color={active ? '#006D77' : '#94A3B8'} />
                      {active && <CheckCircle2 size={15} color="#006D77" />}
                    </View>
                    <Text className="font-inter-bold text-xs text-[#0B1F33] dark:text-white">
                      {m.label}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          </MotionView>

          {/* 3. Slot Duration & Buffer Between Patients */}
          <MotionView delay={70} className="space-y-3">
            <View>
              <Text className="font-inter-bold text-xs text-[#0B1F33] dark:text-white uppercase tracking-wider mb-2">
                Slot Duration
              </Text>
              <View className="flex-row gap-2">
                {[15, 20, 30, 45].map((mins) => {
                  const active = schedule.slotDurationMinutes === mins;
                  return (
                    <TouchableOpacity
                      key={mins}
                      onPress={() => setSchedule((p) => ({ ...p, slotDurationMinutes: mins }))}
                      className={`flex-1 py-2.5 rounded-xl items-center border ${
                        active
                          ? 'bg-[#006D77] border-[#006D77]'
                          : 'bg-white dark:bg-[#0B1F33] border-[#E2E8F0] dark:border-[#163656]'
                      }`}
                    >
                      <Text
                        className={`font-inter-bold text-xs ${
                          active ? 'text-white' : 'text-[#0B1F33] dark:text-white'
                        }`}
                      >
                        {mins}m
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            </View>

            <View>
              <Text className="font-inter-bold text-xs text-[#0B1F33] dark:text-white uppercase tracking-wider mb-2">
                Buffer Time Between Visits
              </Text>
              <View className="flex-row gap-2">
                {[0, 5, 10, 15].map((buf) => {
                  const active = schedule.bufferMinutes === buf;
                  return (
                    <TouchableOpacity
                      key={buf}
                      onPress={() => setSchedule((p) => ({ ...p, bufferMinutes: buf }))}
                      className={`flex-1 py-2 rounded-xl items-center border ${
                        active
                          ? 'bg-[#006D77] border-[#006D77]'
                          : 'bg-white dark:bg-[#0B1F33] border-[#E2E8F0] dark:border-[#163656]'
                      }`}
                    >
                      <Text
                        className={`font-inter-bold text-xs ${
                          active ? 'text-white' : 'text-[#0B1F33] dark:text-white'
                        }`}
                      >
                        {buf === 0 ? 'None' : `+${buf}m`}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            </View>
          </MotionView>

          {/* 4. Weekly Operating Schedule */}
          <MotionView delay={90} className="space-y-3">
            <View className="flex-row items-center justify-between">
              <Text className="font-inter-bold text-sm text-[#0B1F33] dark:text-white">
                Weekly Shifts (24h Format)
              </Text>
              <TouchableOpacity
                onPress={handleApplyWeekdays}
                className="flex-row items-center gap-1 px-3 py-1 rounded-full bg-[#EAF4F5] dark:bg-[#112A44]"
              >
                <Copy size={12} color="#006D77" />
                <Text className="font-inter-bold text-[10px] text-[#006D77] dark:text-[#83C5BE]">
                  Sync Mon–Fri
                </Text>
              </TouchableOpacity>
            </View>

            {schedule.days.map((item, idx) => (
              <Card
                key={item.key}
                className={`p-3.5 border space-y-2 ${
                  item.active
                    ? 'bg-white dark:bg-[#0B1F33] border-[#E2E8F0] dark:border-[#163656]'
                    : 'bg-[#F8FAFB] dark:bg-[#06101B] border-dashed border-[#CBD5E1] dark:border-[#163656]'
                }`}
              >
                <View className="flex-row items-center justify-between">
                  <Text
                    className={`font-inter-bold text-sm ${
                      item.active ? 'text-[#0B1F33] dark:text-white' : 'text-slate-400'
                    }`}
                  >
                    {item.label}
                  </Text>
                  <View className="flex-row items-center gap-2">
                    <Badge label={item.active ? 'Active' : 'Off'} variant={item.active ? 'success' : 'default'} />
                    <Switch
                      value={item.active}
                      onValueChange={() => toggleDayActive(idx)}
                      trackColor={{ false: '#CBD5E1', true: '#006D77' }}
                      thumbColor="#FFFFFF"
                    />
                  </View>
                </View>

                {item.active && (
                  <View className="space-y-2 pt-1.5 border-t border-[#EDF3F4] dark:border-[#163656]">
                    <View className="flex-row items-center justify-between gap-2">
                      <View className="flex-row items-center gap-1 w-20">
                        <Sun size={12} color="#D97706" />
                        <Text className="font-inter-semibold text-[11px] text-slate-500">Morning</Text>
                      </View>
                      <TextInput
                        value={item.morningStart}
                        onChangeText={(v) =>
                          setSchedule((p) => ({
                            ...p,
                            days: p.days.map((d, i) => (i === idx ? { ...d, morningStart: v } : d)),
                          }))
                        }
                        className="flex-1 text-center py-1 rounded-lg bg-[#F6F8F9] dark:bg-[#112A44] text-xs font-bold text-[#0B1F33] dark:text-white"
                      />
                      <Text className="text-slate-400 text-xs">to</Text>
                      <TextInput
                        value={item.morningEnd}
                        onChangeText={(v) =>
                          setSchedule((p) => ({
                            ...p,
                            days: p.days.map((d, i) => (i === idx ? { ...d, morningEnd: v } : d)),
                          }))
                        }
                        className="flex-1 text-center py-1 rounded-lg bg-[#F6F8F9] dark:bg-[#112A44] text-xs font-bold text-[#0B1F33] dark:text-white"
                      />
                    </View>

                    <View className="flex-row items-center justify-between gap-2">
                      <TouchableOpacity
                        onPress={() => toggleEveningShift(idx)}
                        className="flex-row items-center gap-1 w-20"
                      >
                        <Moon size={12} color={item.eveningEnabled ? '#7C3AED' : '#94A3B8'} />
                        <Text
                          className={`font-inter-semibold text-[11px] ${
                            item.eveningEnabled ? 'text-slate-600 dark:text-slate-300' : 'text-slate-400'
                          }`}
                        >
                          {item.eveningEnabled ? 'Evening' : 'Off (tap)'}
                        </Text>
                      </TouchableOpacity>
                      {item.eveningEnabled ? (
                        <>
                          <TextInput
                            value={item.eveningStart}
                            onChangeText={(v) =>
                              setSchedule((p) => ({
                                ...p,
                                days: p.days.map((d, i) => (i === idx ? { ...d, eveningStart: v } : d)),
                              }))
                            }
                            className="flex-1 text-center py-1 rounded-lg bg-[#F6F8F9] dark:bg-[#112A44] text-xs font-bold text-[#0B1F33] dark:text-white"
                          />
                          <Text className="text-slate-400 text-xs">to</Text>
                          <TextInput
                            value={item.eveningEnd}
                            onChangeText={(v) =>
                              setSchedule((p) => ({
                                ...p,
                                days: p.days.map((d, i) => (i === idx ? { ...d, eveningEnd: v } : d)),
                              }))
                            }
                            className="flex-1 text-center py-1 rounded-lg bg-[#F6F8F9] dark:bg-[#112A44] text-xs font-bold text-[#0B1F33] dark:text-white"
                          />
                        </>
                      ) : (
                        <Text className="flex-1 text-[11px] text-slate-400">Evening shift disabled</Text>
                      )}
                    </View>
                  </View>
                )}
              </Card>
            ))}
          </MotionView>

          {/* 5. Blocked Dates & Custom Specific Date Slots */}
          <MotionView delay={110}>
            <Card className="p-4 border border-[#E2E8F0] dark:border-[#163656] space-y-3">
              <Text className="font-inter-bold text-sm text-[#0B1F33] dark:text-white">
                Blocked Leave Dates &amp; Custom Date Slots
              </Text>

              {/* Blocked Date Input */}
              <View className="flex-row gap-2">
                <TextInput
                  value={newBlockedDate}
                  onChangeText={setNewBlockedDate}
                  placeholder="Block date YYYY-MM-DD"
                  placeholderTextColor="#94A3B8"
                  className="flex-1 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F6F8F9] dark:bg-[#071320] text-xs text-[#0B1F33] dark:text-white"
                />
                <TouchableOpacity
                  onPress={handleAddBlockedDate}
                  className="px-3.5 py-2 rounded-xl bg-rose-600 items-center justify-center"
                >
                  <Text className="font-inter-bold text-xs text-white">Block Day</Text>
                </TouchableOpacity>
              </View>

              {schedule.blockedDates.length > 0 && (
                <View className="flex-row flex-wrap gap-1.5">
                  {schedule.blockedDates.map((d) => (
                    <TouchableOpacity
                      key={d}
                      onPress={() =>
                        setSchedule((p) => ({
                          ...p,
                          blockedDates: p.blockedDates.filter((x) => x !== d),
                        }))
                      }
                      className="flex-row items-center gap-1 px-2.5 py-1 rounded-full bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800"
                    >
                      <Text className="font-inter-semibold text-[11px] text-rose-700 dark:text-rose-300">
                        {d}
                      </Text>
                      <X size={11} color="#E11D48" />
                    </TouchableOpacity>
                  ))}
                </View>
              )}

              {/* Open Custom Date Slot */}
              <View className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-2">
                <Text className="font-inter-semibold text-xs text-slate-500">
                  Publish Extra Custom Slot on Any Date:
                </Text>
                <View className="flex-row gap-2">
                  <TextInput
                    value={customDate}
                    onChangeText={setCustomDate}
                    placeholder="YYYY-MM-DD"
                    placeholderTextColor="#94A3B8"
                    className="flex-1 px-2.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F6F8F9] dark:bg-[#071320] text-xs text-[#0B1F33] dark:text-white"
                  />
                  <TextInput
                    value={customTime}
                    onChangeText={setCustomTime}
                    placeholder="07:30 PM"
                    placeholderTextColor="#94A3B8"
                    className="w-24 px-2.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F6F8F9] dark:bg-[#071320] text-xs text-[#0B1F33] dark:text-white text-center"
                  />
                  <TouchableOpacity
                    onPress={handleAddCustomSlot}
                    className="px-3 py-2 rounded-xl bg-[#006D77] items-center justify-center flex-row gap-1"
                  >
                    <Plus size={14} color="#FFFFFF" />
                    <Text className="font-inter-bold text-xs text-white">Add</Text>
                  </TouchableOpacity>
                </View>
              </View>
            </Card>
          </MotionView>

          <Button
            title={saving ? 'Saving & Publishing...' : 'Save & Publish Schedule'}
            isLoading={saving}
            disabled={saving}
            onPress={handleSaveSchedule}
            icon={ShieldCheck}
          />
        </ScrollView>
      )}
    </View>
  );
}
