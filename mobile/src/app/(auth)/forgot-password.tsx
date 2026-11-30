import React, { useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, Text, TouchableOpacity, View } from 'react-native';
import { useRouter } from 'expo-router';
import { ArrowLeft, KeyRound } from 'lucide-react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Button } from '../../components/Button';
import { Input } from '../../components/Input';
import { TurnstileWidget } from '../../components/TurnstileWidget';
import { api } from '../../lib/api';
import { useTheme } from '../../lib/theme-context';

export default function ForgotPasswordScreen() {
  const router = useRouter();
  const { isDark } = useTheme();
  const [email, setEmail] = useState('');
  const [emailError, setEmailError] = useState('');
  const [turnstileToken, setTurnstileToken] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [isSent, setIsSent] = useState(false);

  const handleSubmit = async () => {
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      setEmailError('Enter a valid email address.');
      return;
    }
    if (!__DEV__ && !turnstileToken) {
      setEmailError('Please complete the bot security check to continue.');
      return;
    }
    setEmailError('');
    setIsLoading(true);
    try {
      await api.post('/auth/forgot-password', {
        email: email.trim().toLowerCase(),
        turnstileToken: turnstileToken || undefined,
      });
      setIsSent(true);
    } catch (err: any) {
      setEmailError(err.message || 'Unable to send reset instructions. Please try again.');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <SafeAreaView className="flex-1 bg-[#F6F8F9] dark:bg-[#06101B]" edges={['top', 'bottom']}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} className="flex-1">
        <ScrollView contentContainerStyle={{ flexGrow: 1, paddingHorizontal: 20, paddingVertical: 20 }} keyboardShouldPersistTaps="handled">
          <TouchableOpacity
            onPress={() => (router.canGoBack() ? router.back() : router.replace('/(auth)/login'))}
            activeOpacity={0.7}
            className="mb-6 h-10 w-10 items-center justify-center rounded-2xl bg-white dark:bg-[#0B1F33] border border-[#E6ECEF] dark:border-[#1B3650]"
          >
            <ArrowLeft size={18} color={isDark ? '#FFFFFF' : '#0B1F33'} />
          </TouchableOpacity>

          <View className="rounded-3xl border border-[#E6ECEF] dark:border-[#1B3650] bg-white dark:bg-[#0B1F33] p-6 shadow-sm shadow-slate-200 dark:shadow-none">
            <View className="mb-5 h-12 w-12 items-center justify-center rounded-2xl bg-[#EAF4F5] dark:bg-[#112942]">
              <KeyRound color={isDark ? '#83C5BE' : '#006D77'} size={22} />
            </View>
            <Text className="font-inter-bold text-2xl leading-8 text-[#0B1F33] dark:text-white">Reset your password</Text>
            <Text className="mt-2 font-inter text-sm leading-5 text-slate-500 dark:text-slate-400">
              Enter the email linked to your account and we&apos;ll send reset instructions.
            </Text>
            {isSent ? (
              <Text className="my-6 rounded-xl bg-teal-50 p-4 font-inter text-sm leading-5 text-teal-800">
                If an account exists for this address, reset instructions are on their way.
              </Text>
            ) : (
              <View className="mt-6">
                <Input
                  autoCapitalize="none"
                  keyboardType="email-address"
                  label="Email address"
                  onChangeText={(value) => {
                    setEmail(value);
                    setEmailError('');
                  }}
                  placeholder="name@example.com"
                  value={email}
                  error={emailError}
                />

                {/* Cloudflare Turnstile Bot Protection (hidden in dev) */}
                {!__DEV__ && (
                  <TurnstileWidget
                    onVerify={(token) => {
                      setTurnstileToken(token);
                      setEmailError('');
                    }}
                    onExpire={() => setTurnstileToken(null)}
                    onError={() => setTurnstileToken(null)}
                  />
                )}
              </View>
            )}
            <View className="mt-4">
              <Button
                title={isSent ? 'Back to sign in' : isLoading ? 'Sending link...' : 'Send reset link'}
                onPress={isSent ? () => router.back() : handleSubmit}
                disabled={!isSent && (isLoading || (!__DEV__ && !turnstileToken))}
                isLoading={isLoading}
              />
            </View>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
