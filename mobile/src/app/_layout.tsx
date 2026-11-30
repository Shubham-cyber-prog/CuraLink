import '../global.css';
import { useEffect } from 'react';
import { View } from 'react-native';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import * as SplashScreen from 'expo-splash-screen';
import {
  useFonts,
  Inter_400Regular,
  Inter_500Medium,
  Inter_600SemiBold,
  Inter_700Bold,
} from '@expo-google-fonts/inter';
import { LogBox } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { AuthProvider } from '../lib/auth-context';
import { ThemeProvider, useTheme } from '../lib/theme-context';
import { LocationProvider } from '../lib/location-context';
import { NetworkAlertBanner } from '../components/NetworkAlertBanner';

LogBox.ignoreLogs([
  'Cannot connect to Expo CLI',
  'Inter failed to load',
  'Splashscreen.setOptions',
]);

try {
  void SplashScreen.preventAutoHideAsync();
} catch {
  // Ignore in unsupported environments
}

function MainLayoutContent() {
  const { isDark } = useTheme();

  return (
    <View style={{ flex: 1, backgroundColor: isDark ? '#06101B' : '#F6F8F9' }}>
      <AuthProvider>
        <StatusBar style={isDark ? 'light' : 'dark'} />
        <NetworkAlertBanner />
        <Stack
          screenOptions={{
            headerShown: false,
            animation: 'none',
          }}
        >
          <Stack.Screen name="index" />
          <Stack.Screen name="(auth)" />
          <Stack.Screen name="(tabs)" />
          <Stack.Screen name="(doctor-tabs)" />
          <Stack.Screen name="(admin-tabs)" />
          <Stack.Screen name="symptom-checker" />
          <Stack.Screen name="doctor-booking" />
          <Stack.Screen name="chat" />
          <Stack.Screen name="lab-tests" />
          <Stack.Screen name="vitals" />
          <Stack.Screen name="consultation/[id]" />
          <Stack.Screen name="auth/callback" />
          <Stack.Screen name="oauthredirect" />
        </Stack>
      </AuthProvider>
    </View>
  );
}

export default function RootLayout() {
  const [fontsLoaded, fontError] = useFonts({
    Inter_400Regular,
    Inter_500Medium,
    Inter_600SemiBold,
    Inter_700Bold,
  });

  const fontsReady = fontsLoaded || Boolean(fontError);

  useEffect(() => {
    if (fontsReady) {
      void SplashScreen.hideAsync().catch(() => null);
    }
  }, [fontsReady]);

  if (!fontsReady) {
    return null;
  }

  return (
    <SafeAreaProvider>
      <ThemeProvider>
        <LocationProvider>
          <MainLayoutContent />
        </LocationProvider>
      </ThemeProvider>
    </SafeAreaProvider>
  );
}
