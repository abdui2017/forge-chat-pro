import { useEffect, useMemo, useRef, useState } from "react";
import {
  Activity, ArrowLeft, ArrowRight, BellRing, Check, ChevronDown, ChevronRight,
  CircleHelp, Gamepad2, Hash, LogOut, MessageCircle, Plus,
  Radio, Search, Send, Shield, Users, X,
} from "lucide-react";
import { toast } from "sonner";
import { authClient } from "@/lib/auth-client";
import { toAuthEmailAddress } from "@/lib/auth-identifier";
import { trpc } from "@/lib/trpc";
import CallDialog, { type ActiveCall, type CallPeer } from "@/components/CallDialog";

type User = { id: string; name: string; username: string; role: "admin" | "member" };
type DirectThread = { id: string; peer: { id: string; name: string; username: string } };
type Area = "chat" | "friends" | "moderation" | "games";
const channels = ["general", "lounge", "ideas"];
const emojiChoices = ["✨", "😂", "❤️", "🔥", "👀", "🙌", "🥳", "👋", "💜", "🎮"];

function initials(name: string) {
  return name.trim().split(/\s+/).slice(0, 2).map((part) => part[0]?.toUpperCase() ?? "?").join("");
}
function avatarColor(seed: string) {
  let hash = 0;
  for (const char of seed) hash = (hash * 31 + char.charCodeAt(0)) | 0;
  return ["#386a55", "#b25d43", "#466d83", "#89614d", "#855c69", "#61734f"][Math.abs(hash) % 6];
}
function timeLabel(value: Date | string) {
  return new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(new Date(value));
}
function vapidKeyBytes(value: string) {
  const padding = "=".repeat((4 - value.length % 4) % 4);
  const raw = atob(value.replace(/-/g, "+").replace(/_/g, "/") + padding);
  return Uint8Array.from(raw, (character) => character.charCodeAt(0));
}
function Avatar({ name, seed, small = false }: { name: string; seed: string; small?: boolean }) {
  return <span className={`avatar${small ? " avatar-small" : ""}`} style={{ backgroundColor: avatarColor(seed) }}>{initials(name)}</span>;
}
function AuthScreen() {
  const session = authClient.useSession();
  const [mode, setMode] = useState<"signin" | "signup">("signup");
  const [name, setName] = useState("");
  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const signup = authClient.signUp.email as unknown as (input: { name: string; email: string; password: string; username: string }) => Promise<{ error?: { message?: string } }>;
  const signin = authClient.signIn.email as unknown as (input: { email: string; password: string }) => Promise<{ error?: { message?: string } }>;

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy(true);
    try {
      const authEmail = await toAuthEmailAddress(email);
      const result = mode === "signup"
        ? await signup({ name: name.trim(), username: username.trim().toLowerCase(), email: authEmail, password })
        : await signin({ email: authEmail, password });
      if (result?.error) throw new Error(result.error.message || "Couldn't sign in. Please check your details.");
      await session.refetch();
      toast.success(mode === "signup" ? "Your Forge account is ready." : "You're signed in.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Couldn't complete that request.");
    } finally { setBusy(false); }
  };

  return <main className="auth-page">
    <section className="auth-card">
      <div className="brand-lockup"><span className="brand-mark">f</span><div><b>Forge Chat Pro</b><small>FOR THE FOLKS YOU KNOW</small></div></div>
      <div className="auth-copy"><span className="eyebrow">A PLACE FOR YOUR PEOPLE</span><h1>{mode === "signup" ? "Make yourself at home." : "Good to have you back."}</h1><p>Make an account, bring in friends, and keep the conversation in one place.</p></div>
      <div className="auth-tabs"><button className={mode === "signup" ? "selected" : ""} onClick={() => setMode("signup")}>Create account</button><button className={mode === "signin" ? "selected" : ""} onClick={() => setMode("signin")}>Sign in</button></div>
      <form onSubmit={submit} className="auth-form">
        {mode === "signup" && <>
          <label>Display name<input required maxLength={120} autoComplete="name" value={name} onChange={(event) => setName(event.target.value)} placeholder="How people will know you" /></label>
          <label>Username<input required minLength={2} maxLength={32} pattern="[A-Za-z0-9_.-]+" autoComplete="username" value={username} onChange={(event) => setUsername(event.target.value)} placeholder="yourname" /><small>Letters, numbers, dots, dashes, and underscores.</small></label>
        </>}
        <label>Email or sign-in ID<input type="text" inputMode="email" required maxLength={320} autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} placeholder="you@example.com or any ID" /><small>Use any text; enter the same ID next time you sign in.</small></label>
        <label>Password<input type="password" required minLength={10} maxLength={128} autoComplete={mode === "signup" ? "new-password" : "current-password"} value={password} onChange={(event) => setPassword(event.target.value)} placeholder="At least 10 characters" /></label>
        <button className="button button-primary auth-submit" disabled={busy}>{busy ? "One moment…" : mode === "signup" ? "Create your account" : "Sign in"}<ArrowRight size={16} /></button>
      </form>
      <div className="auth-footnote"><Shield size={15} /><span>Forge uses its own accounts and never sends verification email. A non-email entry is only a sign-in ID. On a fresh installation, the first account becomes the app admin—keep the app private until you create it.</span></div>
    </section>
  </main>;
}

