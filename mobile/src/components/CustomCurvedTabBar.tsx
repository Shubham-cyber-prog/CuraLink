import React from 'react';
import { View, Text, Pressable, StyleSheet, Platform } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Home, Stethoscope, CalendarCheck, User, Bot } from 'lucide-react-native';
import { useTheme } from '../lib/theme-context';

interface CustomTabBarProps {
  state: any;
  descriptors: any;
  navigation: any;
}

interface TabItemConfig {
  label: string;
  icon: React.ComponentType<{ size: number; color: string; strokeWidth?: number }>;
  isCenter?: boolean;
}

const TAB_CONFIGS: Record<string, TabItemConfig> = {
  index: { label: 'Home', icon: Home },
  doctors: { label: 'Doctors', icon: Stethoscope },
  'symptom-checker': { label: 'AI Health', icon: Bot, isCenter: true },
  appointments: { label: 'Visits', icon: CalendarCheck },
  profile: { label: 'Profile', icon: User },
};

export function CustomCurvedTabBar({ state, descriptors, navigation }: CustomTabBarProps) {
  const insets = useSafeAreaInsets();
  const bottomPadding = Math.max(insets.bottom, 8);
  const { isDark, colors } = useTheme();

  const validRoutes = state.routes.filter((route: any) => {
    const { options } = descriptors[route.key] || {};
    if (options?.href === null) return false;
    return Boolean(TAB_CONFIGS[route.name]);
  });

  return (
    <View
      style={[
        styles.barOuter,
        {
          paddingBottom: bottomPadding,
          backgroundColor: isDark ? '#0B1F33' : '#FFFFFF',
          borderTopColor: isDark ? '#1B3650' : '#E2E9EC',
        },
      ]}
    >
      <View style={styles.tabsRow}>
        {validRoutes.map((route: any) => {
          const isFocused = state.routes[state.index]?.key === route.key;
          const tabConfig = TAB_CONFIGS[route.name];
          if (!tabConfig) return null;

          const onPress = () => {
            const event = navigation.emit({
              type: 'tabPress',
              target: route.key,
              canPreventDefault: true,
            });
            if (!isFocused && !event.defaultPrevented) {
              navigation.navigate(route.name);
            }
          };

          const IconComponent = tabConfig.icon;
          const iconColor = tabConfig.isCenter
            ? '#FFFFFF'
            : isFocused
            ? colors.teal
            : colors.muted;

          return (
            <Pressable
              key={route.key}
              accessibilityRole="button"
              accessibilityLabel={tabConfig.label}
              accessibilityState={{ selected: isFocused }}
              onPress={onPress}
              style={({ pressed }) => [styles.tabItem, { opacity: pressed ? 0.78 : 1 }]}
            >
              {tabConfig.isCenter ? (
                <View
                  style={[
                    styles.centerPillIcon,
                    {
                      backgroundColor: isFocused ? '#00565E' : '#006D77',
                      borderColor: isDark ? '#1B3650' : '#CCE4E7',
                    },
                  ]}
                >
                  <IconComponent size={20} color="#FFFFFF" strokeWidth={2.2} />
                </View>
              ) : (
                <View
                  style={[
                    styles.iconCapsule,
                    isFocused && {
                      backgroundColor: isDark ? 'rgba(131, 197, 190, 0.16)' : 'rgba(0, 109, 119, 0.10)',
                    },
                  ]}
                >
                  <IconComponent size={20} color={iconColor} strokeWidth={isFocused ? 2.4 : 1.8} />
                </View>
              )}

              <Text
                numberOfLines={1}
                style={[
                  styles.tabLabel,
                  {
                    color: isFocused ? colors.teal : colors.muted,
                    fontWeight: isFocused ? '700' : '600',
                  },
                ]}
              >
                {tabConfig.label}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  barOuter: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    borderTopWidth: 1,
    paddingTop: 8,
    elevation: 14,
    shadowColor: '#0B1F33',
    shadowOffset: { width: 0, height: -4 },
    shadowOpacity: 0.08,
    shadowRadius: 12,
  },
  tabsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-around',
    paddingHorizontal: 6,
  },
  tabItem: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
    paddingVertical: 2,
  },
  iconCapsule: {
    height: 32,
    minWidth: 44,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 16,
  },
  centerPillIcon: {
    height: 36,
    width: 48,
    borderRadius: 18,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tabLabel: {
    fontSize: 11,
    fontFamily: Platform.OS === 'ios' ? 'Inter_600SemiBold' : undefined,
  },
});
