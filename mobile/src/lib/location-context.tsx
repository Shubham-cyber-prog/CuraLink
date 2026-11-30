import React, { createContext, useContext, useEffect, useState, useCallback } from 'react';
import { Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import { requireOptionalNativeModule } from 'expo';

export interface UserLocation {
  area: string;         // e.g. "Sector 14", "Model Town", "Indiranagar"
  city: string;         // e.g. "Gurugram", "Hisar", "Bengaluru"
  state: string;        // e.g. "Haryana", "Karnataka"
  pincode?: string;
  fullAddress: string;  // e.g. "Sector 14, Gurugram, Haryana 122001"
  latitude?: number;
  longitude?: number;
  accuracyMeters?: number;
  isAllIndia?: boolean;
  source?: 'gps' | 'search' | 'city' | 'network';
}

interface LocationContextValue {
  location: UserLocation;
  recentLocations: UserLocation[];
  approxCitySuggestion: UserLocation | null;
  isDetecting: boolean;
  locationError: string | null;
  setLocation: (loc: UserLocation) => Promise<void>;
  setAllIndiaMode: () => Promise<void>;
  detectCurrentLocation: () => Promise<UserLocation | null>;
  searchLocations: (query: string) => Promise<UserLocation[]>;
  clearError: () => void;
}

const LOCATION_STORE_KEY = 'curalink_user_real_location_v1';
const RECENT_STORE_KEY = 'curalink_recent_locations_v1';

export const DEFAULT_LOCATION: UserLocation = {
  area: 'All India',
  city: 'All India',
  state: 'India',
  fullAddress: 'All India • 24×7 Video & Clinic Visits',
  isAllIndia: true,
  source: 'city',
};

type ExpoLocationModule = typeof import('expo-location');
let cachedExpoLocation: ExpoLocationModule | null | undefined;

function getSafeLocationModule(): ExpoLocationModule | null {
  if (cachedExpoLocation !== undefined) return cachedExpoLocation;
  try {
    const nativeMod = requireOptionalNativeModule('ExpoLocation');
    if (!nativeMod) {
      cachedExpoLocation = null;
      return null;
    }
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const mod = require('expo-location') as ExpoLocationModule;
    if (mod && typeof mod.getCurrentPositionAsync === 'function') {
      cachedExpoLocation = mod;
      return mod;
    }
    cachedExpoLocation = null;
    return null;
  } catch {
    cachedExpoLocation = null;
    return null;
  }
}

async function reverseGeocodeViaNominatim(
  lat: number,
  lon: number,
  accuracyMeters?: number
): Promise<UserLocation | null> {
  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 5000);
    const res = await fetch(
      `https://nominatim.openstreetmap.org/reverse?format=json&lat=${lat}&lon=${lon}&zoom=18&addressdetails=1`,
      {
        headers: {
          'Accept-Language': 'en',
          'User-Agent': 'CuraLinkMobileApp/1.0',
        },
        signal: controller.signal,
      }
    );
    clearTimeout(timeout);
    if (!res.ok) return null;
    const data = await res.json();
    const addr = data?.address || {};

    const city =
      addr.city ||
      addr.town ||
      addr.municipality ||
      addr.city_district ||
      addr.state_district ||
      addr.county ||
      addr.village ||
      'India';

    const area =
      addr.neighbourhood ||
      addr.suburb ||
      addr.quarter ||
      addr.residential ||
      addr.hamlet ||
      addr.village ||
      addr.road ||
      city;

    const state = addr.state || 'India';
    const pincode = addr.postcode || undefined;
    const parts = [area !== city ? area : null, city, state, pincode].filter(Boolean);

    return {
      area,
      city,
      state,
      pincode,
      fullAddress: parts.join(', ') || `${city}, ${state}`,
      latitude: lat,
      longitude: lon,
      accuracyMeters,
      isAllIndia: false,
      source: 'gps',
    };
  } catch {
    return null;
  }
}

async function getBrowserHighAccuracyGps(): Promise<{ lat: number; lon: number; acc?: number } | null> {
  if (Platform.OS !== 'web' || typeof navigator === 'undefined' || !navigator.geolocation) {
    return null;
  }
  return new Promise((resolve) => {
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        resolve({
          lat: pos.coords.latitude,
          lon: pos.coords.longitude,
          acc: pos.coords.accuracy ?? undefined,
        });
      },
      () => resolve(null),
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 }
    );
  });
}

async function detectLocationViaNetwork(): Promise<UserLocation | null> {
  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 4000);
    const ipRes = await fetch('https://ipwho.is/', { signal: controller.signal });
    clearTimeout(timeout);
    if (ipRes.ok) {
      const ipData = await ipRes.json();
      if (ipData?.city) {
        return {
          area: ipData.city,
          city: ipData.city,
          state: ipData.region || 'India',
          pincode: ipData.postal || undefined,
          fullAddress: [ipData.city, ipData.region, ipData.postal].filter(Boolean).join(', '),
          latitude: ipData.latitude,
          longitude: ipData.longitude,
          isAllIndia: false,
          source: 'network',
        };
      }
    }
  } catch {
    // Continue
  }
  return null;
}