function MemoryGame() {
  const cards = ["🌙", "🍄", "🌈", "🌙", "🎧", "🍄", "🪴", "🎧", "🪐", "🪴", "🪐", "🌈"];
  const [flipped, setFlipped] = useState<number[]>([]);
  const [matched, setMatched] = useState<number[]>([]);
  const [moves, setMoves] = useState(0);
  const [busy, setBusy] = useState(false);
  const turn = (index: number) => {
    if (busy || flipped.includes(index) || matched.includes(index)) return;
    const next = [...flipped, index]; setFlipped(next);
    if (next.length === 2) {
      setMoves((count) => count + 1); setBusy(true);
      if (cards[next[0]] === cards[next[1]]) { setMatched((old) => [...old, ...next]); setFlipped([]); setBusy(false); }
      else window.setTimeout(() => { setFlipped([]); setBusy(false); }, 700);
    }
  };
  return <section className="page-panel game-panel"><div className="section-title"><div><span className="eyebrow">TAKE A BREATHER</span><h1>Little Memory Garden</h1><p>A tiny solo game while your people trickle in.</p></div><button className="button button-quiet" onClick={() => { setFlipped([]); setMatched([]); setMoves(0); setBusy(false); }}>Start over</button></div><div className="memory-board">{cards.map((card, index) => <button key={index} className={`memory-card${flipped.includes(index) || matched.includes(index) ? " revealed" : ""}${matched.includes(index) ? " matched" : ""}`} onClick={() => turn(index)}>{flipped.includes(index) || matched.includes(index) ? card : "✦"}</button>)}</div><p className="game-score">{moves} moves · {matched.length / 2} of 6 pairs {matched.length === 12 ? "· Lovely work!" : ""}</p></section>;
}

