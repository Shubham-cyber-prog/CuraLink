import { signalingService } from '../../src/services/signaling.service';

describe('Consultation WebRTC Signaling Service Tests', () => {
  const apptId = 'apt-webrtc-room-1';

  afterEach(() => {
    signalingService.removePeer(apptId, 'doc-peer-1');
    signalingService.removePeer(apptId, 'pat-peer-1');
  });

  it('should generate and verify consultation room signaling tokens', () => {
    const token = signalingService.generateRoomToken({
      id: 'user-doc-1',
      email: 'dr.priya@curalink.health',
      role: 'DOCTOR',
      name: 'Dr. Priya Sharma',
      appointmentId: apptId,
    });

    const decoded = signalingService.verifyRoomToken(token);
    expect(decoded.id).toBe('user-doc-1');
    expect(decoded.role).toBe('DOCTOR');
    expect(decoded.name).toBe('Dr. Priya Sharma');
    expect(decoded.appointmentId).toBe(apptId);
  });

  it('should track peer presence, update media state, and isolate peers cleanly', () => {
    signalingService.upsertPeer(apptId, {
      peerId: 'doc-peer-1',
      userId: 'user-doc-1',
      name: 'Dr. Priya Sharma',
      role: 'DOCTOR',
      micOn: true,
      cameraOn: true,
      isScreenSharing: false,
    });

    signalingService.upsertPeer(apptId, {
      peerId: 'pat-peer-1',
      userId: 'user-pat-1',
      name: 'Subham Nayak',
      role: 'PATIENT',
      micOn: false,
      cameraOn: true,
      isScreenSharing: false,
    });

    const peersSeenByPatient = signalingService.getPeers(apptId, 'pat-peer-1');
    expect(peersSeenByPatient).toHaveLength(1);
    expect(peersSeenByPatient[0].peerId).toBe('doc-peer-1');

    const updated = signalingService.updatePeerMedia(apptId, 'pat-peer-1', {
      micOn: true,
      isScreenSharing: true,
    });
    expect(updated?.micOn).toBe(true);
    expect(updated?.isScreenSharing).toBe(true);
  });

  it('should enqueue and drain targeted WebRTC SDP offers and ICE candidates', () => {
    signalingService.upsertPeer(apptId, {
      peerId: 'doc-peer-1',
      userId: 'user-doc-1',
      name: 'Dr. Priya Sharma',
      role: 'DOCTOR',
      micOn: true,
      cameraOn: true,
      isScreenSharing: false,
    });

    signalingService.upsertPeer(apptId, {
      peerId: 'pat-peer-1',
      userId: 'user-pat-1',
      name: 'Subham Nayak',
      role: 'PATIENT',
      micOn: true,
      cameraOn: true,
      isScreenSharing: false,
    });

    signalingService.enqueueSignal(apptId, {
      targetPeerId: 'pat-peer-1',
      type: 'offer',
      fromPeerId: 'doc-peer-1',
      fromUserId: 'user-doc-1',
      fromName: 'Dr. Priya Sharma',
      fromRole: 'DOCTOR',
      payload: { sdp: { type: 'offer', sdp: 'v=0...' } },
    });

    // Doctor queue should stay empty
    expect(signalingService.drainSignals(apptId, 'doc-peer-1')).toHaveLength(0);

    // Patient receives and drains signal
    const patSignals = signalingService.drainSignals(apptId, 'pat-peer-1');
    expect(patSignals).toHaveLength(1);
    expect(patSignals[0].type).toBe('offer');
    expect(patSignals[0].fromPeerId).toBe('doc-peer-1');

    // Draining again yields empty array
    expect(signalingService.drainSignals(apptId, 'pat-peer-1')).toHaveLength(0);
  });
});
