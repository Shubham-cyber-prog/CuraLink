import React, { useState, useRef, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  TextInput,
  ScrollView,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ActivityIndicator,
  TouchableOpacity,
  Image,
  Modal,
  Alert,
  AppState,
} from 'react-native';
import {
  Send,
  ArrowLeft,
  ShieldCheck,
  Paperclip,
  Image as ImageIcon,
  FileText,
  X,
  Download,
  CheckCheck,
  Video,
  Phone,
  MoreVertical,
  User,
  BellOff,
  Bell,
  Star,
  Trash2,
  Ban,
} from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { MotionView, MotionPressable } from '../components/Motion';
import { useTheme } from '../lib/theme-context';
import { api } from '../lib/api';
import { resolveMediaUrl } from '../lib/api-config';
import { MobileMessagesWsClient, MobileMessagesWsStatus } from '../lib/messages-ws';
import {
  MedicalAttachment,
  SAMPLE_MEDICAL_ATTACHMENTS,
  formatAttachmentMessage,
  parseMessageContent,
} from '../lib/attachment-picker';

interface MessageItem {
  id: string;
  text: string;
  attachment?: MedicalAttachment;
  sender: 'self' | 'other';
  time: string;
}

interface ChatPreferences {
  muted: boolean;
  starred: boolean;
  blocked: boolean;
  blockedByMe: boolean;
  blockedByUserId?: string | null;
}

interface ConversationSummary {
  appointmentId: string;
  contactName: string;
  contactAvatar?: string;
  contactRole?: string;
  contactEmail?: string;
  contactPhone?: string | null;
  contactSpecialty?: string;
  date?: string;
  time?: string;
  status?: string;
  preferences: ChatPreferences;
}

const DEFAULT_MOBILE_PREFS: ChatPreferences = {
  muted: false,
  starred: false,
  blocked: false,
  blockedByMe: false,
  blockedByUserId: null,
};

