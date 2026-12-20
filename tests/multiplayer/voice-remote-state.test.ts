import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { VoiceChat } from '@/multiplayer/net/VoiceChat';

// Minimal fake peer connection: every method is a no-op, every property is settable.
class FakePC {
  constructor() {
    return new Proxy(this, {
      get: (t, k) => (k in t ? (t as Record<PropertyKey, unknown>)[k] : k === 'addTransceiver' ? () => ({ sender: { replaceTrack: async () => undefined } }) : async () => undefined),
      set: (t, k, v) => { (t as Record<PropertyKey, unknown>)[k] = v; return true; },
    });
  }
}

function makeVoice(): VoiceChat {
  return new VoiceChat({
    localId: () => 'z-local', // 'z-local' > 'a-remote', so the remote side is the initiator and we answer
    iceServers: () => [],
    sendSignal: () => undefined,
    getPeerPosition: () => null,
    getLocalPosition: () => null,
    onLocalState: () => undefined,
    PeerConnectionImpl: FakePC as never,
  });
}

describe('VoiceChat remote mic state', () => {
  beforeEach(() => {
    vi.stubGlobal('RTCPeerConnection', FakePC);
    vi.stubGlobal('document', { createElement: () => ({ setAttribute: () => undefined, pause: () => undefined, play: async () => undefined }) });
  });
  afterEach(() => vi.unstubAllGlobals());

  it('applies a state that arrived before the peer existed', () => {
    const v = makeVoice();
    v.setRemoteState('a-remote', 'live', 'party', false); // packet arrives first
    v.connectPeer('a-remote');
    expect(v.peerStates().find((p) => p.id === 'a-remote')?.mic).toBe('live');
  });

  it('keeps the state when the remote re-offers on a new link (peer is replaced)', async () => {
    const v = makeVoice();
    v.connectPeer('a-remote');
    v.setRemoteState('a-remote', 'live', 'near', false);
    await v.handleSignal('a-remote', { link: 'link-1', kind: 'offer', data: { sdp: 'v=0' } });
    expect(v.peerStates()[0]?.mic).toBe('live');
    await v.handleSignal('a-remote', { link: 'link-2', kind: 'offer', data: { sdp: 'v=0' } });
    const st = v.peerStates().find((p) => p.id === 'a-remote');
    expect(st?.mic).toBe('live');
    expect(st?.channel).toBe('near');
  });

  it('forgets a player who left so a stale state is not reused', () => {
    const v = makeVoice();
    v.connectPeer('a-remote');
    v.setRemoteState('a-remote', 'live', 'party', false);
    v.disconnectPeer('a-remote');
    v.connectPeer('a-remote');
    expect(v.peerStates()[0]?.mic).toBe('off');
  });
});