const LocationContext = createContext<LocationContextValue | null>(null);

export function useLocation(): LocationContextValue {
  const ctx = useContext(LocationContext);
  if (!ctx) throw new Error('useLocation must be used within LocationProvider');
  return ctx;
}

export function LocationProvider({ children }: { children: React.ReactNode }) {
  const [location, setLocationState] = useState<UserLocation>(DEFAULT_LOCATION);
  const [recentLocations, setRecentLocations] = useState<UserLocation[]>([]);
  const [approxCitySuggestion, setApproxCitySuggestion] = useState<UserLocation | null>(null);
  const [isDetecting, setIsDetecting] = useState(false);
  const [locationError, setLocationError] = useState<string | null>(null);

  useEffect(() => {
    async function loadSaved() {
      try {
        const [savedRaw, recentRaw] = await Promise.all([
          SecureStore.getItemAsync(LOCATION_STORE_KEY),
          SecureStore.getItemAsync(RECENT_STORE_KEY),
        ]);
        if (savedRaw) {
          const parsed = JSON.parse(savedRaw);
          if (parsed?.city && parsed?.area) setLocationState(parsed);
        }
        if (recentRaw) {
          const parsedRecent = JSON.parse(recentRaw);
          if (Array.isArray(parsedRecent)) setRecentLocations(parsedRecent.slice(0, 5));
        }
      } catch {
        // Ignore storage read error
      }
    }
    loadSaved();
  }, []);

  const persistLocation = useCallback(async (loc: UserLocation) => {
    setLocationState(loc);
    setLocationError(null);
    try {
      await SecureStore.setItemAsync(LOCATION_STORE_KEY, JSON.stringify(loc));
      if (!loc.isAllIndia) {
        setRecentLocations((prev) => {
          const filtered = prev.filter(
            (r) => !(r.area.toLowerCase() === loc.area.toLowerCase() && r.city.toLowerCase() === loc.city.toLowerCase())
          );
          const next = [loc, ...filtered].slice(0, 5);
          SecureStore.setItemAsync(RECENT_STORE_KEY, JSON.stringify(next)).catch(() => null);
          return next;
        });
      }
    } catch {
      // Ignore storage write error
    }
  }, []);

  const setAllIndiaMode = useCallback(async () => {
    await persistLocation(DEFAULT_LOCATION);
  }, [persistLocation]);

  const detectCurrentLocation = useCallback(async (): Promise<UserLocation | null> => {
    setIsDetecting(true);
    setLocationError(null);
    setApproxCitySuggestion(null);

    try {
      let latitude: number | null = null;
      let longitude: number | null = null;
      let accuracyMeters: number | undefined;

      const ExpoLoc = getSafeLocationModule();

      if (ExpoLoc) {
        // 1. Verify if Location Services (GPS) are toggled ON on the device
        let servicesEnabled = true;
        try {
          servicesEnabled = await ExpoLoc.hasServicesEnabledAsync();
        } catch {
          // Continue if unsupported
        }

        if (!servicesEnabled) {
          setLocationError('Device GPS is turned off. Please turn on High Accuracy Location in phone settings.');
          return null;
        }

        // 2. Request / verify foreground permissions
        let { status } = await ExpoLoc.getForegroundPermissionsAsync();
        if (status !== 'granted') {
          const requestRes = await ExpoLoc.requestForegroundPermissionsAsync();
          status = requestRes.status;
        }

        if (status !== 'granted') {
          setLocationError('Location permission was denied. Please grant location access or search your area below.');
          return null;
        }

        // 3. Request HIGH-ACCURACY live GPS position first (never blindly accept stale 2-min cell cache)
        const withTimeout = <T,>(promise: Promise<T>, ms: number): Promise<T | null> =>
          Promise.race([
            promise,
            new Promise<null>((resolve) => setTimeout(() => resolve(null), ms)),
          ]);

        try {
          const bestPos = await withTimeout(
            ExpoLoc.getCurrentPositionAsync({
              accuracy: ExpoLoc.Accuracy.BestForNavigation ?? ExpoLoc.Accuracy.High,
            }),
            11000
          );
          if (bestPos?.coords) {
            latitude = bestPos.coords.latitude;
            longitude = bestPos.coords.longitude;
            accuracyMeters = bestPos.coords.accuracy ?? undefined;
          }
        } catch {
          // Retry with Balanced GPS below
        }

        if (latitude === null || longitude === null) {
          try {
            const balancedPos = await withTimeout(
              ExpoLoc.getCurrentPositionAsync({
                accuracy: ExpoLoc.Accuracy.High,
              }),
              8000
            );
            if (balancedPos?.coords) {
              latitude = balancedPos.coords.latitude;
              longitude = balancedPos.coords.longitude;
              accuracyMeters = balancedPos.coords.accuracy ?? undefined;
            }
          } catch {
            // Fall through to recent fix
          }
        }

        // Fallback to recent fix (< 60s) only if live GPS timed out
        if (latitude === null || longitude === null) {
          try {
            const lastKnown = await ExpoLoc.getLastKnownPositionAsync({ maxAge: 60000 });
            if (lastKnown?.coords) {
              latitude = lastKnown.coords.latitude;
              longitude = lastKnown.coords.longitude;
              accuracyMeters = lastKnown.coords.accuracy ?? undefined;
            }
          } catch {
            // Ignore
          }
        }
      } else if (Platform.OS === 'web') {
        const webGps = await getBrowserHighAccuracyGps();
        if (webGps) {
          latitude = webGps.lat;
          longitude = webGps.lon;
          accuracyMeters = webGps.acc;
        }
      }

      if (latitude !== null && longitude !== null) {
        // 4. Prefer Nominatim high-precision reverse geocoding (zoom=18) for Indian Sectors/Localities + Pincode
        const nominatimResult = await reverseGeocodeViaNominatim(latitude, longitude, accuracyMeters);
        if (nominatimResult) {
          await persistLocation(nominatimResult);
          return nominatimResult;
        }

        // 5. Fallback to Native OS Reverse Geocoding if Nominatim is unreachable
        if (ExpoLoc) {
          try {
            const nativePlaces = await ExpoLoc.reverseGeocodeAsync({ latitude, longitude });
            if (nativePlaces && nativePlaces.length > 0) {
              const p = nativePlaces[0];
              const city = p.city || p.subregion || p.region || 'India';
              const area = p.district || p.street || p.subregion || city;
              const state = p.region || 'India';
              const pincode = p.postalCode || undefined;
              const parts = [area !== city ? area : null, city, state, pincode].filter(Boolean);

              const detected: UserLocation = {
                area,
                city,
                state,
                pincode,
                fullAddress: parts.join(', ') || `${city}, ${state}`,
                latitude,
                longitude,
                accuracyMeters,
                isAllIndia: false,
                source: 'gps',
              };
              await persistLocation(detected);
              return detected;
            }
          } catch {
            // Fall through to coordinates
          }
        }

        const coordLocation: UserLocation = {
          area: 'Exact GPS Pin',
          city: `${latitude.toFixed(4)}, ${longitude.toFixed(4)}`,
          state: 'India',
          fullAddress: `GPS Coordinates: ${latitude.toFixed(4)}, ${longitude.toFixed(4)}`,
          latitude,
          longitude,
          accuracyMeters,
          isAllIndia: false,
          source: 'gps',
        };
        await persistLocation(coordLocation);
        return coordLocation;
      }

      // IMPORTANT: Never overwrite the user's actual location with imprecise telecom ISP IP city!
      // Surface an optional suggestion in the picker modal instead.
      const networkResult = await detectLocationViaNetwork();
      if (networkResult) {
        setApproxCitySuggestion(networkResult);
      }

      setLocationError(
        'Live GPS signal unavailable indoors or timed out. Search your sector/pincode below for exact clinics.'
      );
      return null;
    } catch (err: unknown) {
      const networkResult = await detectLocationViaNetwork();
      if (networkResult) {
        setApproxCitySuggestion(networkResult);
      }

      const msg = err instanceof Error ? err.message : 'Unable to acquire live GPS location.';
      setLocationError(`${msg} Please search your sector or pincode below.`);
      return null;
    } finally {
      setIsDetecting(false);
    }
  }, [persistLocation]);

  const searchLocations = useCallback(async (query: string): Promise<UserLocation[]> => {
    const q = query.trim();
    if (q.length < 2) return [];
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 4000);
      const res = await fetch(
        `https://nominatim.openstreetmap.org/search?format=json&countrycodes=in&addressdetails=1&limit=8&q=${encodeURIComponent(
          q
        )}`,
        {
          headers: {
            'Accept-Language': 'en',
            'User-Agent': 'CuraLinkMobileApp/1.0',
          },
          signal: controller.signal,
        }
      );
      clearTimeout(timeout);
      if (!res.ok) return [];
      const rows = await res.json();
      if (!Array.isArray(rows)) return [];

      return rows.map((row: any) => {
        const addr = row.address || {};
        const city =
          addr.city ||
          addr.town ||
          addr.city_district ||
          addr.state_district ||
          addr.county ||
          addr.village ||
          row.name ||
          'India';
        const area =
          addr.neighbourhood ||
          addr.suburb ||
          addr.quarter ||
          addr.road ||
          row.name ||
          city;
        const state = addr.state || 'India';
        const pincode = addr.postcode || undefined;
        const parts = [area !== city ? area : null, city, state, pincode].filter(Boolean);

        return {
          area,
          city,
          state,
          pincode,
          fullAddress: parts.join(', ') || row.display_name,
          latitude: row.lat ? parseFloat(row.lat) : undefined,
          longitude: row.lon ? parseFloat(row.lon) : undefined,
          isAllIndia: false,
          source: 'search',
        } as UserLocation;
      });
    } catch {
      return [];
    }
  }, []);

  return (
    <LocationContext.Provider
      value={{
        location,
        recentLocations,
        approxCitySuggestion,
        isDetecting,
        locationError,
        setLocation: persistLocation,
        setAllIndiaMode,
        detectCurrentLocation,
        searchLocations,
        clearError: () => setLocationError(null),
      }}
    >
      {children}
    </LocationContext.Provider>
  );
}