export default function ChatScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { isDark } = useTheme();
  const { doctorName, doctorId, appointmentId: paramApptId } = useLocalSearchParams<{
    doctorName?: string;
    doctorId?: string;
    appointmentId?: string;
  }>();

  const [activeApptId, setActiveApptId] = useState<string | null>(paramApptId || null);
  const [activeContactName, setActiveContactName] = useState<string>(doctorName || 'Consultation Chat');
  const [activeContactAvatar, setActiveContactAvatar] = useState<string | null>(null);
  const [conversations, setConversations] = useState<ConversationSummary[]>([]);
  const [messages, setMessages] = useState<MessageItem[]>([]);
  const [inputText, setInputText] = useState('');
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [wsStatus, setWsStatus] = useState<MobileMessagesWsStatus>('connecting');
  const [currentUserId, setCurrentUserId] = useState<string | null>(null);
  const [selectedAttachment, setSelectedAttachment] = useState<MedicalAttachment | null>(null);
  const [showAttachModal, setShowAttachModal] = useState(false);
  const [showMenuModal, setShowMenuModal] = useState(false);
  const [showContactModal, setShowContactModal] = useState(false);
  const [previewImage, setPreviewImage] = useState<string | null>(null);

  const activeConversation = conversations.find((c) => c.appointmentId === activeApptId) || null;
  const activePrefs = activeConversation?.preferences || DEFAULT_MOBILE_PREFS;

  const scrollViewRef = useRef<ScrollView>(null);
  const wsClientRef = useRef<MobileMessagesWsClient | null>(null);
  const activeApptIdRef = useRef<string | null>(null);
  const currentUserIdRef = useRef<string | null>(null);

  activeApptIdRef.current = activeApptId;
  currentUserIdRef.current = currentUserId;

  const initials =
    activeContactName
      .replace(/^Dr\.?\s*/i, '')
      .split(' ')
      .map((p) => p[0])
      .join('')
      .slice(0, 2)
      .toUpperCase() || 'DR';

  const mapServerMsg = useCallback((m: any, viewerId: string | null): MessageItem => {
    const parsed = parseMessageContent(m.content);
    return {
      id: m.id,
      text: parsed.text,
      attachment: parsed.attachment,
      sender: viewerId && m.senderId === viewerId ? 'self' : 'other',
      time: new Date(m.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    };
  }, []);

  useEffect(() => {
    async function initChat() {
      try {
        setLoading(true);
        const meRes = await api.get<any>('/auth/me');
        const user = meRes?.data?.user || meRes?.data;
        if (user?.id) {
          setCurrentUserId(user.id);
          currentUserIdRef.current = user.id;
        }

        const convRes = await api.get<any[]>('/messages/conversations?limit=50').catch(() => null);
        if (Array.isArray(convRes?.data)) {
          const mapped: ConversationSummary[] = convRes.data.map((c: any) => ({
            appointmentId: c.appointmentId || c.id,
            contactName: c.contact?.name || 'Consultation Thread',
            contactAvatar: c.contact?.avatarUrl ? resolveMediaUrl(c.contact.avatarUrl) : undefined,
            contactRole: c.contact?.role,
            contactEmail: c.contact?.email,
            contactPhone: c.contact?.phone || null,
            contactSpecialty: c.contact?.specialty,
            date: c.date,
            time: c.time,
            status: (c.status || 'PENDING').toUpperCase(),
            preferences: { ...DEFAULT_MOBILE_PREFS, ...(c.preferences || {}) },
          }));
          setConversations(mapped);

          if (paramApptId) {
            const matchedById = mapped.find((c) => c.appointmentId === paramApptId);
            if (matchedById) {
              setActiveContactName(matchedById.contactName);
              setActiveContactAvatar(matchedById.contactAvatar || null);
            }
          } else if (mapped.length > 0) {
            const match = doctorId
              ? convRes.data.find(
                  (c: any) => c.contact?.id === doctorId || c.doctorProfileId === doctorId
                ) || convRes.data[0]
              : convRes.data[0];
            if (match) {
              setActiveApptId(match.appointmentId || match.id);
              setActiveContactName(match.contact?.name || doctorName || 'Consultation Chat');
              setActiveContactAvatar(
                match.contact?.avatarUrl ? resolveMediaUrl(match.contact.avatarUrl) : null
              );
            }
          }
        }
      } catch (err) {
        console.warn('Error initializing mobile chat:', err);
      } finally {
        setLoading(false);
      }
    }
    initChat();
  }, [paramApptId, doctorId, doctorName]);

  const fetchMessages = useCallback(async () => {
    const targetApptId = activeApptIdRef.current;
    if (!targetApptId) return;
    try {
      const res = await api.get<any[]>(`/messages?appointmentId=${encodeURIComponent(targetApptId)}&limit=100`);
      if (res?.data && Array.isArray(res.data)) {
        const viewerId = currentUserIdRef.current;
        setMessages(res.data.map((m: any) => mapServerMsg(m, viewerId)));
      }
      if ((res as any)?.preferences && targetApptId) {
        const serverPrefs = { ...DEFAULT_MOBILE_PREFS, ...(res as any).preferences };
        setConversations((prev) =>
          prev.map((c) => (c.appointmentId === targetApptId ? { ...c, preferences: serverPrefs } : c))
        );
      }
    } catch {
      // Ignore transient polling error; WS reconnect or next cycle will sync
    }
  }, [mapServerMsg]);

  useEffect(() => {
    if (!currentUserId) return;
    const client = new MobileMessagesWsClient({
      onStatusChange: (status) => {
        setWsStatus(status);
        if (status === 'connected') {
          fetchMessages();
        }
      },
      onEvent: (event) => {
        if (event.type === 'new_message' && event.message && event.appointmentId === activeApptIdRef.current) {
          const mapped = mapServerMsg(event.message, currentUserIdRef.current);
          setMessages((prev) => {
            if (prev.some((m) => m.id === mapped.id)) return prev;
            return [...prev, mapped];
          });
        } else if (event.type === 'conversation_blocked' && event.appointmentId) {
          const nextBlocked = Boolean(event.blocked);
          const blockedByMe = Boolean(nextBlocked && event.blockedByUserId === currentUserIdRef.current);
          setConversations((prev) =>
            prev.map((c) =>
              c.appointmentId === event.appointmentId
                ? {
                    ...c,
                    preferences: {
                      ...c.preferences,
                      blocked: nextBlocked,
                      blockedByMe,
                      blockedByUserId: event.blockedByUserId || null,
                    },
                  }
                : c
            )
          );
        }
      },
    });
    wsClientRef.current = client;
    client.connect();

    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        fetchMessages();
      }
    });

    return () => {
      sub.remove();
      client.disconnect();
      wsClientRef.current = null;
    };
  }, [currentUserId, fetchMessages, mapServerMsg]);

  useEffect(() => {
    wsClientRef.current?.subscribe(activeApptId);
    if (!activeApptId) return;
    fetchMessages();
    const interval = setInterval(fetchMessages, wsStatus === 'connected' ? 15000 : 3500);
    return () => clearInterval(interval);
  }, [activeApptId, wsStatus, fetchMessages]);

  const updateConversationPrefs = (apptId: string, nextPrefs: ChatPreferences) => {
    setConversations((prev) =>
      prev.map((c) => (c.appointmentId === apptId ? { ...c, preferences: { ...DEFAULT_MOBILE_PREFS, ...nextPrefs } } : c))
    );
  };

  const handleToggleMobilePref = async (field: 'muted' | 'starred') => {
    if (!activeApptId) return;
    setShowMenuModal(false);
    try {
      const res = await api.put<any>(`/messages/conversations/${activeApptId}/preferences`, {
        [field]: !activePrefs[field],
      });
      if (res?.data) {
        updateConversationPrefs(activeApptId, res.data);
      }
    } catch (err: any) {
      Alert.alert('Update Failed', err?.message || 'Could not save conversation setting.');
    }
  };

  const handleClearMobileChat = () => {
    if (!activeApptId) return;
    setShowMenuModal(false);
    Alert.alert('Clear Chat', 'Clear messages from your chat view? Consultation records stay preserved.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Clear',
        style: 'destructive',
        onPress: async () => {
          try {
            const res = await api.post<any>(`/messages/conversations/${activeApptId}/clear`, {});
            setMessages([]);
            if (res?.data) updateConversationPrefs(activeApptId, res.data);
          } catch (err: any) {
            Alert.alert('Error', err?.message || 'Could not clear chat.');
          }
        },
      },
    ]);
  };

  const handleToggleMobileBlock = () => {
    if (!activeApptId) return;
    setShowMenuModal(false);
    const nextBlocked = !activePrefs.blocked;
    Alert.alert(
      nextBlocked ? `Block ${activeContactName}?` : `Unblock ${activeContactName}?`,
      nextBlocked ? 'Messaging and calls will be paused while blocked.' : 'Resume messaging and calls.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: nextBlocked ? 'Block' : 'Unblock',
          style: nextBlocked ? 'destructive' : 'default',
          onPress: async () => {
            try {
              const res = await api.put<any>(`/messages/conversations/${activeApptId}/block`, {
                blocked: nextBlocked,
              });
              if (res?.data) updateConversationPrefs(activeApptId, res.data);
            } catch (err: any) {
              Alert.alert('Error', err?.message || 'Could not update block status.');
            }
          },
        },
      ]
    );
  };

  const handleMobileCall = (mode: 'video' | 'voice') => {
    if (!activeApptId) return;
    if (activePrefs.blocked) {
      Alert.alert('Blocked', 'Unblock this contact before placing a call.');
      return;
    }
    if (activeConversation?.status && activeConversation.status !== 'CONFIRMED') {
      Alert.alert('Call Unavailable', 'Voice and video calls open once the appointment is confirmed.');
      return;
    }
    router.push({
      pathname: `/consultation/${activeApptId}` as any,
      params: mode === 'voice' ? { mode: 'voice' } : undefined,
    });
  };

  const handleSend = async () => {
    if ((!inputText.trim() && !selectedAttachment) || !activeApptId || sending) return;
    if (activePrefs.blocked) {
      Alert.alert('Blocked Conversation', 'Unblock this contact from the 3-dot menu to send messages.');
      return;
    }
    const textToSend = inputText.trim();
    const attachmentToSend = selectedAttachment;

    setInputText('');
    setSelectedAttachment(null);
    setSending(true);

    const formattedContent = formatAttachmentMessage(textToSend, attachmentToSend || undefined);
    const clientId = `mob-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

    try {
      const res = await api.post<any>('/messages', {
        appointmentId: activeApptId,
        content: formattedContent,
        clientId,
      });

      if (res?.data) {
        const mapped = mapServerMsg(res.data, currentUserIdRef.current);
        setMessages((prev) => {
          if (prev.some((m) => m.id === mapped.id)) return prev;
          return [...prev, { ...mapped, sender: 'self' }];
        });
      }
    } catch (err: any) {
      console.warn('Failed to send message:', err);
      setInputText(textToSend);
      setSelectedAttachment(attachmentToSend);
      Alert.alert('Delivery Notice', err?.message || 'Could not send message. Please retry.');
    } finally {
      setSending(false);
    }
  };

  useEffect(() => {
    scrollViewRef.current?.scrollToEnd({ animated: true });
  }, [messages]);

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      className="flex-1 bg-[#F6F8F9] dark:bg-[#06101B]"
      keyboardVerticalOffset={Platform.OS === 'ios' ? 90 : 0}
    >
      {/* Crisp Light Header */}
      <View
        style={{ paddingTop: Math.max(insets.top + 8, 18) }}
        className="bg-white dark:bg-[#0B1F33] px-4 pb-3.5 border-b border-[#E6ECEF] dark:border-[#1B3650]"
      >
        <View className="flex-row items-center">
          <MotionPressable
            onPress={() => router.back()}
            className="mr-3 h-10 w-10 items-center justify-center rounded-full bg-[#F4F7F8] dark:bg-[#112942]"
          >
            <ArrowLeft size={19} color={isDark ? '#F3F7F9' : '#0B1F33'} />
          </MotionPressable>
          <View className="mr-3 h-10 w-10 items-center justify-center rounded-full bg-[#EAF4F5] dark:bg-[#112942] overflow-hidden">
            {activeContactAvatar ? (
              <Image source={{ uri: activeContactAvatar }} className="h-full w-full" resizeMode="cover" />
            ) : (
              <Text className="font-inter-bold text-sm text-[#006D77] dark:text-[#83C5BE]">{initials}</Text>
            )}
          </View>
          <View className="flex-1 mr-1">
            <View className="flex-row items-center gap-1">
              <Text className="font-inter-bold text-base text-[#0B1F33] dark:text-white" numberOfLines={1}>
                {activeContactName}
              </Text>
              {activePrefs.starred && <Star size={12} color="#F59E0B" fill="#F59E0B" />}
              {activePrefs.muted && <BellOff size={12} color="#94A3B8" />}
            </View>
            <View className="flex-row items-center gap-1 mt-0.5">
              <ShieldCheck size={11} color="#006D77" />
              <Text className="font-inter text-[11px] text-slate-500 dark:text-slate-400">
                {activePrefs.blocked
                  ? 'Blocked conversation'
                  : activeApptId
                  ? wsStatus === 'connected'
                    ? 'Live encrypted chat synced'
                    : 'Encrypted chat (syncing...)'
                  : 'No active thread'}
              </Text>
            </View>
          </View>

          {Boolean(activeApptId) && (
            <View className="flex-row items-center gap-1.5">
              <MotionPressable
                onPress={() => handleMobileCall('voice')}
                className="h-9 w-9 items-center justify-center rounded-full bg-[#F4F7F8] dark:bg-[#112942] border border-[#E6ECEF] dark:border-[#1B3650]"
              >
                <Phone size={16} color="#006D77" />
              </MotionPressable>
              <MotionPressable
                onPress={() => handleMobileCall('video')}
                className="h-9 w-9 items-center justify-center rounded-full bg-[#006D77]"
              >
                <Video size={16} color="#FFFFFF" />
              </MotionPressable>
              <MotionPressable
                onPress={() => setShowMenuModal(true)}
                className="h-9 w-9 items-center justify-center rounded-full bg-[#F4F7F8] dark:bg-[#112942]"
              >
                <MoreVertical size={17} color={isDark ? '#E2E8F0' : '#0B1F33'} />
              </MotionPressable>
            </View>
          )}
        </View>

        {conversations.length > 1 && (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, marginTop: 12 }}>
            {conversations.map((c) => {
              const active = c.appointmentId === activeApptId;
              return (
                <Pressable
                  key={c.appointmentId}
                  onPress={() => {
                    setActiveApptId(c.appointmentId);
                    setActiveContactName(c.contactName);
                    setActiveContactAvatar(c.contactAvatar || null);
                  }}
                  className={`rounded-full px-3.5 py-1.5 border ${
                    active
                      ? 'bg-[#006D77] border-[#006D77]'
                      : 'bg-[#F6F8F9] dark:bg-[#112942] border-[#E6ECEF] dark:border-[#1B3650]'
                  }`}
                >
                  <Text
                    className={`font-inter-semibold text-xs ${
                      active ? 'text-white' : 'text-[#0B1F33] dark:text-slate-200'
                    }`}
                  >
                    {c.contactName}
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>
        )}
      </View>

      {/* Messages Feed */}
      <ScrollView
        ref={scrollViewRef}
        contentContainerStyle={{ padding: 16, paddingBottom: 20 }}
        className="flex-1"
        keyboardShouldPersistTaps="handled"
      >
        {loading ? (
          <View className="flex-1 items-center justify-center py-20">
            <ActivityIndicator size="small" color="#006D77" />
          </View>
        ) : messages.length === 0 ? (
          <View className="items-center justify-center py-20 px-6">
            <View className="h-14 w-14 rounded-2xl bg-teal-50 dark:bg-teal-950/60 items-center justify-center mb-3">
              <FileText size={24} color="#006D77" />
            </View>
            <Text className="font-inter-bold text-base text-[#0B1F33] dark:text-white text-center">
              Encrypted Clinical Thread
            </Text>
            <Text className="font-inter text-xs text-slate-500 dark:text-slate-400 text-center mt-1">
              Send symptom details, prescriptions, photos, or lab documents directly to {activeContactName}.
            </Text>
          </View>
        ) : (
          messages.map((msg) => {
            const isSelf = msg.sender === 'self';
            const hasAttachment = Boolean(msg.attachment);

            return (
              <MotionView key={msg.id} direction="fade">
                <View
                  className={`mb-3 max-w-[85%] rounded-2xl p-3.5 ${
                    isSelf
                      ? 'self-end rounded-tr-sm bg-[#006D77]'
                      : 'self-start rounded-tl-sm border border-[#E6ECEF] dark:border-[#1B3650] bg-white dark:bg-[#0B1F33]'
                  }`}
                >
                  {/* Photo Attachment Bubble */}
                  {hasAttachment && msg.attachment?.type === 'IMAGE' && (
                    <TouchableOpacity
                      activeOpacity={0.9}
                      onPress={() => setPreviewImage(msg.attachment?.url || null)}
                      className="rounded-xl overflow-hidden mb-2 bg-black/10"
                    >
                      <Image
                        source={{ uri: msg.attachment.url }}
                        style={{ width: '100%', height: 180, borderRadius: 12 }}
                        resizeMode="cover"
                      />
                    </TouchableOpacity>
                  )}

                  {/* Document Attachment Bubble */}
                  {hasAttachment && msg.attachment?.type === 'DOCUMENT' && (
                    <TouchableOpacity
                      activeOpacity={0.8}
                      onPress={() =>
                        Alert.alert(
                          'Document Preview',
                          `Viewing ${msg.attachment?.name || 'Medical Document'} (${msg.attachment?.size || 'PDF'}).`
                        )
                      }
                      className={`flex-row items-center gap-2.5 p-2.5 rounded-xl mb-2 border ${
                        isSelf
                          ? 'bg-white/15 border-white/20'
                          : 'bg-slate-50 dark:bg-[#112A44] border-slate-200/80 dark:border-slate-700/60'
                      }`}
                    >
                      <View className="h-9 w-9 rounded-lg bg-teal-100 dark:bg-teal-900/60 items-center justify-center">
                        <FileText size={18} color="#006D77" />
                      </View>
                      <View className="flex-1">
                        <Text
                          className={`font-inter-bold text-xs ${isSelf ? 'text-white' : 'text-[#0B1F33] dark:text-white'}`}
                          numberOfLines={1}
                        >
                          {msg.attachment?.name}
                        </Text>
                        <Text className={`font-inter text-[10px] ${isSelf ? 'text-teal-100' : 'text-slate-400'}`}>
                          {msg.attachment?.size || 'PDF Document'}
                        </Text>
                      </View>
                      <Download size={14} color={isSelf ? '#FFFFFF' : '#006D77'} />
                    </TouchableOpacity>
                  )}

                  {/* Text Message */}
                  {Boolean(msg.text) && (
                    <Text className={`font-inter text-sm leading-relaxed ${isSelf ? 'text-white' : 'text-[#0B1F33] dark:text-white'}`}>
                      {msg.text}
                    </Text>
                  )}

                  {/* Timestamp */}
                  <View className="mt-1 flex-row items-center justify-end gap-1">
                    <Text className={`font-inter text-[10px] ${isSelf ? 'text-white/75' : 'text-slate-400'}`}>
                      {msg.time}
                    </Text>
                    {isSelf && <CheckCheck size={11} color="#FFFFFF" />}
                  </View>
                </View>
              </MotionView>
            );
          })
        )}
      </ScrollView>

      {/* Selected Attachment Preview Bar (Before Sending) */}
      {selectedAttachment && (
        <View className="bg-teal-50 dark:bg-[#112A44] px-4 py-2 border-t border-teal-200 dark:border-teal-800 flex-row items-center justify-between">
          <View className="flex-row items-center gap-2 flex-1 pr-2">
            {selectedAttachment.type === 'IMAGE' ? (
              <Image
                source={{ uri: selectedAttachment.url }}
                style={{ width: 34, height: 34, borderRadius: 6 }}
              />
            ) : (
              <View className="h-8 w-8 rounded-lg bg-[#006D77] items-center justify-center">
                <FileText size={16} color="#FFFFFF" />
              </View>
            )}
            <View className="flex-1">
              <Text className="font-inter-bold text-xs text-[#006D77] dark:text-[#83C5BE]" numberOfLines={1}>
                {selectedAttachment.name}
              </Text>
              <Text className="font-inter text-[10px] text-slate-500 dark:text-slate-400">
                {selectedAttachment.type === 'IMAGE' ? 'Medical Photo' : 'PDF Document'} · {selectedAttachment.size}
              </Text>
            </View>
          </View>

          <TouchableOpacity
            onPress={() => setSelectedAttachment(null)}
            className="h-6 w-6 rounded-full bg-slate-200 dark:bg-slate-700 items-center justify-center"
          >
            <X size={12} color="#0B1F33" />
          </TouchableOpacity>
        </View>
      )}

      {/* Input Action Bar / Blocked Notice */}
      {activePrefs.blocked ? (
        <View
          style={{ paddingBottom: Math.max(insets.bottom, 12) }}
          className="bg-slate-100 dark:bg-[#0B1F33] px-4 py-3 border-t border-[#E6ECEF] dark:border-[#1B3650] flex-row items-center justify-between gap-2"
        >
          <Text className="font-inter text-xs text-slate-600 dark:text-slate-300 flex-1">
            {activePrefs.blockedByMe
              ? 'You blocked this contact. Unblock to message or call.'
              : 'This conversation has been blocked.'}
          </Text>
          {activePrefs.blockedByMe && (
            <TouchableOpacity
              onPress={handleToggleMobileBlock}
              className="rounded-full bg-[#006D77] px-3.5 py-1.5"
            >
              <Text className="font-inter-semibold text-xs text-white">Unblock</Text>
            </TouchableOpacity>
          )}
        </View>
      ) : (
        <View
          style={{ paddingBottom: Math.max(insets.bottom, 12) }}
          className="flex-row items-center bg-white dark:bg-[#0B1F33] px-3 py-2.5 border-t border-[#E6ECEF] dark:border-[#1B3650] gap-2"
        >
          {/* Attachment Options Button */}
          <TouchableOpacity
            onPress={() => setShowAttachModal(true)}
            className="h-10 w-10 rounded-full bg-[#F6F8F9] dark:bg-[#112A44] items-center justify-center border border-slate-200 dark:border-slate-700"
          >
            <Paperclip size={18} color={isDark ? '#83C5BE' : '#006D77'} />
          </TouchableOpacity>

          {/* Text Input Field */}
          <TextInput
            className="flex-1 rounded-full border border-[#E6ECEF] dark:border-[#1B3650] bg-[#F6F8F9] dark:bg-[#06101B] px-4 py-2 font-inter text-sm text-[#0B1F33] dark:text-white"
            placeholder={activeApptId ? 'Type message or attach report...' : 'Select active appointment to chat'}
            placeholderTextColor="#94A3B8"
            value={inputText}
            onChangeText={setInputText}
            multiline
            maxLength={800}
            editable={Boolean(activeApptId)}
          />

          {/* Send Button */}
          <MotionPressable
            onPress={handleSend}
            disabled={(!inputText.trim() && !selectedAttachment) || !activeApptId}
            className={`h-10 w-10 items-center justify-center rounded-full ${
              (inputText.trim() || selectedAttachment) && activeApptId
                ? 'bg-[#006D77]'
                : 'bg-slate-200 dark:bg-[#112942]'
            }`}
          >
            <Send
              size={16}
              color={(inputText.trim() || selectedAttachment) && activeApptId ? '#FFFFFF' : isDark ? '#64748B' : '#94A3B8'}
              style={{ marginLeft: 2 }}
            />
          </MotionPressable>
        </View>
      )}

      {/* 3-Dot Action Sheet Modal */}
      <Modal
        visible={showMenuModal}
        transparent
        animationType="slide"
        onRequestClose={() => setShowMenuModal(false)}
      >
        <Pressable onPress={() => setShowMenuModal(false)} className="flex-1 bg-black/50 justify-end">
          <Pressable
            onPress={(e) => e.stopPropagation()}
            style={{ paddingBottom: Math.max(insets.bottom + 12, 24) }}
            className="bg-white dark:bg-[#0B1F33] rounded-t-3xl p-5 border-t border-slate-200 dark:border-slate-800 space-y-2"
          >
            <Text className="font-inter-bold text-sm text-[#0B1F33] dark:text-white mb-2">
              Conversation Options
            </Text>

            <TouchableOpacity
              onPress={() => {
                setShowMenuModal(false);
                setShowContactModal(true);
              }}
              className="flex-row items-center gap-3 p-3 rounded-xl bg-slate-50 dark:bg-[#112A44]"
            >
              <User size={18} color="#006D77" />
              <Text className="font-inter-medium text-sm text-[#0B1F33] dark:text-white">View Contact</Text>
            </TouchableOpacity>

            <TouchableOpacity
              onPress={() => handleToggleMobilePref('muted')}
              className="flex-row items-center gap-3 p-3 rounded-xl bg-slate-50 dark:bg-[#112A44]"
            >
              {activePrefs.muted ? <Bell size={18} color="#10B981" /> : <BellOff size={18} color="#64748B" />}
              <Text className="font-inter-medium text-sm text-[#0B1F33] dark:text-white">
                {activePrefs.muted ? 'Unmute Notification' : 'Mute Notification'}
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              onPress={() => handleToggleMobilePref('starred')}
              className="flex-row items-center gap-3 p-3 rounded-xl bg-slate-50 dark:bg-[#112A44]"
            >
              <Star size={18} color="#F59E0B" fill={activePrefs.starred ? '#F59E0B' : 'transparent'} />
              <Text className="font-inter-medium text-sm text-[#0B1F33] dark:text-white">
                {activePrefs.starred ? 'Remove Star' : 'Add Star'}
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              onPress={handleClearMobileChat}
              className="flex-row items-center gap-3 p-3 rounded-xl bg-slate-50 dark:bg-[#112A44]"
            >
              <Trash2 size={18} color="#64748B" />
              <Text className="font-inter-medium text-sm text-[#0B1F33] dark:text-white">Clear Chat</Text>
            </TouchableOpacity>

            {(!activePrefs.blocked || activePrefs.blockedByMe) && (
              <TouchableOpacity
                onPress={handleToggleMobileBlock}
                className="flex-row items-center gap-3 p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40"
              >
                <Ban size={18} color="#E11D48" />
                <Text className="font-inter-semibold text-sm text-rose-600 dark:text-rose-400">
                  {activePrefs.blocked ? 'Unblock Contact' : 'Block Contact'}
                </Text>
              </TouchableOpacity>
            )}
          </Pressable>
        </Pressable>
      </Modal>

      {/* View Contact Modal */}
      <Modal
        visible={showContactModal}
        transparent
        animationType="fade"
        onRequestClose={() => setShowContactModal(false)}
      >
        <Pressable onPress={() => setShowContactModal(false)} className="flex-1 bg-black/60 justify-center p-5">
          <Pressable
            onPress={(e) => e.stopPropagation()}
            className="bg-white dark:bg-[#0B1F33] rounded-3xl p-5 border border-slate-200 dark:border-slate-800 space-y-3"
          >
            <View className="flex-row items-center justify-between">
              <Text className="font-inter-bold text-base text-[#0B1F33] dark:text-white">Contact Info</Text>
              <TouchableOpacity onPress={() => setShowContactModal(false)}>
                <X size={18} color="#64748B" />
              </TouchableOpacity>
            </View>
            <Text className="font-inter-bold text-lg text-[#0B1F33] dark:text-white">{activeContactName}</Text>
            {activeConversation?.contactSpecialty && (
              <Text className="font-inter text-xs text-[#006D77] dark:text-[#83C5BE]">
                {activeConversation.contactSpecialty}
              </Text>
            )}
            {activeConversation?.contactEmail && (
              <Text className="font-inter text-xs text-slate-500 dark:text-slate-400">
                Email: {activeConversation.contactEmail}
              </Text>
            )}
            {activeConversation?.contactPhone && (
              <Text className="font-inter text-xs text-slate-500 dark:text-slate-400">
                Phone: {activeConversation.contactPhone}
              </Text>
            )}
            {activeConversation?.date && (
              <Text className="font-inter text-xs text-slate-500 dark:text-slate-400">
                Appointment: {activeConversation.date} • {activeConversation.time} IST
              </Text>
            )}
          </Pressable>
        </Pressable>
      </Modal>

      {/* Attachment Options Bottom Modal */}
      <Modal
        visible={showAttachModal}
        transparent
        animationType="slide"
        onRequestClose={() => setShowAttachModal(false)}
      >
        <Pressable
          onPress={() => setShowAttachModal(false)}
          className="flex-1 bg-black/50 justify-end"
        >
          <Pressable
            onPress={(e) => e.stopPropagation()}
            style={{ paddingBottom: Math.max(insets.bottom + 12, 24) }}
            className="bg-white dark:bg-[#0B1F33] rounded-t-3xl p-5 border-t border-slate-200 dark:border-slate-800 space-y-4"
          >
            <View className="flex-row items-center justify-between">
              <Text className="font-inter-bold text-base text-[#0B1F33] dark:text-white">
                Attach Medical Files
              </Text>
              <TouchableOpacity onPress={() => setShowAttachModal(false)}>
                <X size={18} color="#64748B" />
              </TouchableOpacity>
            </View>

            <Text className="font-inter text-xs text-slate-500 dark:text-slate-400">
              Select medical reports, lab PDF test files, or physical prescription scans to share with {activeContactName}.
            </Text>

            <View className="space-y-2.5">
              {SAMPLE_MEDICAL_ATTACHMENTS.map((sample, idx) => (
                <TouchableOpacity
                  key={idx}
                  onPress={() => {
                    setSelectedAttachment(sample);
                    setShowAttachModal(false);
                  }}
                  className="flex-row items-center justify-between p-3.5 rounded-2xl bg-slate-50 dark:bg-[#112A44] border border-slate-200/80 dark:border-slate-700/60"
                >
                  <View className="flex-row items-center gap-3 flex-1 pr-2">
                    <View className="h-10 w-10 rounded-xl bg-teal-50 dark:bg-teal-950/70 items-center justify-center">
                      {sample.type === 'IMAGE' ? (
                        <ImageIcon size={18} color="#006D77" />
                      ) : (
                        <FileText size={18} color="#006D77" />
                      )}
                    </View>
                    <View className="flex-1">
                      <Text className="font-inter-bold text-xs text-[#0B1F33] dark:text-white" numberOfLines={1}>
                        {sample.name}
                      </Text>
                      <Text className="font-inter text-[10px] text-slate-500 dark:text-slate-400">
                        {sample.type === 'IMAGE' ? 'Clinical Photo Scan' : 'PDF Medical Report'} · {sample.size}
                      </Text>
                    </View>
                  </View>
                  <View className="px-2.5 py-1 rounded-full bg-[#006D77]">
                    <Text className="font-inter-bold text-[10px] text-white">Attach</Text>
                  </View>
                </TouchableOpacity>
              ))}
            </View>
          </Pressable>
        </Pressable>
      </Modal>

      {/* Full-Screen Image Preview Modal */}
      <Modal
        visible={Boolean(previewImage)}
        transparent
        animationType="fade"
        onRequestClose={() => setPreviewImage(null)}
      >
        <View className="flex-1 bg-black/95 justify-center items-center p-4">
          <TouchableOpacity
            onPress={() => setPreviewImage(null)}
            className="absolute top-12 right-6 z-20 h-10 w-10 rounded-full bg-white/20 items-center justify-center"
          >
            <X size={20} color="#FFFFFF" />
          </TouchableOpacity>
          {previewImage && (
            <Image
              source={{ uri: previewImage }}
              style={{ width: '100%', height: '80%' }}
              resizeMode="contain"
            />
          )}
        </View>
      </Modal>
    </KeyboardAvoidingView>
  );
}
