import React from 'react';
import { View, Text, Pressable, StyleSheet, Platform } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { LayoutDashboard, Users, CalendarCheck, Calendar, Stethoscope, IndianRupee } from 'lucide-react-native';
import { useTheme } from '../lib/theme-context';

interface DoctorTabBarProps {
  state: any;
  descriptors: any;
  navigation: any;
}

interface TabItemConfig {
  label: string;
  icon: React.ComponentType<{ size: number; color: string; strokeWidth?: number }>;
}

const DOCTOR_TAB_CONFIGS: Record<string, TabItemConfig> = {
  index: { label: 'Home', icon: LayoutDashboard },
  appointments: { label: 'Visits', icon: CalendarCheck },
  earnings: { label: 'Earnings', icon: IndianRupee },
  schedule: { label: 'Schedule', icon: Calendar },
  patients: { label: 'Patients', icon: Users },
  profile: { label: 'Practice', icon: Stethoscope },
};

export function DoctorTabBar({ state, descriptors, navigation }: DoctorTabBarProps) {
  const insets = useSafeAreaInsets();
  const bottomPadding = Math.max(insets.bottom, 8);
  const { isDark, colors } = useTheme();

  const validRoutes = state.routes.filter((route: any) => {
    const { options } = descriptors[route.key] || {};
    if (options?.href === null) return false;
    return Boolean(DOCTOR_TAB_CONFIGS[route.name]);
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
          const tabConfig = DOCTOR_TAB_CONFIGS[route.name];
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
          const iconColor = isFocused ? colors.teal : colors.muted;

          return (
            <Pressable
              key={route.key}
              accessibilityRole="button"
              accessibilityLabel={tabConfig.label}
              accessibilityState={{ selected: isFocused }}
              onPress={onPress}
              style={({ pressed }) => [styles.tabItem, { opacity: pressed ? 0.78 : 1 }]}
            >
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
    height: 30,
    minWidth: 40,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 15,
  },
  tabLabel: {
    fontSize: 10.5,
    fontFamily: Platform.OS === 'ios' ? 'Inter_600SemiBold' : undefined,
  },
});
