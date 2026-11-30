import React from 'react';
import { Pressable, Text, ActivityIndicator, View } from 'react-native';
import type { PressableProps } from 'react-native';
import { LucideIcon } from 'lucide-react-native';
import { useTheme } from '../lib/theme-context';

interface ButtonProps extends PressableProps {
  title: string;
  variant?: 'primary' | 'secondary' | 'outline' | 'ghost' | 'danger';
  size?: 'sm' | 'md' | 'lg';
  isLoading?: boolean;
  icon?: LucideIcon;
  iconPosition?: 'left' | 'right';
  className?: string;
}

export function Button({
  title,
  variant = 'primary',
  size = 'md',
  isLoading = false,
  icon: Icon,
  iconPosition = 'left',
  className = '',
  disabled,
  style,
  ...props
}: ButtonProps) {
  const { isDark } = useTheme();
  const isPrimary = variant === 'primary';
  const isDanger = variant === 'danger';

  const sizeStyles = {
    sm: 'px-4 py-3',
    md: 'px-5 py-3.5',
    lg: 'px-6 py-4',
  };

  const variantStyles = {
    primary: 'bg-[#006D77]',
    secondary: isDark ? 'bg-[#112942] border border-[#1B3650]' : 'bg-[#EAF4F5] border border-[#C7E3E5]',
    outline: isDark ? 'bg-transparent border border-[#83C5BE]/70' : 'bg-transparent border border-[#006D77]',
    ghost: 'bg-transparent',
    danger: 'bg-rose-600',
  };

  const textColor = {
    primary: '#FFFFFF',
    secondary: isDark ? '#83C5BE' : '#006D77',
    outline: isDark ? '#83C5BE' : '#006D77',
    ghost: isDark ? '#83C5BE' : '#006D77',
    danger: '#FFFFFF',
  };

  const textSizeStyle = {
    sm: 'text-xs',
    md: 'text-sm',
    lg: 'text-base',
  };

  const iconSize = size === 'sm' ? 16 : 18;
  const iconColor = isPrimary || isDanger ? '#FFFFFF' : isDark ? '#83C5BE' : '#006D77';
  const isDisabled = Boolean(disabled || isLoading);

  return (
    <Pressable
      disabled={isDisabled}
      className={`flex-row items-center justify-center rounded-2xl ${sizeStyles[size]} ${variantStyles[variant]} ${className}`}
      style={(state) => [
        { opacity: isDisabled ? 0.5 : state.pressed ? 0.86 : 1 },
        typeof style === 'function' ? style(state) : style,
      ]}
      {...props}
    >
      {isLoading ? (
        <ActivityIndicator color={isPrimary || isDanger ? '#FFFFFF' : '#006D77'} size="small" />
      ) : (
        <View className="flex-row items-center justify-center gap-2">
          {Icon && iconPosition === 'left' && <Icon size={iconSize} color={iconColor} />}
          <Text
            className={`font-inter-bold ${textSizeStyle[size]}`}
            style={{ color: textColor[variant] }}
          >
            {title}
          </Text>
          {Icon && iconPosition === 'right' && <Icon size={iconSize} color={iconColor} />}
        </View>
      )}
    </Pressable>
  );
}
