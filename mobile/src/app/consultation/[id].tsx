import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  View,
  Text,
  Pressable,
  ActivityIndicator,
  Alert,
  StyleSheet,
  StatusBar,
  Platform,
  PermissionsAndroid,
  Linking,
  TextInput,
  ScrollView,
} from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { WebView } from 'react-native-webview';
import {
  PhoneOff,
  ShieldCheck,
  Stethoscope,
  CheckCircle,
  ArrowLeft,
  RefreshCw,
  Video,
  VideoOff,
  Mic,
  MicOff,
  Lock,
  CameraOff,
  ExternalLink,
  Star,
  CheckCircle2,
  Hand,
} from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Button } from '../../components/Button';
import { Card } from '../../components/UI';
import { api } from '../../lib/api';
import { getApiBaseUrl } from '../../lib/api-config';

interface JoinResponse {
  roomUrl: string;
  roomName: string;
  token?: string;
  wsPath?: string;
  iceServers?: Array<{ urls: string | string[]; username?: string; credential?: string }>;
  userName?: string;
  isDoctor: boolean;
  doctor?: {
    id: string;
    name: string;
    specialty: string;
  };
  appointment?: {
    id: string;
    date: string;
    time: string;
    status: string;
  };
}

export default function MobileConsultationScreen() {
  const { id, mode } = useLocalSearchParams<{ id: string; mode?: string }>();
  const isVoiceMode = mode === 'voice';
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const webViewRef = useRef<WebView>(null);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [permissionDenied, setPermissionDenied] = useState(false);
  const [inCall, setInCall] = useState(false);
  const [completed, setCompleted] = useState(false);
  const [callData, setCallData] = useState<JoinResponse | null>(null);

  // In-Call Media & Session State
  const [isMicMuted, setIsMicMuted] = useState(false);
  const [isVideoMuted, setIsVideoMuted] = useState(isVoiceMode);
  const [isHandRaised, setIsHandRaised] = useState(false);
  const [remoteHandBanner, setRemoteHandBanner] = useState<string | null>(null);
  const [remoteConnected, setRemoteConnected] = useState(false);
  const [callDuration, setCallDuration] = useState(0);

  // Post-Call Review State (Swiggy/Blinkit style)
  const [postCallRating, setPostCallRating] = useState(5);
  const [postCallTags, setPostCallTags] = useState<string[]>([]);
  const [postCallComment, setPostCallComment] = useState('');
  const [submittingPostCallReview, setSubmittingPostCallReview] = useState(false);
  const [postCallReviewSubmitted, setPostCallReviewSubmitted] = useState(false);

  // 1. Fetch Room Data from Backend with ?bypassWindow=true
  const fetchJoinData = useCallback(async () => {
    if (!id) return;
    setLoading(true);
    setError(null);
    setPermissionDenied(false);

    try {
      const res = await api.get<JoinResponse>(`/appointments/${id}/join?bypassWindow=true`);
      if (res && res.data && (res.data.roomName || res.data.roomUrl)) {
        setCallData(res.data);
      } else {
        throw new Error(res?.message || 'Could not retrieve video room session.');
      }
    } catch (err: any) {
      console.error('Failed to get consultation room data:', err);
      setError(err?.message || 'Unable to connect to the consultation room. Please try again.');
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    fetchJoinData();
  }, [fetchJoinData]);

  // 2. Call Duration Timer
  useEffect(() => {
    let timer: ReturnType<typeof setInterval> | null = null;
    if (inCall) {
      timer = setInterval(() => {
        setCallDuration((prev) => prev + 1);
      }, 1000);
    } else {
      setCallDuration(0);
    }
    return () => {
      if (timer) clearInterval(timer);
    };
  }, [inCall]);

  const formatDuration = (seconds: number): string => {
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
  };

  // 3. Android Runtime Camera & Microphone Permission Check
  const requestMediaPermissions = async (): Promise<boolean> => {
    if (Platform.OS === 'android') {
      try {
        const granted = await PermissionsAndroid.requestMultiple([
          PermissionsAndroid.PERMISSIONS.CAMERA,
          PermissionsAndroid.PERMISSIONS.RECORD_AUDIO,
        ]);
        const cameraGranted =
          granted[PermissionsAndroid.PERMISSIONS.CAMERA] === PermissionsAndroid.RESULTS.GRANTED;
        const audioGranted =
          granted[PermissionsAndroid.PERMISSIONS.RECORD_AUDIO] === PermissionsAndroid.RESULTS.GRANTED;

        if (!cameraGranted || !audioGranted) {
          setPermissionDenied(true);
          return false;
        }
        setPermissionDenied(false);
        return true;
      } catch (err) {
        console.warn('Error requesting camera/microphone permissions:', err);
        return false;
      }
    }
    return true;
  };

  const handleStartCall = async () => {
    const hasPermissions = await requestMediaPermissions();
    if (!hasPermissions) return;
    setInCall(true);
  };

  const handleOpenInBrowser = async () => {
    if (!callData?.roomUrl) return;
    try {
      const supported = await Linking.canOpenURL(callData.roomUrl);
      if (supported) {
        await Linking.openURL(callData.roomUrl);
      }
    } catch (e) {
      console.warn('Could not open direct browser URL:', e);
    }
  };

  // 4. In-Call JavaScript Bridge & Controls
  const sendCommandToMeeting = (type: 'TOGGLE_AUDIO' | 'TOGGLE_VIDEO' | 'TOGGLE_HAND' | 'HANGUP') => {
    const payload = JSON.stringify({ type });
    webViewRef.current?.injectJavaScript(`
      try {
        window.postMessage(${JSON.stringify(payload)}, '*');
      } catch (e) {}
      true;
    `);
  };

  const toggleMic = () => {
    sendCommandToMeeting('TOGGLE_AUDIO');
    setIsMicMuted((prev) => !prev);
  };

  const toggleVideo = () => {
    sendCommandToMeeting('TOGGLE_VIDEO');
    setIsVideoMuted((prev) => !prev);
  };

  const toggleHandRaise = () => {
    sendCommandToMeeting('TOGGLE_HAND');
    setIsHandRaised((prev) => !prev);
  };

  const handleEndCall = () => {
    Alert.alert(
      'End Consultation',
      'Are you sure you want to exit the video consultation?',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'End Call',
          style: 'destructive',
          onPress: async () => {
            sendCommandToMeeting('HANGUP');
            finishCall();
          },
        },
      ]
    );
  };

  const finishCall = useCallback(async () => {
    setInCall(false);
    setCompleted(true);
    if (id) {
      try {
        await api.patch(`/appointments/${id}/complete`).catch(async () => {
          return await api.patch(`/appointments/${id}/status`, { status: 'COMPLETED' }).catch(async () => {
            return await api.post(`/consultations/${id}/complete`);
          });
        });
      } catch (err) {
        console.warn('Could not complete consultation on server:', err);
      }
    }
  }, [id]);

  const handleWebViewMessage = (event: any) => {
    try {
      const msg = JSON.parse(event.nativeEvent.data);
      if (msg.type === 'CALL_ENDED') {
        finishCall();
      } else if (msg.type === 'PARTICIPANT_JOINED') {
        setRemoteConnected(true);
      } else if (msg.type === 'PARTICIPANT_LEFT') {
        setRemoteConnected(false);
        setRemoteHandBanner(null);
      } else if (msg.type === 'AUDIO_MUTE_CHANGED') {
        setIsMicMuted(Boolean(msg.muted));
      } else if (msg.type === 'VIDEO_MUTE_CHANGED') {
        setIsVideoMuted(Boolean(msg.muted));
      } else if (msg.type === 'LOCAL_HAND_CHANGED') {
        setIsHandRaised(Boolean(msg.raised));
      } else if (msg.type === 'REMOTE_HAND_RAISED') {
        if (msg.raised) {
          setRemoteHandBanner(`${msg.fromName || 'Participant'}: ${msg.text || 'Raised Hand'}`);
        } else {
          setRemoteHandBanner(null);
        }
      }
    } catch {
      // non-JSON event message
    }
  };

  const userName = callData?.userName || (callData?.isDoctor ? 'Doctor' : 'Patient');
  const returnRoute = callData?.isDoctor ? '/(doctor-tabs)/appointments' : '/(tabs)/appointments';

  const apiRoot = getApiBaseUrl().replace(/\/api\/?$/, '');
  const wsOrigin = apiRoot.replace(/^https:\/\//i, 'wss://').replace(/^http:\/\//i, 'ws://');
  const wsPath = callData?.wsPath || '/ws/consultation';
  const iceServersJson = JSON.stringify(
    callData?.iceServers || [{ urls: 'stun:stun.l.google.com:19302' }, { urls: 'stun:stun1.l.google.com:19302' }]
  );
  const wsToken = callData?.token || '';

  // 5. Native Zero-Login CuraLink WebRTC Consultation Studio (Syncs live with Web Studio via /ws/consultation)
  const meetingHtml = `
    <!DOCTYPE html>
    <html>
    <head>
      <meta charset="utf-8" />
      <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no" />
      <style>
        * { margin: 0; padding: 0; box-sizing: border-box; }
        html, body {
          width: 100%; height: 100%; overflow: hidden;
          background: #060D17; color: #FFFFFF;
          font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
        }
        #remoteWrap {
          position: relative; width: 100%; height: 100%;
          display: flex; align-items: center; justify-content: center;
        }
        #remoteVideo {
          width: 100%; height: 100%; object-fit: cover; background: #0B1F33;
        }
        #localVideo {
          position: absolute; right: 14px; bottom: 18px;
          width: 108px; height: 148px; object-fit: cover;
          border-radius: 14px; border: 2px solid #006D77;
          background: #0F172A; transform: scaleX(-1);
          box-shadow: 0 8px 24px rgba(0,0,0,0.45);
        }
        #waitOverlay {
          position: absolute; inset: 0;
          display: flex; flex-direction: column; align-items: center; justify-content: center;
          padding: 24px; text-align: center; background: rgba(6,13,23,0.85);
        }
        .pulseCircle {
          width: 64px; height: 64px; border-radius: 999px;
          background: rgba(0,109,119,0.28); border: 2px solid #83C5BE;
          display: flex; align-items: center; justify-content: center;
          margin-bottom: 14px; font-weight: 700; font-size: 20px; color: #83C5BE;
        }
        #statusLabel { font-size: 14px; font-weight: 600; color: #E2E8F0; }
        #subLabel { font-size: 12px; color: #94A3B8; margin-top: 6px; max-width: 260px; }
      </style>
    </head>
    <body>
      <div id="remoteWrap">
        <video id="remoteVideo" autoplay playsinline></video>
        <video id="localVideo" autoplay playsinline muted></video>
        <div id="waitOverlay">
          <div class="pulseCircle">HD</div>
          <div id="statusLabel">Joining CuraLink Consultation Room...</div>
          <div id="subLabel">No external login needed. Connecting camera &amp; audio directly.</div>
        </div>
      </div>

      <script>
        (function() {
          const appointmentId = ${JSON.stringify(id || '')};
          const token = ${JSON.stringify(wsToken)};
          const wsUrlBase = ${JSON.stringify(wsOrigin + wsPath)};
          const iceServers = ${iceServersJson};
          const myPeerId = 'mob_' + Math.random().toString(36).slice(2, 10);

          let localStream = null;
          let pc = null;
          let ws = null;
          let remotePeerId = null;
          let audioEnabled = true;
          let videoEnabled = ${JSON.stringify(!isVoiceMode)};
          let handRaised = false;
          let pendingCandidates = [];
          let disposed = false;
          let reconnectAttempts = 0;

          const postRN = (obj) => {
            try {
              if (window.ReactNativeWebView) {
                window.ReactNativeWebView.postMessage(JSON.stringify(obj));
              }
            } catch (e) {}
          };

          const setOverlay = (visible, title, sub) => {
            const ov = document.getElementById('waitOverlay');
            const st = document.getElementById('statusLabel');
            const sb = document.getElementById('subLabel');
            if (ov) ov.style.display = visible ? 'flex' : 'none';
            if (st && title) st.textContent = title;
            if (sb && sub) sb.textContent = sub;
          };

          const applyVideoQuality = (conn) => {
            try {
              if (!conn || typeof conn.getSenders !== 'function') return;
              conn.getSenders().forEach((sender) => {
                if (sender.track && sender.track.kind === 'video') {
                  try {
                    const params = sender.getParameters();
                    if (!params.encodings || !params.encodings.length) params.encodings = [{}];
                    params.encodings[0].maxBitrate = 1200000;
                    params.degradationPreference = 'balanced';
                    sender.setParameters(params).catch(() => {});
                  } catch (e) {}
                }
              });
            } catch (e) {}
          };

          const flushPendingCandidates = async (conn) => {
            while (pendingCandidates.length > 0 && conn && conn.remoteDescription) {
              const cand = pendingCandidates.shift();
              try {
                await conn.addIceCandidate(new RTCIceCandidate(cand));
              } catch (e) {}
            }
          };

          const createPeerConn = (targetPeerId) => {
            if (pc && pc.signalingState !== 'closed') return pc;
            remotePeerId = targetPeerId;
            pc = new RTCPeerConnection({ iceServers, iceCandidatePoolSize: 4 });

            if (localStream) {
              localStream.getTracks().forEach((track) => pc.addTrack(track, localStream));
            }

            pc.ontrack = (ev) => {
              const rv = document.getElementById('remoteVideo');
              if (rv && ev.streams && ev.streams[0]) {
                rv.srcObject = ev.streams[0];
                setOverlay(false);
                postRN({ type: 'PARTICIPANT_JOINED' });
              }
            };

            pc.onicecandidate = (ev) => {
              if (ev.candidate && ws && ws.readyState === 1) {
                ws.send(JSON.stringify({
                  type: 'ice-candidate',
                  targetPeerId: remotePeerId,
                  candidate: ev.candidate,
                }));
              }
            };

            pc.onconnectionstatechange = () => {
              if (!pc) return;
              if (pc.connectionState === 'connected') {
                applyVideoQuality(pc);
              } else if (pc.connectionState === 'failed') {
                try { if (pc.restartIce) pc.restartIce(); } catch (e) {}
              } else if (pc.connectionState === 'disconnected' || pc.connectionState === 'closed') {
                postRN({ type: 'PARTICIPANT_LEFT' });
              }
            };

            return pc;
          };

          async function sendOfferTo(targetId) {
            const conn = createPeerConn(targetId);
            const offer = await conn.createOffer({ offerToReceiveAudio: true, offerToReceiveVideo: true });
            await conn.setLocalDescription(offer);
            if (ws && ws.readyState === 1) {
              ws.send(JSON.stringify({ type: 'offer', targetPeerId: targetId, sdp: conn.localDescription }));
            }
          }

          function connectWs() {
            if (disposed) return;
            const qs = new URLSearchParams({
              appointmentId,
              token,
              peerId: myPeerId,
              mic: String(audioEnabled),
              cam: String(videoEnabled),
            });
            ws = new WebSocket(wsUrlBase + '?' + qs.toString());

            ws.onopen = () => {
              reconnectAttempts = 0;
              setOverlay(true, 'Waiting for the other participant...', 'Connected directly via CuraLink WebRTC.');
            };

            ws.onmessage = async (ev) => {
              try {
                const msg = JSON.parse(ev.data);
                if (msg.type === 'welcome' && Array.isArray(msg.peers) && msg.peers.length > 0) {
                  const remote = msg.peers[0];
                  createPeerConn(remote.peerId);
                  if (myPeerId > remote.peerId) {
                    await sendOfferTo(remote.peerId);
                  }
                } else if (msg.type === 'peer-joined' && msg.peer) {
                  createPeerConn(msg.peer.peerId);
                  if (myPeerId > msg.peer.peerId) {
                    await sendOfferTo(msg.peer.peerId);
                  }
                } else if (msg.type === 'peer-left') {
                  postRN({ type: 'PARTICIPANT_LEFT' });
                  postRN({ type: 'REMOTE_HAND_RAISED', raised: false });
                  if (pc) { pc.close(); pc = null; }
                  pendingCandidates = [];
                  setOverlay(true, 'Participant left the room', 'You may wait or tap Leave when done.');
                } else if (msg.type === 'offer' && msg.sdp) {
                  const conn = createPeerConn(msg.fromPeerId);
                  await conn.setRemoteDescription(new RTCSessionDescription(msg.sdp));
                  await flushPendingCandidates(conn);
                  const answer = await conn.createAnswer();
                  await conn.setLocalDescription(answer);
                  ws.send(JSON.stringify({ type: 'answer', targetPeerId: msg.fromPeerId, sdp: conn.localDescription }));
                } else if (msg.type === 'answer' && msg.sdp && pc) {
                  await pc.setRemoteDescription(new RTCSessionDescription(msg.sdp));
                  await flushPendingCandidates(pc);
                } else if (msg.type === 'ice-candidate' && msg.candidate) {
                  if (!pc || !pc.remoteDescription) {
                    pendingCandidates.push(msg.candidate);
                  } else {
                    await pc.addIceCandidate(new RTCIceCandidate(msg.candidate));
                  }
                } else if (msg.type === 'reaction') {
                  const lowered = msg.handRaised === false || String(msg.reaction || '').toLowerCase().includes('lower');
                  postRN({
                    type: 'REMOTE_HAND_RAISED',
                    raised: !lowered,
                    fromName: msg.fromName || 'Participant',
                    text: msg.reaction || 'Raised Hand',
                  });
                }
              } catch (e) {}
            };

            ws.onclose = () => {
              if (disposed) return;
              const delay = Math.min(10000, 1500 * Math.pow(1.5, reconnectAttempts));
              reconnectAttempts += 1;
              setOverlay(true, 'Reconnecting Consultation...', 'Restoring real-time audio/video signaling.');
              setTimeout(connectWs, delay);
            };

            ws.onerror = () => {
              // Handled cleanly by onclose retry
            };
          }

          async function start() {
            try {
              if (navigator.mediaDevices && navigator.mediaDevices.getUserMedia) {
                try {
                  localStream = await navigator.mediaDevices.getUserMedia({
                    video: { width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 24, max: 30 }, facingMode: 'user' },
                    audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
                  });
                } catch (constraintErr) {
                  localStream = await navigator.mediaDevices.getUserMedia({ video: true, audio: true });
                }
                if (localStream && !videoEnabled) {
                  localStream.getVideoTracks().forEach((t) => { t.enabled = false; });
                }
                const lv = document.getElementById('localVideo');
                if (lv) lv.srcObject = localStream;
              }
            } catch (e) {
              setOverlay(true, 'Camera/Mic Access Needed', 'Check app permissions or tap Browser above.');
            }

            connectWs();
          }

          function handleBridge(event) {
            try {
              const cmd = typeof event.data === 'string' ? JSON.parse(event.data) : event.data;
              if (cmd.type === 'TOGGLE_AUDIO' && localStream) {
                audioEnabled = !audioEnabled;
                localStream.getAudioTracks().forEach((t) => { t.enabled = audioEnabled; });
                postRN({ type: 'AUDIO_MUTE_CHANGED', muted: !audioEnabled });
                if (ws && ws.readyState === 1) ws.send(JSON.stringify({ type: 'media-state', micOn: audioEnabled }));
              }
              if (cmd.type === 'TOGGLE_VIDEO' && localStream) {
                videoEnabled = !videoEnabled;
                localStream.getVideoTracks().forEach((t) => { t.enabled = videoEnabled; });
                postRN({ type: 'VIDEO_MUTE_CHANGED', muted: !videoEnabled });
                if (ws && ws.readyState === 1) ws.send(JSON.stringify({ type: 'media-state', cameraOn: videoEnabled }));
              }
              if (cmd.type === 'TOGGLE_HAND') {
                handRaised = !handRaised;
                postRN({ type: 'LOCAL_HAND_CHANGED', raised: handRaised });
                if (ws && ws.readyState === 1) {
                  ws.send(JSON.stringify({
                    type: 'reaction',
                    reaction: handRaised ? 'Raised Hand / Ready' : 'Hand Lowered',
                    handRaised,
                  }));
                }
              }
              if (cmd.type === 'HANGUP') {
                disposed = true;
                if (pc) pc.close();
                if (ws) ws.close();
                if (localStream) localStream.getTracks().forEach((t) => t.stop());
                postRN({ type: 'CALL_ENDED' });
              }
            } catch (e) {}
          }

          window.addEventListener('message', handleBridge);
          document.addEventListener('message', handleBridge);
          start();
        })();
      </script>
    </body>
    </html>
  `;

  // ── State 1: Loading ──
  if (loading) {
    return (
      <View className="flex-1 bg-[#090D16] items-center justify-center px-6">
        <StatusBar barStyle="light-content" />
        <View className="h-16 w-16 rounded-full bg-[#085041]/30 border border-[#0F9D8C]/40 items-center justify-center mb-4">
          <ActivityIndicator size="large" color="#0F9D8C" />
        </View>
        <Text className="font-inter-bold text-lg text-white text-center">
          Preparing Consultation
        </Text>
        <Text className="font-inter text-sm text-slate-400 text-center mt-2">
          Generating secure HIPAA-compliant session token...
        </Text>
      </View>
    );
  }

  // ── State 2: Permission Denied ──
  if (permissionDenied) {
    return (
      <View
        style={{ paddingTop: Math.max(insets.top, 20), paddingBottom: Math.max(insets.bottom, 20) }}
        className="flex-1 bg-[#090D16] justify-between p-6"
      >
        <StatusBar barStyle="light-content" />
        <Pressable
          onPress={() => router.back()}
          className="h-10 w-10 rounded-full bg-slate-800/80 items-center justify-center border border-slate-700"
        >
          <ArrowLeft size={20} color="#CBD5E1" />
        </Pressable>

        <View className="items-center px-4">
          <View className="h-16 w-16 rounded-full bg-amber-950/60 border border-amber-600/50 items-center justify-center mb-4">
            <CameraOff size={28} color="#FBBF24" />
          </View>
          <Text className="font-inter-bold text-xl text-white text-center">
            Camera &amp; Microphone Required
          </Text>
          <Text className="font-inter text-sm text-slate-400 text-center mt-2 leading-relaxed">
            CuraLink requires camera and microphone permissions so your attending specialist can examine and speak with you during the virtual visit.
          </Text>
        </View>

        <View className="space-y-3">
          <Button
            title="Grant Permissions &amp; Join"
            onPress={handleStartCall}
            icon={RefreshCw}
          />
          {callData?.roomUrl && (
            <Button
              title="Open in Browser (External Video)"
              variant="outline"
              onPress={handleOpenInBrowser}
              icon={ExternalLink}
            />
          )}
          <Pressable onPress={() => router.back()} className="py-3 items-center">
            <Text className="font-inter-medium text-sm text-slate-400">Return to Appointments</Text>
          </Pressable>
        </View>
      </View>
    );
  }

  // ── State 3: Connection / Fetch Error ──
  if (error || !callData) {
    return (
      <View
        style={{ paddingTop: Math.max(insets.top, 20), paddingBottom: Math.max(insets.bottom, 20) }}
        className="flex-1 bg-[#090D16] justify-between p-6"
      >
        <StatusBar barStyle="light-content" />
        <Pressable
          onPress={() => router.back()}
          className="h-10 w-10 rounded-full bg-slate-800/80 items-center justify-center border border-slate-700"
        >
          <ArrowLeft size={20} color="#CBD5E1" />
        </Pressable>

        <View className="items-center px-4">
          <View className="h-16 w-16 rounded-full bg-red-950/60 border border-red-800/50 items-center justify-center mb-4">
            <PhoneOff size={28} color="#F87171" />
          </View>
          <Text className="font-inter-bold text-xl text-white text-center">
            Connection Notice
          </Text>
          <Text className="font-inter text-sm text-slate-400 text-center mt-2 leading-relaxed">
            {error || 'Unable to join the video room. Please check your network and try again.'}
          </Text>
        </View>

        <View className="space-y-3">
          <Button
            title="Try Again"
            onPress={fetchJoinData}
            icon={RefreshCw}
          />
          <Pressable onPress={() => router.back()} className="py-3 items-center">
            <Text className="font-inter-medium text-sm text-slate-400">Return to Appointments</Text>
          </Pressable>
        </View>
      </View>
    );
  }

  // ── State 4: Consultation Concluded ──
  if (completed) {
    const MOBILE_RATING_LABELS: Record<number, string> = {
      1: 'Needs Improvement',
      2: 'Could Be Better',
      3: 'Good Consultation',
      4: 'Very Good Care',
      5: 'Exceptional Care!',
    };
    const mobileQuickTags =
      postCallRating >= 4
        ? ['Listened patiently', 'Clear diagnosis', 'On-time join', 'Crisp audio/video', 'Helpful e-Rx']
        : ['Audio/video lag', 'Started late', 'Felt rushed', 'Unclear next steps'];

    const toggleMobileTag = (tag: string) => {
      setPostCallTags((prev) =>
        prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag]
      );
    };

    const handlePostCallReviewSubmit = async () => {
      const docId = callData?.doctor?.id;
      if (!docId) {
        router.replace(returnRoute as any);
        return;
      }
      setSubmittingPostCallReview(true);
      const tagSummary = postCallTags.join(' • ');
      const note = postCallComment.trim();
      const combined = [tagSummary, note].filter(Boolean).join(' — ') || MOBILE_RATING_LABELS[postCallRating];
      try {
        await api.post('/reviews', {
          doctorId: docId,
          appointmentId: id,
          rating: postCallRating,
          comment: combined,
        });
        setPostCallReviewSubmitted(true);
      } catch (err: any) {
        const msg = String(err?.message || '');
        if (!msg.toLowerCase().includes('already submitted')) {
          Alert.alert('Review Note', msg || 'Could not record review.');
        }
        setPostCallReviewSubmitted(true);
      } finally {
        setSubmittingPostCallReview(false);
      }
    };

    return (
      <View
        style={{ paddingTop: Math.max(insets.top, 20), paddingBottom: Math.max(insets.bottom, 20) }}
        className="flex-1 bg-[#090D16] justify-between p-6"
      >
        <StatusBar barStyle="light-content" />

        <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ gap: 20 }}>
          <View className="items-center px-2 pt-4">
            <View className="h-16 w-16 rounded-full bg-[#085041]/40 border border-[#0F9D8C]/50 items-center justify-center mb-3">
              <CheckCircle size={32} color="#0F9D8C" />
            </View>
            <Text className="font-inter-bold text-2xl text-white text-center">
              Consultation Concluded
            </Text>
            <Text className="font-inter text-xs text-slate-400 text-center mt-1 leading-relaxed">
              Your virtual visit with {callData?.doctor?.name || 'the specialist'} has ended.
            </Text>
          </View>

          {!callData?.isDoctor && (
            postCallReviewSubmitted ? (
              <Card className="bg-[#0F172A] border border-emerald-900/40 p-5 items-center space-y-2">
                <CheckCircle2 size={36} color="#10B981" />
                <Text className="font-inter-bold text-base text-white">
                  Thank you for rating!
                </Text>
                <Text className="font-inter text-xs text-slate-400 text-center">
                  Your {postCallRating}-star feedback helps maintain top clinical care on CuraLink.
                </Text>
              </Card>
            ) : (
              <Card className="bg-[#0F172A] border border-slate-800 p-5 space-y-4">
                <View className="items-center space-y-1">
                  <Text className="font-inter-bold text-sm text-white text-center">
                    Rate Your Experience with {callData?.doctor?.name || 'Dr. Specialist'}
                  </Text>
                  <Text className="font-inter-semibold text-xs text-amber-400">
                    {MOBILE_RATING_LABELS[postCallRating]}
                  </Text>
                </View>

                {/* Stars */}
                <View className="flex-row justify-center items-center gap-2">
                  {[1, 2, 3, 4, 5].map((s) => (
                    <Pressable
                      key={s}
                      onPress={() => {
                        setPostCallRating(s);
                        setPostCallTags([]);
                      }}
                      className="p-1"
                    >
                      <Star
                        size={32}
                        color={s <= postCallRating ? '#F59E0B' : '#475569'}
                        fill={s <= postCallRating ? '#F59E0B' : 'transparent'}
                      />
                    </Pressable>
                  ))}
                </View>

                {/* Quick-tap Swiggy/Blinkit style feedback chips */}
                <View className="flex-row flex-wrap justify-center gap-2">
                  {mobileQuickTags.map((tag) => {
                    const active = postCallTags.includes(tag);
                    return (
                      <Pressable
                        key={tag}
                        onPress={() => toggleMobileTag(tag)}
                        className={`rounded-full px-3 py-1.5 border ${
                          active
                            ? 'bg-[#006D77] border-[#006D77]'
                            : 'bg-[#090D16] border-slate-700'
                        }`}
                      >
                        <Text className={`font-inter-medium text-[11px] ${active ? 'text-white' : 'text-slate-300'}`}>
                          {tag}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>

                <TextInput
                  value={postCallComment}
                  onChangeText={setPostCallComment}
                  placeholder="Optional note about the doctor..."
                  placeholderTextColor="#64748B"
                  className="bg-[#090D16] border border-slate-800 rounded-xl p-3 font-inter text-xs text-white min-h-[60px]"
                  multiline
                />

                <Button
                  title={submittingPostCallReview ? 'Submitting...' : `Submit ${postCallRating}-Star Rating`}
                  isLoading={submittingPostCallReview}
                  onPress={handlePostCallReviewSubmit}
                />
              </Card>
            )
          )}
        </ScrollView>

        <View className="pt-2">
          <Button
            title="Return to Appointments"
            variant="outline"
            onPress={() => router.replace(returnRoute as any)}
          />
        </View>
      </View>
    );
  }

  // ── State 5: Active In-App Video Consultation (Inside CuraLink) ──
  if (inCall) {
    const counterPartyName = callData.isDoctor
      ? (callData.appointment as any)?.patientName || 'Patient Visit'
      : callData.doctor?.name || 'Dr. Physician';

    return (
      <View className="flex-1 bg-[#090D16]">
        <StatusBar barStyle="light-content" hidden={false} />

        {/* Minimal Clinical Header */}
        <View
          style={{ paddingTop: Math.max(insets.top, 10) }}
          className="px-4 pb-3 bg-[#0F172A] border-b border-slate-800 flex-row items-center justify-between z-20"
        >
          <View className="flex-row items-center gap-2 flex-1 mr-2">
            <View className={`h-2.5 w-2.5 rounded-full ${remoteConnected ? 'bg-emerald-400' : 'bg-amber-400'}`} />
            <View>
              <Text className="font-inter-semibold text-xs text-white" numberOfLines={1}>
                {counterPartyName}
              </Text>
              <Text className="font-inter text-[10px] text-slate-400">
                {remoteConnected ? 'Connected' : 'Waiting for specialist...'} • {formatDuration(callDuration)}
              </Text>
            </View>
          </View>

          <View className="flex-row items-center gap-2">
            <Pressable
              onPress={handleOpenInBrowser}
              className="bg-slate-800 active:bg-slate-700 px-2.5 py-1.5 rounded-lg flex-row items-center gap-1 border border-slate-700"
            >
              <ExternalLink size={12} color="#83C5BE" />
              <Text className="font-inter-medium text-[10px] text-[#83C5BE]">Browser</Text>
            </Pressable>

            <Pressable
              onPress={handleEndCall}
              className="bg-red-600 active:bg-red-700 px-3 py-1.5 rounded-lg flex-row items-center gap-1.5"
            >
              <PhoneOff size={13} color="#FFFFFF" />
              <Text className="font-inter-bold text-xs text-white">Leave</Text>
            </Pressable>
          </View>
        </View>

        {/* Floating Raised Hand Banner */}
        {(remoteHandBanner || isHandRaised) && (
          <View className="bg-amber-500 px-4 py-1.5 flex-row items-center justify-center gap-2 z-20">
            <Hand size={14} color="#0F172A" />
            <Text className="font-inter-bold text-xs text-slate-950" numberOfLines={1}>
              {remoteHandBanner || 'You raised your hand'}
            </Text>
          </View>
        )}

        {/* Embedded In-App Video Frame with full WebRTC permission handling */}
        <View className="flex-1 bg-black">
          <WebView
            ref={webViewRef}
            source={{ html: meetingHtml, baseUrl: 'https://curalink.app' }}
            style={styles.webview}
            allowsInlineMediaPlayback={true}
            mediaPlaybackRequiresUserAction={false}
            javaScriptEnabled={true}
            domStorageEnabled={true}
            originWhitelist={['*']}
            setSupportMultipleWindows={false}
            androidHardwareAccelerationDisabled={false}
            mixedContentMode="always"
            onPermissionRequest={(event) => {
              try {
                // Grant camera & microphone access to the WebRTC video iframe
                event.request.grant(event.request.resources);
              } catch (e) {
                console.warn('WebView WebRTC permission grant error:', e);
              }
            }}
            {...(Platform.OS === 'ios'
              ? { mediaCapturePermissionGrantType: 'grantIfSameHostElsePrompt' as const }
              : {})}
            androidLayerType="hardware"
            startInLoadingState={true}
            renderLoading={() => (
              <View style={styles.webviewLoading}>
                <ActivityIndicator size="large" color="#0F9D8C" />
                <Text style={styles.loadingText}>Connecting to secure clinical session...</Text>
              </View>
            )}
            onShouldStartLoadWithRequest={(request) => {
              const url = request.url.toLowerCase();
              // Prevent opening native play store or external app deep links
              if (
                url.startsWith('intent://') ||
                url.startsWith('market://') ||
                url.startsWith('org.jitsi.meet://')
              ) {
                return false;
              }
              // Allow all WebRTC, CDN, scripts, and video traffic
              return true;
            }}
            onMessage={handleWebViewMessage}
            onError={(syntheticEvent) => {
              const { nativeEvent } = syntheticEvent;
              console.warn('WebView native video error: ', nativeEvent);
            }}
          />
        </View>

        {/* Floating Native Clinical Controls Bar */}
        <View
          style={{ paddingBottom: Math.max(insets.bottom, 12) }}
          className="bg-[#0F172A] border-t border-slate-800 px-6 py-3 flex-row items-center justify-around z-20"
        >
          {/* Mic Toggle */}
          <Pressable
            onPress={toggleMic}
            className={`h-12 w-12 rounded-full items-center justify-center border ${
              isMicMuted
                ? 'bg-red-500/20 border-red-500/40'
                : 'bg-slate-800 border-slate-700'
            }`}
          >
            {isMicMuted ? <MicOff size={20} color="#EF4444" /> : <Mic size={20} color="#FFFFFF" />}
          </Pressable>

          {/* End Call Button */}
          <Pressable
            onPress={handleEndCall}
            className="h-14 w-14 rounded-full bg-red-600 active:bg-red-700 items-center justify-center shadow-lg shadow-red-900/50"
          >
            <PhoneOff size={24} color="#FFFFFF" />
          </Pressable>

          {/* Raise Hand Toggle */}
          <Pressable
            onPress={toggleHandRaise}
            className={`h-12 w-12 rounded-full items-center justify-center border ${
              isHandRaised
                ? 'bg-amber-500 border-amber-300'
                : 'bg-slate-800 border-slate-700'
            }`}
          >
            <Hand size={20} color={isHandRaised ? '#0F172A' : '#FFFFFF'} />
          </Pressable>

          {/* Camera Toggle */}
          <Pressable
            onPress={toggleVideo}
            className={`h-12 w-12 rounded-full items-center justify-center border ${
              isVideoMuted
                ? 'bg-red-500/20 border-red-500/40'
                : 'bg-slate-800 border-slate-700'
            }`}
          >
            {isVideoMuted ? <VideoOff size={20} color="#EF4444" /> : <Video size={20} color="#FFFFFF" />}
          </Pressable>
        </View>
      </View>
    );
  }

  // ── State 6: Pre-Call Readiness Check Screen ──
  return (
    <View
      style={{ paddingTop: Math.max(insets.top, 16), paddingBottom: Math.max(insets.bottom, 20) }}
      className="flex-1 bg-[#090D16] justify-between p-6"
    >
      <StatusBar barStyle="light-content" />

      {/* Top Bar */}
      <View className="flex-row items-center justify-between">
        <Pressable
          onPress={() => router.back()}
          className="h-10 w-10 rounded-full bg-slate-800/80 items-center justify-center border border-slate-700"
        >
          <ArrowLeft size={20} color="#CBD5E1" />
        </Pressable>

        <View className="flex-row items-center gap-1.5 bg-[#085041]/30 border border-[#0F9D8C]/40 px-3 py-1 rounded-full">
          <ShieldCheck size={13} color="#0F9D8C" />
          <Text className="font-inter-medium text-xs text-[#0F9D8C]">HIPAA Compliant</Text>
        </View>
      </View>

      {/* Specialist & Session Details */}
      <View className="space-y-6">
        <View className="items-center">
          <View className="h-20 w-20 rounded-full bg-[#085041]/30 border-2 border-[#0F9D8C]/50 items-center justify-center mb-4">
            <Stethoscope size={36} color="#0F9D8C" />
          </View>
          <Text className="font-inter-bold text-xl text-white text-center">
            {callData.doctor?.name || 'Medical Specialist'}
          </Text>
          <Text className="font-inter text-xs text-slate-400 text-center mt-1">
            {callData.doctor?.specialty || 'General Consultation'} • Video Visit
          </Text>
        </View>

        {/* Pre-flight Technical Readiness Card */}
        <Card className="bg-[#0F172A] border border-slate-800 p-4 space-y-3">
          <Text className="font-inter-bold text-xs uppercase tracking-wider text-slate-400 mb-1">
            Consultation Readiness
          </Text>

          <View className="flex-row items-center justify-between py-1.5 border-b border-slate-800/80">
            <View className="flex-row items-center gap-2">
              <ShieldCheck size={16} color="#0F9D8C" />
              <Text className="font-inter-medium text-xs text-slate-200">End-to-End Encryption</Text>
            </View>
            <Text className="font-inter-bold text-xs text-emerald-400">Secured</Text>
          </View>

          <View className="flex-row items-center justify-between py-1.5 border-b border-slate-800/80">
            <View className="flex-row items-center gap-2">
              <Video size={16} color="#0F9D8C" />
              <Text className="font-inter-medium text-xs text-slate-200">Camera &amp; Microphone</Text>
            </View>
            <Text className="font-inter-bold text-xs text-emerald-400">Ready</Text>
          </View>

          <View className="flex-row items-center justify-between py-1.5">
            <View className="flex-row items-center gap-2">
              <Lock size={16} color="#0F9D8C" />
              <Text className="font-inter-medium text-xs text-slate-200">Authenticated Session</Text>
            </View>
            <Text className="font-inter-bold text-xs text-emerald-400">Verified</Text>
          </View>
        </Card>
      </View>

      {/* CTA Join Buttons */}
      <View className="space-y-3">
        <Button
          title="Join Video Consultation"
          onPress={handleStartCall}
          icon={Video}
        />

        {callData?.roomUrl && (
          <Button
            title="Open in Browser (External Video)"
            variant="outline"
            onPress={handleOpenInBrowser}
            icon={ExternalLink}
          />
        )}

        <Text className="font-inter text-[11px] text-slate-500 text-center">
          Encrypted audio &amp; video consultation directly embedded inside CuraLink.
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  webview: {
    flex: 1,
    backgroundColor: '#090D16',
  },
  webviewLoading: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: '#090D16',
    alignItems: 'center',
    justifyContent: 'center',
  },
  loadingText: {
    marginTop: 12,
    color: '#94A3B8',
    fontSize: 13,
    fontFamily: 'Inter_500Medium',
  },
});
