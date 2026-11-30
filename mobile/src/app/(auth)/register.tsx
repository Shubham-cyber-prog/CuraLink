import React, { useState } from 'react';
import { View, Text, TouchableOpacity, KeyboardAvoidingView, Platform, ScrollView } from 'react-native';
import { useRouter } from 'expo-router';
import { UserCircle, Stethoscope, ArrowLeft, Mail, Lock, User, ShieldCheck, CheckCircle2, Sparkles } from 'lucide-react-native';
import { Button } from '../../components/Button';
import { Input } from '../../components/Input';
import { MotionView, MotionPressable } from '../../components/Motion';
import { PasswordStrength } from '../../components/PasswordStrength';
import { GoogleAuthButton } from '../../components/GoogleAuthButton';
import { TurnstileWidget } from '../../components/TurnstileWidget';
import { useAuth } from '../../lib/auth-context';
import { useTheme } from '../../lib/theme-context';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { CuraLinkLogo } from '../../components/CuraLinkLogo';

export default function RegisterScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { isDark } = useTheme();
  const { register } = useAuth();

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState<'PATIENT' | 'DOCTOR'>('PATIENT');
  const [turnstileToken, setTurnstileToken] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState('');
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  const validate = (): boolean => {
    const errors: Record<string, string> = {};
    if (!name.trim() || name.trim().length < 2) errors.name = 'Enter your full name (min 2 chars)';
    if (!email.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) errors.email = 'Enter a valid email address';
    if (!password || password.length < 8 || !/[a-zA-Z]/.test(password) || !/[0-9]/.test(password)) {
      errors.password = 'At least 8 characters with 1 letter and 1 number';
    }
    setFieldErrors(errors);
    return Object.keys(errors).length === 0;
  };

  const handleRegister = async () => {
    setError('');
    if (!validate()) return;
    if (!__DEV__ && !turnstileToken) {
      setError('Please complete the security check to continue');
      return;
    }

    setIsLoading(true);
    try {
      await register(name.trim(), email.trim().toLowerCase(), password, role, turnstileToken || undefined);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Registration failed. Please try again.');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <View style={{ flex: 1, backgroundColor: isDark ? '#06101B' : '#F6F8F9' }}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        style={{ flex: 1 }}
      >
        <ScrollView
          contentContainerStyle={{
            flexGrow: 1,
            paddingHorizontal: 20,
            paddingTop: Math.max(insets.top + 12, 20),
            paddingBottom: Math.max(insets.bottom + 28, 40),
          }}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
        >
          {/* Top Bar with Back Button, Logo & NMC Pill */}
          <View className="flex-row items-center justify-between gap-2 mb-5">
            <View className="flex-row items-center gap-2.5 flex-shrink">
              <TouchableOpacity
                onPress={() => {
                  if (router.canGoBack()) {
                    router.back();
                  } else {
                    router.replace('/');
                  }
                }}
                activeOpacity={0.7}
                className="h-10 w-10 items-center justify-center rounded-2xl bg-white dark:bg-[#0B1F33] border border-[#E6ECEF] dark:border-[#1B3650] shrink-0"
              >
                <ArrowLeft size={18} color={isDark ? '#FFFFFF' : '#0B1F33'} />
              </TouchableOpacity>

              <CuraLinkLogo size="sm" />
            </View>

            {/* Verification Pill Badge */}
            <View className="flex-row items-center gap-1.5 px-2.5 py-1.5 rounded-full bg-[#EAF4F5] dark:bg-[#112942] border border-[#006D77]/20 dark:border-[#83C5BE]/30 shrink-0">
              <View className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
              <Text className="font-inter-semibold text-[11px] text-[#006D77] dark:text-[#83C5BE]">
                NMC Verified
              </Text>
            </View>
          </View>

          {/* Segmented Tab Switcher (Sign In / Register) */}
          <MotionView>
            <View className="mb-5 flex-row p-1.5 rounded-2xl bg-[#EAF0F3] dark:bg-[#0B1F33] border border-[#DDE5E9] dark:border-[#1B3650]">
              <TouchableOpacity
                onPress={() => router.replace('/(auth)/login')}
                activeOpacity={0.7}
                className="flex-1 rounded-xl py-2.5 items-center justify-center"
              >
                <Text className="font-inter-semibold text-[13px] text-slate-500 dark:text-slate-400">
                  Sign In
                </Text>
              </TouchableOpacity>
              <View className="flex-1 rounded-xl bg-white dark:bg-[#112942] py-2.5 items-center justify-center">
                <Text className="font-inter-bold text-[13px] text-[#006D77] dark:text-[#83C5BE]">
                  Create Account
                </Text>
              </View>
            </View>
          </MotionView>

          {/* Registration Card */}
          <MotionView>
            <View className="rounded-3xl border border-[#E6ECEF] dark:border-[#1B3650] bg-white dark:bg-[#0B1F33] p-5 shadow-sm shadow-slate-100 dark:shadow-none">
              <View className="mb-5">
                <View className="flex-row items-center gap-1.5 mb-1.5">
                  <Sparkles size={14} color={isDark ? '#83C5BE' : '#006D77'} />
                  <Text className="font-inter-semibold text-[11px] uppercase tracking-wider text-[#006D77] dark:text-[#83C5BE]">
                    Join CuraLink Network
                  </Text>
                </View>
                <Text className="font-inter-bold text-2xl leading-8 text-[#0B1F33] dark:text-white">
                  Create Your Account
                </Text>
                <Text className="mt-1.5 font-inter text-[13px] leading-5 text-slate-500 dark:text-slate-400">
                  Select your profile type to access healthcare consultations & digital records
                </Text>
              </View>

              {error ? (
                <View className="mb-4 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 p-3">
                  <Text className="font-inter text-xs leading-5 text-rose-600 dark:text-rose-300">{error}</Text>
                </View>
              ) : null}

              {/* Role Cards Picker */}
              <View className="mb-5 flex-row gap-3">
                {[
                  {
                    id: 'PATIENT',
                    label: 'Patient',
                    subtitle: 'Consultations & Vault',
                    icon: UserCircle,
                  },
                  {
                    id: 'DOCTOR',
                    label: 'Doctor / Clinic',
                    subtitle: 'Appointments & Practice',
                    icon: Stethoscope,
                  },
                ].map((r) => {
                  const active = role === r.id;
                  const Icon = r.icon;
                  return (
                    <View key={r.id} className="flex-1">
                      <MotionPressable
                        onPress={() => setRole(r.id as any)}
                        className={`rounded-2xl border p-3.5 ${
                          active
                            ? 'border-[#006D77] bg-[#EAF4F5] dark:bg-[#112942] dark:border-[#83C5BE]'
                            : 'border-[#E6ECEF] dark:border-[#1B3650] bg-[#F8FAFB] dark:bg-[#06101B]'
                        }`}
                      >
                        <View className="flex-row items-center justify-between mb-2.5">
                          <View
                            className={`h-9 w-9 items-center justify-center rounded-xl ${
                              active
                                ? 'bg-[#006D77] dark:bg-[#83C5BE]'
                                : 'bg-[#E2E8F0] dark:bg-[#1E293B]'
                            }`}
                          >
                            <Icon
                              size={19}
                              color={active ? (isDark ? '#06101B' : '#FFFFFF') : '#64748B'}
                            />
                          </View>
                          {active && (
                            <CheckCircle2
                              size={16}
                              color={isDark ? '#83C5BE' : '#006D77'}
                            />
                          )}
                        </View>
                        <Text
                          className={`font-inter-bold text-sm leading-5 ${
                            active
                              ? 'text-[#006D77] dark:text-[#83C5BE]'
                              : 'text-[#0B1F33] dark:text-white'
                          }`}
                        >
                          {r.label}
                        </Text>
                        <Text className="mt-1 font-inter text-[11px] leading-4 text-slate-500 dark:text-slate-400">
                          {r.subtitle}
                        </Text>
                      </MotionPressable>
                    </View>
                  );
                })}
              </View>

              <Input
                label="Full Name"
                placeholder="Subham Nayak"
                autoCapitalize="words"
                value={name}
                onChangeText={(t) => {
                  setName(t);
                  setFieldErrors((p) => ({ ...p, name: '' }));
                }}
                error={fieldErrors.name}
                leftIcon={<User size={16} color={isDark ? '#83C5BE' : '#006D77'} />}
              />

              <Input
                label="Email Address"
                placeholder="name@example.com"
                keyboardType="email-address"
                autoCapitalize="none"
                value={email}
                onChangeText={(t) => {
                  setEmail(t);
                  setFieldErrors((p) => ({ ...p, email: '' }));
                }}
                error={fieldErrors.email}
                leftIcon={<Mail size={16} color={isDark ? '#83C5BE' : '#006D77'} />}
              />

              <View className="mb-2">
                <Input
                  label="Password"
                  placeholder="Min 8 chars (letters & numbers)"
                  isPassword
                  value={password}
                  onChangeText={(t) => {
                    setPassword(t);
                    setFieldErrors((p) => ({ ...p, password: '' }));
                  }}
                  error={fieldErrors.password}
                  leftIcon={<Lock size={16} color={isDark ? '#83C5BE' : '#006D77'} />}
                />
                <PasswordStrength password={password} />
              </View>

              {!__DEV__ && (
                <TurnstileWidget
                  onVerify={(token) => {
                    setTurnstileToken(token);
                    setError('');
                  }}
                  onExpire={() => setTurnstileToken(null)}
                  onError={() => setTurnstileToken(null)}
                />
              )}

              <View className="mt-3">
                <Button
                  title={isLoading ? 'Creating account...' : 'Create Account'}
                  onPress={handleRegister}
                  isLoading={isLoading}
                  disabled={isLoading || (!__DEV__ && !turnstileToken)}
                  className="w-full"
                />
              </View>

              <View className="my-4 flex-row items-center gap-3">
                <View className="flex-1 h-px bg-[#E6ECEF] dark:bg-[#1B3650]" />
                <Text className="font-inter-medium text-[11px] text-slate-400">OR</Text>
                <View className="flex-1 h-px bg-[#E6ECEF] dark:bg-[#1B3650]" />
              </View>

              <GoogleAuthButton label="Sign up with Google" role={role} onError={(msg) => setError(msg)} />
            </View>
          </MotionView>

          {/* Bottom Switch Link & Trust Footer */}
          <MotionView delay={90}>
            <View className="mt-4 flex-row justify-center items-center">
              <Text className="font-inter text-sm text-slate-500 dark:text-slate-400">Already have an account? </Text>
              <TouchableOpacity onPress={() => router.replace('/(auth)/login')}>
                <Text className="font-inter-bold text-sm text-[#006D77] dark:text-[#83C5BE]">Sign In</Text>
              </TouchableOpacity>
            </View>

            <View className="mt-5 flex-row items-center justify-center gap-1.5">
              <ShieldCheck size={14} color="#94A3B8" />
              <Text className="font-inter text-[11px] text-slate-400 dark:text-slate-500">
                Encrypted end-to-end · HIPAA & ABDM Compliant
              </Text>
            </View>
          </MotionView>
        </ScrollView>
      </KeyboardAvoidingView>
    </View>
  );
}
