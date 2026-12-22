import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowLeft, Camera, CameraOff, Mic, MicOff, Phone, PhoneOff, ScreenShare, Video, X } from "lucide-react";
import { toast } from "sonner";
import { trpc } from "@/lib/trpc";

export type CallPeer = { id: string; name: string; username: string };
export type ActiveCall = { id: string; mediaType: "audio" | "video"; status: "ringing" | "accepted"; direction: "incoming" | "outgoing"; peerId: string; peerName: string; createdAt: Date | string };

type Props = {
  open: boolean;
  userId: string;
  friends: CallPeer[];
  initialPeer?: CallPeer;
  activeCall?: ActiveCall;
  onClose: () => void;
};

type Phase = "choose" | "getting-ready" | "ringing" | "connecting" | "connected" | "ended";

function stopStream(stream: MediaStream | null) {
  stream?.getTracks().forEach((track) => track.stop());
}

export default function CallDialog({ open, userId, friends, initialPeer, activeCall, onClose }: Props) {
  const [peerId, setPeerId] = useState(initialPeer?.id ?? "");
  const [callId, setCallId] = useState<string | null>(null);
  const [mediaType, setMediaType] = useState<"audio" | "video">("video");
  const [phase, setPhase] = useState<Phase>("choose");
  const [localStream, setLocalStream] = useState<MediaStream | null>(null);
  const [remoteStream, setRemoteStream] = useState<MediaStream | null>(null);
  const [muted, setMuted] = useState(false);
  const [cameraEnabled, setCameraEnabled] = useState(true);
  const [sharing, setSharing] = useState(false);
  const [busy, setBusy] = useState(false);
  const peerConnection = useRef<RTCPeerConnection | null>(null);
  const callIdRef = useRef<string | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const remoteStreamRef = useRef<MediaStream | null>(null);
  const displayStreamRef = useRef<MediaStream | null>(null);
  const lastSignalId = useRef(0);
  const queuedCandidates = useRef<RTCIceCandidateInit[]>([]);
  const queuedLocalCandidates = useRef<RTCIceCandidateInit[]>([]);
  const remoteVideo = useRef<HTMLVideoElement>(null);
  const localVideo = useRef<HTMLVideoElement>(null);
  const remoteAudio = useRef<HTMLAudioElement>(null);
  const ringTimer = useRef<number | null>(null);
  const audioContext = useRef<AudioContext | null>(null);
  const utils = trpc.useUtils();

  const eventsQuery = trpc.community.calls.events.useQuery({ callId: callId ?? "", afterId: 0 }, {
    enabled: Boolean(callId), refetchInterval: 1100, refetchOnWindowFocus: true,
  });
  const startCall = trpc.community.calls.start.useMutation();
  const respondCall = trpc.community.calls.respond.useMutation();
  const sendCandidate = trpc.community.calls.candidate.useMutation();
  const endCall = trpc.community.calls.end.useMutation();

  const activePeer = friends.find((friend) => friend.id === peerId);
  const displayedPeer = activeCall ? { id: activeCall.peerId, name: activeCall.peerName, username: "" } : activePeer ?? initialPeer;
  const isIncoming = activeCall?.direction === "incoming" && activeCall.status === "ringing";

  const stopRinging = useCallback(() => {
    if (ringTimer.current !== null) window.clearInterval(ringTimer.current);
    ringTimer.current = null;
    void audioContext.current?.close().catch(() => undefined);
    audioContext.current = null;
  }, []);

  const stopMedia = useCallback(() => {
    peerConnection.current?.close();
    peerConnection.current = null;
    stopStream(localStreamRef.current);
    stopStream(remoteStreamRef.current);
    stopStream(displayStreamRef.current);
    localStreamRef.current = null;
    remoteStreamRef.current = null;
    displayStreamRef.current = null;
    setLocalStream(null);
    setRemoteStream(null);
    setSharing(false);
  }, []);

  const closeCall = useCallback(async () => {
    stopRinging();
    if (callIdRef.current) {
      try { await endCall.mutateAsync({ callId: callIdRef.current }); } catch { /* The call may already have ended. */ }
    }
    callIdRef.current = null;
    stopMedia();
    setCallId(null);
    setPhase("ended");
    void utils.community.calls.active.invalidate();
    onClose();
  }, [endCall, onClose, stopMedia, stopRinging, utils]);

  useEffect(() => {
    if (!open) return;
    if (activeCall) {
      if (callIdRef.current !== activeCall.id) {
        callIdRef.current = activeCall.id;
        setCallId(activeCall.id);
        setPeerId(activeCall.peerId);
        setMediaType(activeCall.mediaType);
        setPhase(activeCall.status === "ringing" ? (activeCall.direction === "incoming" ? "ringing" : "ringing") : "connecting");
        lastSignalId.current = 0;
        queuedCandidates.current = [];
      }
    } else if (initialPeer) {
      setPeerId(initialPeer.id);
      setCallId(null);
      callIdRef.current = null;
      setPhase("choose");
    }
  }, [activeCall?.id, activeCall?.status, initialPeer?.id, open]);

  useEffect(() => {
    if (!open || !isIncoming || phase !== "ringing" || typeof AudioContext === "undefined") return;
    try {
      const context = new AudioContext();
      audioContext.current = context;
      const chime = () => {
        if (context.state === "closed") return;
        const now = context.currentTime;
        for (const [offset, frequency] of [[0, 660], [0.16, 880]] as const) {
          const oscillator = context.createOscillator();
          const gain = context.createGain();
          oscillator.frequency.value = frequency;
          gain.gain.setValueAtTime(0.0001, now + offset);
          gain.gain.exponentialRampToValueAtTime(0.055, now + offset + 0.02);
          gain.gain.exponentialRampToValueAtTime(0.0001, now + offset + 0.15);
          oscillator.connect(gain).connect(context.destination);
          oscillator.start(now + offset);
          oscillator.stop(now + offset + 0.16);
        }
      };
      void context.resume().then(chime).catch(() => undefined);
      ringTimer.current = window.setInterval(chime, 2100);
    } catch { /* A browser may require another gesture before audio can ring. */ }
    return stopRinging;
  }, [isIncoming, open, phase, stopRinging]);

  useEffect(() => {
    if (localVideo.current) localVideo.current.srcObject = localStream;
    if (remoteVideo.current) remoteVideo.current.srcObject = remoteStream;
    if (remoteAudio.current) remoteAudio.current.srcObject = remoteStream;
  }, [localStream, remoteStream]);

  useEffect(() => {
    const updates = eventsQuery.data;
    if (!updates || !callId || callIdRef.current !== callId) return;
    if (updates.status === "accepted" && (phase === "ringing" || phase === "connecting")) setPhase("connecting");
    if (["ended", "declined", "missed"].includes(updates.status)) {
      stopRinging();
      stopMedia();
      setPhase("ended");
      callIdRef.current = null;
      setCallId(null);
      void utils.community.calls.active.invalidate();
      return;
    }
    for (const signal of updates.signals) {
      if (signal.id <= lastSignalId.current) continue;
      lastSignalId.current = signal.id;
      if (signal.senderId === userId || !signal.payload) continue;
      if (signal.kind === "answer") {
        try {
          const answer = JSON.parse(signal.payload) as RTCSessionDescriptionInit;
          void peerConnection.current?.setRemoteDescription(answer).then(async () => {
            for (const candidate of queuedCandidates.current.splice(0)) await peerConnection.current?.addIceCandidate(candidate);
          }).catch(() => undefined);
        } catch { toast.error("The other device sent an invalid call response."); }
      } else if (signal.kind === "candidate") {
        try {
          const candidate = JSON.parse(signal.payload) as RTCIceCandidateInit;
          if (peerConnection.current?.remoteDescription) void peerConnection.current.addIceCandidate(candidate).catch(() => undefined);
          else queuedCandidates.current.push(candidate);
        } catch { /* Ignore malformed ICE data; the peer connection will time out safely. */ }
      } else if (signal.kind === "hangup") {
        stopRinging();
        stopMedia();
        setPhase("ended");
        callIdRef.current = null;
        setCallId(null);
        void utils.community.calls.active.invalidate();
      }
    }
  }, [callId, eventsQuery.data, phase, stopMedia, stopRinging, userId, utils]);

  useEffect(() => () => {
    stopRinging();
    peerConnection.current?.close();
    stopStream(localStreamRef.current);
    stopStream(remoteStreamRef.current);
    stopStream(displayStreamRef.current);
  }, [stopRinging]);

  const askForMedia = async (kind: "audio" | "video") => {
    if (!navigator.mediaDevices?.getUserMedia) throw new Error("Camera and microphone calls need a secure browser context (HTTPS) and a supported browser.");
    try {
      return await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
        video: kind === "video" ? { width: { ideal: 1280 }, height: { ideal: 720 }, facingMode: "user" } : false,
      });
    } catch (error) {
      const name = (error as { name?: string })?.name;
      if (name === "NotAllowedError" || name === "PermissionDeniedError") throw new Error("Allow Forge to use your microphone" + (kind === "video" ? " and camera" : "") + " in your browser settings, then try again.");
      if (name === "NotFoundError" || name === "DevicesNotFoundError") throw new Error("No usable microphone or camera was found on this device.");
      throw error;
    }
  };

  const makePeerConnection = (stream: MediaStream) => {
    const pc = new RTCPeerConnection({ iceServers: [{ urls: "stun:stun.l.google.com:19302" }] });
    peerConnection.current = pc;
    for (const track of stream.getTracks()) pc.addTrack(track, stream);
    pc.ontrack = (event) => {
      const incoming = event.streams[0] ?? new MediaStream([event.track]);
      remoteStreamRef.current = incoming;
      setRemoteStream(incoming);
    };
    pc.onicecandidate = (event) => {
      if (!event.candidate) return;
      const callId = callIdRef.current;
      if (!callId || callId === "pending") queuedLocalCandidates.current.push(event.candidate.toJSON());
      else sendCandidate.mutate({ callId, candidate: JSON.stringify(event.candidate.toJSON()) });
    };
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === "connected") { stopRinging(); setPhase("connected"); }
      if (pc.connectionState === "failed") toast.error("This network couldn't connect the call. Try another network or contact the app admin about TURN support.");
    };
    return pc;
  };

  const beginCall = async (kind: "audio" | "video") => {
    if (!activePeer) { toast.error("Choose a friend to call."); return; }
    setBusy(true);
    setMediaType(kind);
    setPhase("getting-ready");
    try {
      const stream = await askForMedia(kind);
      localStreamRef.current = stream;
      setLocalStream(stream);
      queuedLocalCandidates.current = [];
      callIdRef.current = "pending";
      const pc = makePeerConnection(stream);
      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      const result = await startCall.mutateAsync({ calleeId: activePeer.id, mediaType: kind, offer: JSON.stringify(pc.localDescription) });
      callIdRef.current = result.id;
      setCallId(result.id);
      setPhase("ringing");
      for (const candidate of queuedLocalCandidates.current.splice(0)) {
        await sendCandidate.mutateAsync({ callId: result.id, candidate: JSON.stringify(candidate) });
      }
      void utils.community.calls.active.invalidate();
    } catch (error) {
      const failedCallId = callIdRef.current;
      if (failedCallId && failedCallId !== "pending") {
        try { await endCall.mutateAsync({ callId: failedCallId }); } catch { /* The row may already have ended. */ }
      }
      callIdRef.current = null;
      queuedLocalCandidates.current = [];
      stopMedia();
      setCallId(null);
      setPhase("choose");
      toast.error(error instanceof Error ? error.message : "Couldn't start the call.");
    } finally { setBusy(false); }
  };

  const answerCall = async () => {
    if (!callId || !eventsQuery.data) return;
    const offerSignal = eventsQuery.data.signals.find((signal) => signal.kind === "offer" && signal.payload);
    if (!offerSignal?.payload) { toast.error("The call offer hasn't arrived yet. Try again in a moment."); return; }
    setBusy(true);
    setPhase("getting-ready");
    try {
      const stream = await askForMedia(mediaType);
      localStreamRef.current = stream;
      setLocalStream(stream);
      const pc = makePeerConnection(stream);
      await pc.setRemoteDescription(JSON.parse(offerSignal.payload) as RTCSessionDescriptionInit);
      for (const candidate of queuedCandidates.current.splice(0)) await pc.addIceCandidate(candidate);
      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);
      await respondCall.mutateAsync({ callId, accept: true, answer: JSON.stringify(pc.localDescription) });
      setPhase("connecting");
      stopRinging();
      void utils.community.calls.active.invalidate();
    } catch (error) {
      stopMedia();
      setPhase("ringing");
      toast.error(error instanceof Error ? error.message : "Couldn't answer this call.");
    } finally { setBusy(false); }
  };

  const declineCall = async () => {
    if (!callId) { onClose(); return; }
    try { await respondCall.mutateAsync({ callId, accept: false }); } catch { /* The caller may already have hung up. */ }
    stopRinging();
    callIdRef.current = null;
    setCallId(null);
    setPhase("ended");
    void utils.community.calls.active.invalidate();
    onClose();
  };

  const toggleMute = () => {
    const next = !muted;
    localStream?.getAudioTracks().forEach((track) => { track.enabled = !next; });
    setMuted(next);
  };
  const toggleCamera = () => {
    const next = !cameraEnabled;
    localStream?.getVideoTracks().forEach((track) => { track.enabled = next; });
    setCameraEnabled(next);
  };
  const shareScreen = async () => {
    try {
      if (!navigator.mediaDevices?.getDisplayMedia || !peerConnection.current) throw new Error("Screen sharing is not available in this browser.");
      const display = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false });
      displayStreamRef.current = display;
      const track = display.getVideoTracks()[0];
      const sender = peerConnection.current.getSenders().find((item) => item.track?.kind === "video");
      if (sender) await sender.replaceTrack(track);
      else peerConnection.current.addTrack(track, display);
      setSharing(true);
      track.addEventListener("ended", () => {
        displayStreamRef.current = null;
        const cameraTrack = localStream?.getVideoTracks()[0];
        const videoSender = peerConnection.current?.getSenders().find((item) => item.track?.kind === "video");
        if (videoSender) void videoSender.replaceTrack(cameraTrack ?? null).catch(() => undefined);
        setSharing(false);
      }, { once: true });
    } catch (error) { if ((error as { name?: string })?.name !== "NotAllowedError") toast.error(error instanceof Error ? error.message : "Couldn't share the screen."); }
  };

  if (!open) return null;
  const waitingIncoming = activeCall?.direction === "incoming" && activeCall.status === "ringing";
  const title = phase === "connected" ? (mediaType === "video" ? "Video call" : "Voice call") : waitingIncoming ? "Incoming call" : phase === "ringing" ? "Calling…" : phase === "connecting" ? "Connecting…" : phase === "ended" ? "Call ended" : "Call a friend";

  return <div className="modal-backdrop call-backdrop" onMouseDown={(event) => event.target === event.currentTarget && !busy && void closeCall()}>
    <section className={`call-window${phase === "connected" ? " call-connected" : ""}`} role="dialog" aria-modal="true" aria-label={title}>
      <header className="call-window-head"><div><small>{waitingIncoming ? "THEY'RE CALLING" : "FORGE CALL"}</small><h2>{title}</h2></div><button className="icon-button" aria-label="Close call" disabled={busy} onClick={() => void closeCall()}><X size={18} /></button></header>
      {phase === "choose" || phase === "getting-ready" && !callId ? <div className="call-setup">
        <p>Calls go directly between you and an accepted Forge friend. Allow your browser to use the devices you want to call with.</p>
        <label className="form-label">Call a friend<select value={peerId} onChange={(event) => setPeerId(event.target.value)} disabled={Boolean(initialPeer)}><option value="">Choose a friend</option>{friends.map((friend) => <option key={friend.id} value={friend.id}>{friend.name} (@{friend.username})</option>)}</select></label>
        {!friends.length && <p className="call-note">Add and accept a friend before starting a call.</p>}
        <div className="call-start-options"><button className="button button-primary" disabled={busy || !activePeer} onClick={() => void beginCall("video")}><Video size={16} />{busy ? "Preparing…" : "Video call"}</button><button className="button button-outline" disabled={busy || !activePeer} onClick={() => void beginCall("audio")}><Phone size={15} />Voice call</button></div>
        <p className="call-note">Camera/mic permission is requested only when you start. Calls work best on a stable network; some networks require TURN relay support.</p>
      </div> : <>
        <div className={`call-stage${mediaType === "audio" ? " audio-stage" : ""}`}>
          <audio ref={remoteAudio} autoPlay playsInline />
          {remoteStream?.getVideoTracks().length ? <video ref={remoteVideo} autoPlay muted playsInline className="remote-video" /> : <div className="call-person"><span className="call-initial">{displayedPeer?.name?.slice(0, 1).toUpperCase() ?? "?"}</span><strong>{displayedPeer?.name ?? "Forge friend"}</strong><span>{phase === "connected" ? "On the call" : waitingIncoming ? "Incoming" : phase === "ringing" ? "Ringing" : "Waiting for them to join"}</span></div>}
          {localStream?.getVideoTracks().length ? <video ref={localVideo} autoPlay muted playsInline className="local-video" /> : null}
          {phase === "connected" && <span className="call-duration-label">Connected directly peer-to-peer</span>}
          {sharing && <span className="sharing-state">Your screen is being shared</span>}
        </div>
        {waitingIncoming ? <div className="incoming-actions"><button className="button button-danger" disabled={busy} onClick={() => void declineCall()}><PhoneOff size={16} />Decline</button><button className="button button-accept-call" disabled={busy} onClick={() => void answerCall()}><Phone size={16} />{busy ? "Joining…" : "Answer"}</button></div> : <div className="call-controls">
          <button className={`round-control${muted ? " control-off" : ""}`} title={muted ? "Turn microphone on" : "Mute microphone"} onClick={toggleMute} disabled={!localStream}>{muted ? <MicOff size={18} /> : <Mic size={18} />}<span>{muted ? "Muted" : "Mute"}</span></button>
          {mediaType === "video" && <button className={`round-control${!cameraEnabled ? " control-off" : ""}`} title={cameraEnabled ? "Turn camera off" : "Turn camera on"} onClick={toggleCamera} disabled={!localStream}>{cameraEnabled ? <Camera size={18} /> : <CameraOff size={18} />}<span>Camera</span></button>}
          {phase === "connected" && <button className="round-control" title="Share your screen" onClick={() => void shareScreen()}><ScreenShare size={18} /><span>Share</span></button>}
          <button className="round-control hangup-control" title="End call" onClick={() => void closeCall()}><PhoneOff size={18} /><span>End</span></button>
        </div>}
      </>}
      <footer className="call-window-foot"><span><i className={phase === "connected" ? "is-connected" : ""} />{phase === "connected" ? "Connected" : waitingIncoming ? "Incoming call" : "1-to-1 call · peer-to-peer"}</span><span>{displayedPeer?.name ?? "Only accepted friends can be called."}</span></footer>
    </section>
  </div>;
}
