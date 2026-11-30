import React from 'react';
import { View, Text, Pressable, StyleSheet, Platform } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { BarChart3, ShieldCheck, Users, Sliders } from 'lucide-react-native';
import { useTheme } from '../lib/theme-context';

interface AdminTabBarProps {
  state: any;
  descriptors: any;
  navigation: any;
}

interface TabItemConfig {
  label: string;
  icon: React.ComponentType<{ size: number; color: string; strokeWidth?: number }>;
}

const ADMIN_TAB_CONFIGS: Record<string, TabItemConfig> = {
  index: { label: 'Overview', icon: BarChart3 },
  doctors: { label: 'Verify Docs', icon: ShieldCheck },
  users: { label: 'Users', icon: Users },
  profile: { label: 'Admin', icon: Sliders },
};

export function AdminTabBar({ state, descriptors, navigation }: AdminTabBarProps) {
  const insets = useSafeAreaInsets();
  const bottomPadding = Math.max(insets.bottom, 8);
  const { isDark } = useTheme();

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
        {state.routes.map((route: any, index: number) => {
          const { options } = descriptors[route.key];
          if (options?.href === null) return null;

          const isFocused = state.index === index;
          const tabConfig = ADMIN_TAB_CONFIGS[route.name] || {
            label: options.title || route.name,
            icon: BarChart3,
          };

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
          const activeColor = isDark ? '#F59E0B' : '#D97706';
          const inactiveColor = isDark ? '#94A3B8' : '#64748B';

          return (
            <Pressable
              key={route.key}
              onPress={onPress}
              accessibilityRole="button"
              accessibilityState={{ selected: isFocused }}
              style={({ pressed }) => [styles.tabItem, { opacity: pressed ? 0.78 : 1 }]}
            >
              <View
                style={[
                  styles.iconWrapper,
                  isFocused && {
                    backgroundColor: isDark ? 'rgba(245, 158, 11, 0.16)' : 'rgba(254, 243, 199, 0.9)',
                  },
                ]}
              >
                <IconComponent
                  size={20}
                  color={isFocused ? activeColor : inactiveColor}
                  strokeWidth={isFocused ? 2.4 : 1.8}
                />
              </View>
              <Text
                numberOfLines={1}
                style={[
                  styles.tabLabel,
                  {
                    color: isFocused ? activeColor : inactiveColor,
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
    shadowColor: '#000',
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
  iconWrapper: {
    height: 32,
    minWidth: 44,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tabLabel: {
    fontSize: 11,
    fontFamily: Platform.OS === 'ios' ? 'Inter_600SemiBold' : undefined,
  },
});