export default function Home() {
  const session = authClient.useSession();
  const user = session.data?.user as unknown as (User & { email: string }) | undefined;
  const loggedIn = Boolean(user?.id);
  const utils = trpc.useUtils();
  const [area, setArea] = useState<Area>("chat");
  const [spaceId, setSpaceId] = useState<string | null>(null);
  const [channel, setChannel] = useState("general");
  const [direct, setDirect] = useState<DirectThread | null>(null);
  const [draft, setDraft] = useState("");
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [friendOpen, setFriendOpen] = useState(false);
  const [serverName, setServerName] = useState("");
  const [serverDescription, setServerDescription] = useState("");
  const [joinMode, setJoinMode] = useState<"everyone" | "selected">("everyone");
  const [invitedIds, setInvitedIds] = useState<string[]>([]);
  const [newFriend, setNewFriend] = useState("");
  const [search, setSearch] = useState("");
  const [callOpen, setCallOpen] = useState(false);
  const [callPeer, setCallPeer] = useState<CallPeer | null>(null);
  const [pushEnabled, setPushEnabled] = useState(false);
  const [showProfileMenu, setShowProfileMenu] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const messageEndRef = useRef<HTMLDivElement>(null);
  const isAdmin = user?.role === "admin";

  const spacesQuery = trpc.community.spaces.list.useQuery(undefined, { enabled: loggedIn, staleTime: 5000 });
  const peopleQuery = trpc.community.users.useQuery(undefined, { enabled: loggedIn, staleTime: 15000 });
  const friendsQuery = trpc.community.friends.list.useQuery(undefined, { enabled: loggedIn, staleTime: 5000 });
  const pendingQuery = trpc.community.friends.pending.useQuery(undefined, { enabled: loggedIn, staleTime: 5000 });
  const dmsQuery = trpc.community.dms.list.useQuery(undefined, { enabled: loggedIn, staleTime: 5000 });
  const activeCallsQuery = trpc.community.calls.active.useQuery(undefined, { enabled: loggedIn, refetchInterval: 2200, refetchOnWindowFocus: true });
  const spaces = spacesQuery.data ?? [];
  const activeSpaceId = spaceId && spaces.some((space) => space.id === spaceId) ? spaceId : spaces[0]?.id ?? null;
  const activeSpace = spaces.find((space) => space.id === activeSpaceId);
  const membersQuery = trpc.community.spaces.members.useQuery({ spaceId: activeSpaceId ?? "" }, { enabled: loggedIn && Boolean(activeSpaceId), staleTime: 5000 });
  const canModerate = isAdmin || activeSpace?.role === "owner" || activeSpace?.role === "moderator";
  const channelMessagesQuery = trpc.community.spaces.messages.useQuery({ spaceId: activeSpaceId ?? "", channel }, {
    enabled: loggedIn && Boolean(activeSpaceId) && !direct,
    refetchInterval: 4000,
  });
  const dmMessagesQuery = trpc.community.dms.messages.useQuery({ threadId: direct?.id ?? "" }, { enabled: loggedIn && Boolean(direct), refetchInterval: 4000 });
  const auditQuery = trpc.community.spaces.audit.useQuery({ spaceId: activeSpaceId ?? "", limit: 100 }, { enabled: loggedIn && area === "moderation" && canModerate && Boolean(activeSpaceId) });
  const createSpace = trpc.community.spaces.create.useMutation({
    onSuccess: async (result) => { await utils.community.spaces.list.invalidate(); setSpaceId(result.id); setDirect(null); setArea("chat"); setCreateOpen(false); setServerName(""); setServerDescription(""); setInvitedIds([]); toast.success("Your server is ready."); },
    onError: (error) => toast.error(error.message),
  });
  const sendSpaceMessage = trpc.community.spaces.send.useMutation({ onSuccess: () => { void channelMessagesQuery.refetch(); setDraft(""); setEmojiOpen(false); }, onError: (error) => toast.error(error.message) });
  const sendDirectMessage = trpc.community.dms.send.useMutation({ onSuccess: () => { void dmMessagesQuery.refetch(); void dmsQuery.refetch(); setDraft(""); setEmojiOpen(false); }, onError: (error) => toast.error(error.message) });
  const requestFriend = trpc.community.friends.request.useMutation({ onSuccess: async () => { await pendingQuery.refetch(); setFriendOpen(false); setNewFriend(""); toast.success("Friend request sent."); }, onError: (error) => toast.error(error.message) });
  const respondFriend = trpc.community.friends.respond.useMutation({ onSuccess: async () => { await Promise.all([friendsQuery.refetch(), pendingQuery.refetch()]); }, onError: (error) => toast.error(error.message) });
  const openDm = trpc.community.dms.open.useMutation({ onSuccess: async (thread) => { setDirect(thread); setArea("chat"); await utils.community.dms.list.invalidate(); }, onError: (error) => toast.error(error.message) });
  const moderateMember = trpc.community.spaces.ban.useMutation({ onSuccess: async () => { await Promise.all([membersQuery.refetch(), auditQuery.refetch()]); toast.success("Server membership updated."); }, onError: (error) => toast.error(error.message) });
  const savePushSubscription = trpc.community.push.save.useMutation();
  const removePushSubscription = trpc.community.push.remove.useMutation();
  const people = peopleQuery.data ?? [];
  const friends = friendsQuery.data ?? [];
  const members = membersQuery.data ?? [];
  const filteredPeople = useMemo(() => people.filter((person) => `${person.name} ${person.username}`.toLowerCase().includes(search.toLowerCase())), [people, search]);
  const incomingCall = activeCallsQuery.data?.find((call) => call.direction === "incoming" && call.status === "ringing") as ActiveCall | undefined;

  useEffect(() => { messageEndRef.current?.scrollIntoView({ behavior: "smooth" }); }, [channelMessagesQuery.data, dmMessagesQuery.data]);
  useEffect(() => {
    if (!loggedIn || !("serviceWorker" in navigator) || !("PushManager" in window)) return;
    let cancelled = false;
    navigator.serviceWorker.register("/sw.js").then(async (registration) => {
      await navigator.serviceWorker.ready;
      const subscription = await registration.pushManager.getSubscription();
      if (!subscription) return false;
      const json = subscription.toJSON();
      if (!json.endpoint || !json.keys?.p256dh || !json.keys.auth) return false;
      await savePushSubscription.mutateAsync({ endpoint: json.endpoint, keys: { p256dh: json.keys.p256dh, auth: json.keys.auth } });
      return true;
    }).then((enabled) => { if (!cancelled) setPushEnabled(enabled); }).catch(() => { if (!cancelled) setPushEnabled(false); });
    return () => { cancelled = true; };
  }, [loggedIn, user?.id]);
  useEffect(() => {
    if (incomingCall) { setCallPeer(null); setCallOpen(true); }
  }, [incomingCall?.id]);

  if (session.isPending) return <main className="auth-page"><section className="auth-card auth-loading"><span className="brand-mark">f</span><p>Getting Forge ready…</p></section></main>;
  if (!loggedIn || !user) return <AuthScreen />;

  const startDirect = (person: { id: string; name: string; username: string }) => openDm.mutate({ userId: person.id });
  const send = () => {
    const body = draft.trim(); if (!body) return;
    if (direct) sendDirectMessage.mutate({ threadId: direct.id, body });
    else if (activeSpaceId) sendSpaceMessage.mutate({ spaceId: activeSpaceId, channel, body });
    else toast.error("Create or join a server before sending a message.");
  };
  const createServer = () => {
    if (!serverName.trim()) return;
    if (joinMode === "selected" && !invitedIds.length) { toast.error("Select at least one account."); return; }
    createSpace.mutate({ name: serverName.trim(), description: serverDescription.trim(), joinMode, inviteUserIds: joinMode === "selected" ? invitedIds : [] });
  };
  const toggleCallAlerts = async () => {
    try {
      if (!("serviceWorker" in navigator) || !("PushManager" in window) || typeof Notification === "undefined") throw new Error("This browser can't receive web push alerts. Try a supported browser or installed app.");
      if (Notification.permission !== "granted") {
        const permission = await Notification.requestPermission();
        if (permission !== "granted") throw new Error("Allow Forge notifications in your browser or device settings to receive call alerts.");
      }
      const registration = await navigator.serviceWorker.register("/sw.js");
      await navigator.serviceWorker.ready;
      const existing = await registration.pushManager.getSubscription();
      if (existing && pushEnabled) {
        await removePushSubscription.mutateAsync({ endpoint: existing.endpoint });
        await existing.unsubscribe();
        setPushEnabled(false);
        toast.success("Call alerts are off on this device.");
        return;
      }
      const { publicKey } = await utils.community.push.publicKey.fetch();
      const subscription = existing ?? await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: vapidKeyBytes(publicKey) });
      const json = subscription.toJSON();
      if (!json.endpoint || !json.keys?.p256dh || !json.keys.auth) throw new Error("This browser returned an incomplete push subscription.");
      await savePushSubscription.mutateAsync({ endpoint: json.endpoint, keys: { p256dh: json.keys.p256dh, auth: json.keys.auth } });
      setPushEnabled(true);
      toast.success("This device will show Forge call alerts.");
    } catch (error) { toast.error(error instanceof Error ? error.message : "Couldn't set up call alerts on this device."); }
  };
  const currentMessages = direct ? (dmMessagesQuery.data ?? []) : (channelMessagesQuery.data ?? []).slice().reverse();

  return <main className="app-shell">
    <aside className="icon-rail">
      <button className="brand-mark" title="Forge Chat Pro" onClick={() => { setArea("chat"); setDirect(null); }}><span>f</span></button>
      <span className="rail-separator" />
      <button className={`rail-button${area === "chat" ? " active" : ""}`} title="Chat" onClick={() => setArea("chat")}><MessageCircle size={19} /></button>
      <button className={`rail-button${area === "friends" ? " active" : ""}`} title="Friends" onClick={() => setArea("friends")}><Users size={19} /></button>
      <button className={`rail-button${area === "games" ? " active" : ""}`} title="Games" onClick={() => setArea("games")}><Gamepad2 size={19} /></button>
      {canModerate && <button className={`rail-button${area === "moderation" ? " active" : ""}`} title="Moderation" onClick={() => setArea("moderation")}><Shield size={19} /></button>}
      <span className="rail-spacer" />
      <button className="rail-button" title="Help" onClick={() => toast("Questions? Ask your Forge app admin.")}><CircleHelp size={18} /></button>
      <button className="rail-avatar" title={user.name} onClick={() => setShowProfileMenu((value) => !value)}><Avatar name={user.name} seed={user.id} /></button>
    </aside>

    <aside className="sidebar">
      <div className="sidebar-brand"><span className="brand-mark small">f</span><div><b>Forge Chat Pro</b><small>YOUR COMMUNITY SPACE</small></div><button className={`icon-button${pushEnabled ? " alert-enabled" : ""}`} title={pushEnabled ? "Turn off call alerts on this device" : "Enable call alerts on this device"} aria-label={pushEnabled ? "Turn off call alerts on this device" : "Enable call alerts on this device"} onClick={() => void toggleCallAlerts()}><BellRing size={17} /></button></div>
      <div className="sidebar-scroll">
        <div className="sidebar-section"><div className="section-heading"><span>YOUR SERVERS</span>{isAdmin && <button className="icon-button compact" title="Create server" onClick={() => setCreateOpen(true)}><Plus size={16} /></button>}</div>
          {spacesQuery.isLoading && <p className="quiet-note">Loading servers…</p>}
          {!spacesQuery.isLoading && spaces.length === 0 && <div className="empty-sidebar">{isAdmin ? <><span>No servers yet.</span><button onClick={() => setCreateOpen(true)}>Create your first one <ArrowRight size={13} /></button></> : <span>No servers yet. Ask an app admin to invite you.</span>}</div>}
          {spaces.map((space) => <button key={space.id} className={`sidebar-item${activeSpaceId === space.id && !direct ? " selected" : ""}`} onClick={() => { setSpaceId(space.id); setDirect(null); setChannel("general"); setArea("chat"); }}><span className="space-symbol" style={{ backgroundColor: avatarColor(space.id) }}>{space.name[0]?.toUpperCase()}</span><span className="sidebar-item-label">{space.name}</span><ChevronDown size={14} className="sidebar-chevron" /></button>)}
        </div>
        {activeSpace && <div className="sidebar-section channel-section"><div className="section-heading"><span>CHANNELS</span></div>{channels.map((item) => <button key={item} className={`channel-item${!direct && channel === item ? " selected" : ""}`} onClick={() => { setDirect(null); setChannel(item); setArea("chat"); }}><Hash size={15} />{item}</button>)}
          <button className="channel-item voice-item" onClick={() => { setCallPeer(null); setCallOpen(true); }}><Radio size={15} />Call a friend</button>
        </div>}
        <div className="sidebar-section dm-section"><div className="section-heading"><span>DIRECT MESSAGES</span><button className="icon-button compact" title="Add a friend" onClick={() => setFriendOpen(true)}><Plus size={16} /></button></div>
          {dmsQuery.data?.map((thread) => thread.peer && <button key={thread.id} className={`dm-item${direct?.id === thread.id ? " selected" : ""}`} onClick={() => { setDirect({ id: thread.id, peer: thread.peer! }); setArea("chat"); }}><Avatar small name={thread.peer.name} seed={thread.peer.id} /><span>{thread.peer.name}</span></button>)}
          {!dmsQuery.isLoading && !dmsQuery.data?.length && <p className="quiet-note">Accepted friends appear here.</p>}
        </div>
      </div>
      {showProfileMenu && <div className="profile-popover"><div className="profile-summary"><Avatar name={user.name} seed={user.id} /><div><b>{user.name}</b><small>@{user.username}</small></div></div><div className="profile-role">{isAdmin ? "App admin" : "Member"}</div><button onClick={() => { authClient.signOut().then(() => { setShowProfileMenu(false); void session.refetch(); }); }}><LogOut size={15} />Sign out</button></div>}
      <div className="sidebar-profile"><Avatar name={user.name} seed={user.id} /><div><b>{user.name}</b><span>@{user.username} · {isAdmin ? "Admin" : "Member"}</span></div><button className="icon-button" title="Account menu" onClick={() => setShowProfileMenu((value) => !value)}><ChevronDown size={16} /></button></div>
    </aside>

    <section className="workspace">
      <header className="topbar"><div className="breadcrumbs"><span className="crumb-brand">Forge</span><ChevronRight size={14} /><b>{area === "friends" ? "Friends" : area === "moderation" ? "Moderation" : area === "games" ? "Play together" : direct?.peer.name ?? activeSpace?.name ?? "Chat"}</b>{area === "chat" && <><ChevronRight size={14} /><span>{direct ? "Direct message" : <><Hash size={13} />{channel}</>}</span></>}</div><div className="top-actions"><span className="session-badge"><i />Signed in</span><button className="button button-outline" onClick={() => setFriendOpen(true)}><Plus size={15} />Add friend</button>{isAdmin && <button className="button button-primary" onClick={() => setCreateOpen(true)}><Plus size={15} />Create server</button>}</div></header>
      <div className="workspace-content">
        {area === "chat" && <>
          <section className="chat-column">
            <div className="chat-header"><div className="chat-title"><span className="chat-hash">{direct ? <MessageCircle size={19} /> : <Hash size={20} />}</span><div><h1>{direct?.peer.name ?? channel}</h1><p>{direct ? `Private conversation with @${direct.peer.username}` : activeSpace ? `${activeSpace.name} · ${activeSpace.description}` : "Your servers and conversations will show up here."}</p></div></div><div className="chat-header-actions">{activeSpace && <span className="member-count"><Users size={15} />{members.length}</span>}<button className="button button-outline" disabled={!friends.length} onClick={() => { setCallPeer(direct?.peer ?? null); setCallOpen(true); }}><Radio size={15} />Call a friend</button>{canModerate && activeSpace && <button className="icon-button" title="Moderation" onClick={() => setArea("moderation")}><Shield size={17} /></button>}</div></div>
            {activeSpace || direct ? <>
              <div className="chat-disclosure"><Shield size={15} /><span>Messages keep their sender and timestamp. Server owners and moderators can review server history.</span></div>
              <div className="message-list">
                {currentMessages.length === 0 && <div className="empty-chat"><div className="empty-chat-icon"><MessageCircle size={22} /></div><h2>{direct ? `Start a conversation with ${direct.peer.name}.` : `Say hello in #${channel}.`}</h2><p>There are no messages here yet. Your message will be visible to the conversation members.</p></div>}
                {currentMessages.map((message) => <article className="message-row" key={message.id}><Avatar name={message.name} seed={message.userId} /><div className="message-body"><div className="message-meta"><b>{message.name}</b>{message.userId === user.id && <span className="you-pill">YOU</span>}{"role" in message && message.role === "admin" && !direct && <span className="role-pill">APP ADMIN</span>}<time title={new Date(message.createdAt).toLocaleString()}>{timeLabel(message.createdAt)}</time></div><p>{message.body}</p></div></article>)}
                {(channelMessagesQuery.isFetching || dmMessagesQuery.isFetching) && <div className="sync-note">Checking for new messages…</div>}
                <div ref={messageEndRef} />
              </div>
              <div className="composer-wrap"><div className="composer"><button className="composer-emoji" title="Insert emoji" onClick={() => setEmojiOpen((value) => !value)}>☺</button><input ref={inputRef} value={draft} onChange={(event) => setDraft(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter" && !event.shiftKey) { event.preventDefault(); send(); } }} placeholder={`Message ${direct ? `@${direct.peer.username}` : `#${channel}`}…`} maxLength={2000} /><button className="send-button" title="Send" disabled={!draft.trim() || sendSpaceMessage.isPending || sendDirectMessage.isPending} onClick={send}><Send size={16} /></button></div>{emojiOpen && <div className="emoji-picker">{emojiChoices.map((emoji) => <button key={emoji} onClick={() => { setDraft((value) => value + emoji); setEmojiOpen(false); inputRef.current?.focus(); }}>{emoji}</button>)}</div>}<div className="composer-footnote"><span>Be kind. <kbd>Enter</kbd> sends</span><span>{draft.length}/2000</span></div></div>
            </> : <div className="empty-chat empty-server"><div className="empty-chat-icon"><Users size={22} /></div><h2>No server selected</h2><p>{isAdmin ? "Create a real server and choose everyone or selected Forge accounts to join." : "An app admin can invite you to a server."}</p>{isAdmin && <button className="button button-primary" onClick={() => setCreateOpen(true)}><Plus size={15} />Create a server</button>}</div>}
          </section>
          {activeSpace && <aside className="people-panel"><div className="people-heading"><div><b>People here</b><span>{members.length} members</span></div>{canModerate && <button className="icon-button" title="Open moderation" onClick={() => setArea("moderation")}><Shield size={16} /></button>}</div>{members.map((member) => <div className="person-row" key={member.id}><Avatar small name={member.name} seed={member.id} /><div className="person-info"><b>{member.name}</b><span>@{member.username}</span></div>{member.role !== "member" && <span className="small-role">{member.role}</span>}</div>)}{!members.length && <p className="quiet-note">Loading members…</p>}</aside>}
        </>}
        {area === "friends" && <section className="page-panel"><div className="section-title"><div><span className="eyebrow">YOUR PEOPLE</span><h1>Friends</h1><p>Find people by their unique Forge username.</p></div><button className="button button-primary" onClick={() => setFriendOpen(true)}><Plus size={15} />Add friend</button></div>
          <div className="friend-search"><Search size={16} /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Find an account" /></div>
          <div className="content-subheading">FRIENDS · {friends.length}</div>
          {!friends.length && <div className="empty-state"><Users size={22} /><b>Your friend list is empty</b><span>Add someone by their Forge username. They'll appear after accepting your request.</span></div>}
          {friends.filter((friend) => `${friend.name} ${friend.username}`.toLowerCase().includes(search.toLowerCase())).map((friend) => <div className="friend-row" key={friend.id}><Avatar name={friend.name} seed={friend.id} /><div className="friend-info"><b>{friend.name}</b><span>@{friend.username}</span></div><button className="button button-outline" onClick={() => startDirect(friend)}><MessageCircle size={15} />Message</button></div>)}
          <div className="content-subheading pending-heading">INCOMING REQUESTS · {pendingQuery.data?.incoming.length ?? 0}</div>
          {pendingQuery.data?.incoming.map((request) => <div className="friend-row" key={request.id}><Avatar name={request.name} seed={request.userId} /><div className="friend-info"><b>{request.name}</b><span>@{request.username} · {timeLabel(request.createdAt)}</span></div><button className="button button-primary" disabled={respondFriend.isPending} onClick={() => respondFriend.mutate({ id: request.id, accept: true })}><Check size={15} />Accept</button><button className="button button-outline" disabled={respondFriend.isPending} onClick={() => respondFriend.mutate({ id: request.id, accept: false })}>Decline</button></div>)}
          {pendingQuery.data?.outgoing.map((request) => <div className="friend-row" key={request.id}><Avatar name={request.name} seed={request.userId} /><div className="friend-info"><b>{request.name}</b><span>@{request.username} · Request sent</span></div><span className="pending-pill">Pending</span></div>)}
        </section>}
        {area === "moderation" && <section className="page-panel moderation-panel"><div className="section-title"><div><span className="eyebrow">SERVER SAFETY</span><h1>Moderation</h1><p>Review real message authors and timestamps for a server you moderate.</p></div><span className="permission-badge"><Shield size={15} />{isAdmin ? "App admin" : activeSpace?.role}</span></div>
          {!activeSpace && <div className="empty-state"><Shield size={22} /><b>No server selected</b><span>Select a server to open its moderation controls.</span></div>}
          {activeSpace && !canModerate && <div className="empty-state"><Shield size={22} /><b>Moderator access required</b><span>Only the server owner, a moderator, or an app admin can review message history or manage bans.</span></div>}
          {activeSpace && canModerate && <><div className="mod-toolbar"><div><b>{activeSpace.name}</b><span>{members.length} members · {auditQuery.data?.length ?? 0} recent messages</span></div><span className="audit-disclosure">Sender and timestamp visible</span></div><div className="audit-list"><h2>Recent messages</h2>{auditQuery.data?.map((message) => <article className="audit-row" key={message.id}><Avatar small name={message.name} seed={message.userId} /><div className="audit-copy"><div><b>{message.name}</b><span>#{message.channel}</span></div><p>{message.body}</p></div><time>{timeLabel(message.createdAt)}</time></article>)}{auditQuery.isLoading && <p className="quiet-note">Loading message history…</p>}{!auditQuery.isLoading && !auditQuery.data?.length && <p className="quiet-note">No messages to review yet.</p>}</div><div className="audit-disclosure-box"><Shield size={16} /><span>Message history is available to the server owner, designated moderators, and app admins. Members should be informed that messages are retained for moderation.</span></div><div className="audit-list member-management"><h2>Members & bans</h2>{members.map((member) => <div className="mod-member-row" key={member.id}><Avatar small name={member.name} seed={member.id} /><div className="friend-info"><b>{member.name}</b><span>@{member.username} · {member.role}{member.bannedAt ? " · banned" : ""}</span></div>{member.role !== "owner" && member.id !== user.id && <button className={`button ${member.bannedAt ? "button-outline" : "button-danger"}`} disabled={moderateMember.isPending} onClick={() => moderateMember.mutate({ spaceId: activeSpace.id, userId: member.id, banned: !member.bannedAt })}>{member.bannedAt ? "Unban" : "Ban"}</button>}</div>)}</div></>}
        </section>}
        {area === "games" && <MemoryGame />}
      </div>
    </section>

    {createOpen && <div className="modal-backdrop" onMouseDown={(event) => event.target === event.currentTarget && setCreateOpen(false)}><section className="modal-card"><div className="modal-heading"><div><span className="eyebrow">A HOME FOR YOUR PEOPLE</span><h2>Create a server</h2><p>Pick who starts in this community. Everyone-mode also adds future accounts automatically.</p></div><button className="icon-button" onClick={() => setCreateOpen(false)}><X size={18} /></button></div><label className="form-label">Server name<input value={serverName} onChange={(event) => setServerName(event.target.value)} maxLength={64} placeholder="e.g. Sunday Club" autoFocus /></label><label className="form-label">Description <span className="optional">optional</span><input value={serverDescription} onChange={(event) => setServerDescription(event.target.value)} maxLength={240} placeholder="What is this space for?" /></label><div className="form-label">Who can join?</div><div className="join-options"><button className={joinMode === "everyone" ? "chosen" : ""} onClick={() => setJoinMode("everyone")}><span className="radio-dot" />Everyone <small>All current and future accounts</small></button><button className={joinMode === "selected" ? "chosen" : ""} onClick={() => setJoinMode("selected")}><span className="radio-dot" />Selected people <small>Choose current Forge accounts</small></button></div>{joinMode === "selected" && <div className="invite-list">{people.map((person) => <label key={person.id}><input type="checkbox" checked={invitedIds.includes(person.id)} onChange={() => setInvitedIds((old) => old.includes(person.id) ? old.filter((id) => id !== person.id) : [...old, person.id])} /><Avatar small name={person.name} seed={person.id} /><span>{person.name}</span><small>@{person.username}</small></label>)}{!people.length && <p className="quiet-note">No other accounts to select yet.</p>}</div>}<div className="modal-actions"><button className="button button-outline" onClick={() => setCreateOpen(false)}>Cancel</button><button className="button button-primary" disabled={createSpace.isPending || !serverName.trim() || (joinMode === "selected" && !invitedIds.length)} onClick={createServer}>{createSpace.isPending ? "Creating…" : "Create server"}<ArrowRight size={15} /></button></div><p className="modal-footnote"><Shield size={13} />New members can send messages; owner and moderator permissions are enforced by the server.</p></section></div>}

    {friendOpen && <div className="modal-backdrop" onMouseDown={(event) => event.target === event.currentTarget && setFriendOpen(false)}><section className="modal-card modal-compact"><div className="modal-heading"><div><span className="eyebrow">CONNECT WITH SOMEONE</span><h2>Add a friend</h2><p>Enter their exact Forge username. No Manus account needed.</p></div><button className="icon-button" onClick={() => setFriendOpen(false)}><X size={18} /></button></div><label className="form-label">Forge username<input value={newFriend} onChange={(event) => setNewFriend(event.target.value.replace(/^@/, ""))} onKeyDown={(event) => event.key === "Enter" && requestFriend.mutate({ username: newFriend.trim() })} maxLength={32} placeholder="username" autoFocus /></label><div className="modal-actions"><button className="button button-outline" onClick={() => setFriendOpen(false)}>Cancel</button><button className="button button-primary" disabled={!newFriend.trim() || requestFriend.isPending} onClick={() => requestFriend.mutate({ username: newFriend.trim() })}>{requestFriend.isPending ? "Sending…" : "Send request"}<ArrowRight size={15} /></button></div></section></div>}

    <CallDialog open={callOpen || Boolean(incomingCall)} userId={user.id} friends={friends} initialPeer={callPeer ?? undefined} activeCall={incomingCall} onClose={() => { setCallOpen(false); setCallPeer(null); void activeCallsQuery.refetch(); }} />
  </main>;
}
