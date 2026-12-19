import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import { Link, useSearchParams } from "react-router-dom";
import {
  AlertTriangle,
  ArrowLeft,
  BellRing,
  CheckCircle2,
  Clock3,
  Info,
  Link2,
  ListMusic,
  Loader2,
  Mic2,
  Music2,
  Pencil,
  Radio,
  Search,
  Send,
  TriangleAlert,
  Users,
  Wifi,
  WifiOff,
  X,
  XCircle,
} from "lucide-react";
import { translateNotice, useI18n } from "../i18n/i18n";
import type { PublicQueueItem, PublicSnapshot, VideoInfo } from "../db/types";
import {
  loadGuestIdentity,
  saveGuestIdentity,
  type GuestIdentity,
} from "../db/localDb";
import { openRelay, resolveRelayUrl, type RelayHandle, type RelayStatus } from "../net/relayClient";
import type { HostToGuestMessage, ServerMessage } from "../net/protocol";
import { GROUP_COUNT } from "../db/schema";
import { lookupVideoInfo, parseYouTubeId, type LookupCode } from "../lib/youtube";
import { formatDuration } from "../lib/format";
import { LanguageToggle } from "../components/LanguageToggle";
import { InstallButton } from "../components/InstallButton";
import { SongSearch } from "../components/SongSearch";
import { haptic } from "../lib/native";

const HOST_ID_PATTERN = /^[A-Za-z0-9_-]{4,64}$/;
const QR_TOKEN_PATTERN = /^[A-Za-z0-9_-]{4,64}$/;
const REQUEST_TIMEOUT_MS = 10_000;

type NoticeData = Extract<HostToGuestMessage, { kind: "NOTICE" }>;
type NoticeTone = "ok" | "info" | "warn" | "error";

interface GuestNotice {
  id: number;
  text: string;
  tone: NoticeTone;
}

type LookupState =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "ready"; video: VideoInfo }
  | { status: "error"; code: LookupCode };

const STATUS_RANK: Record<PublicQueueItem["status"], number> = {
  playing: 0,
  approved: 1,
  pending: 2,
};

const NOTICE_BOX: Record<NoticeTone, string> = {
  ok: "border-emerald-400/35 bg-emerald-950/95 text-emerald-50",
  info: "border-aqua-400/30 bg-night-800/95 text-slate-50",
  warn: "border-gold-400/40 bg-[#2a2110]/95 text-gold-50",
  error: "border-rose-400/40 bg-rose-950/95 text-rose-50",
};

/* ------------------------------------------------------------------ */
/* Small shared shell for every /join screen                          */
/* ------------------------------------------------------------------ */

function JoinFrame({ children }: { children: ReactNode }) {
  const { t } = useI18n();
  return (
    <div className="flex min-h-dvh flex-col">
      <header className="sticky top-0 z-40 border-b border-white/10 bg-night-950/80 backdrop-blur-xl">
        <div className="mx-auto flex w-full max-w-5xl items-center gap-3 px-4 py-3 sm:px-6">
          <Link to="/" className="flex min-w-0 items-center gap-3">
            <span className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl bg-gradient-to-br from-brand-500 to-violet-400 text-white shadow-lg shadow-brand-500/30">
              <Mic2 size={20} strokeWidth={2.4} />
            </span>
            <span className="min-w-0">
              <span className="block font-display text-lg leading-tight font-bold tracking-tight sm:text-xl">
                Janpeng<span className="bg-gradient-to-r from-brand-300 to-gold-300 bg-clip-text text-transparent">Karaoke</span>
              </span>
              <span className="hidden truncate text-[11px] text-slate-400 sm:block">{t("tagline")}</span>
            </span>
          </Link>
          <div className="ml-auto flex shrink-0 items-center gap-2">
            <InstallButton />
            <LanguageToggle />
          </div>
        </div>
      </header>
      <main className="mx-auto flex w-full max-w-5xl flex-1 flex-col px-4 py-6 sm:px-6 sm:py-8">{children}</main>
    </div>
  );
}

function InvalidLink({ message }: { message?: string }) {
  const { t } = useI18n();
  return (
    <section className="glass animate-fade-up mx-auto my-auto w-full max-w-md rounded-3xl p-6 text-center sm:p-8">
      <div className="mx-auto mb-4 grid h-14 w-14 place-items-center rounded-2xl bg-rose-500/15 text-rose-300">
        <TriangleAlert size={26} />
      </div>
      <h1 className="font-display text-2xl font-semibold text-white">{t("join.linkInvalidTitle")}</h1>
      <p className="mt-2 text-sm leading-relaxed text-slate-400">{message ?? t("join.linkInvalidDesc")}</p>
      <Link to="/" className="btn btn-primary mt-6">
        <ArrowLeft size={16} />
        {t("join.backHome")}
      </Link>
    </section>
  );
}

/* ------------------------------------------------------------------ */
/* Route entry: validates QR link, then mounts the live room          */
/* ------------------------------------------------------------------ */

export function JoinPage() {
  const [searchParams] = useSearchParams();
  const hostId = (searchParams.get("h") ?? "").trim();
  const groupRaw = Number(searchParams.get("g"));
  const groupNumber = Number.isInteger(groupRaw) ? groupRaw : Number.NaN;
  const qrToken = (searchParams.get("t") ?? "").trim();

  const valid =
    HOST_ID_PATTERN.test(hostId) &&
    Number.isInteger(groupNumber) &&
    groupNumber >= 1 &&
    groupNumber <= GROUP_COUNT &&
    QR_TOKEN_PATTERN.test(qrToken);

  if (!valid) {
    return (
      <JoinFrame>
        <InvalidLink />
      </JoinFrame>
    );
  }

  return <JoinRoom key={`${hostId}:${groupNumber}:${qrToken}`} hostId={hostId} groupNumber={groupNumber} qrToken={qrToken} />;
}

/* ------------------------------------------------------------------ */
/* Live guest room                                                     */
/* ------------------------------------------------------------------ */

function JoinRoom({ hostId, groupNumber, qrToken }: { hostId: string; groupNumber: number; qrToken: string }) {
  const { t, lang } = useI18n();
  const tRef = useRef(t);
  const langRef = useRef(lang);
  tRef.current = t;
  langRef.current = lang;

  const [identity, setIdentity] = useState<GuestIdentity>(() => loadGuestIdentity());
  const joinedName = identity.name.trim();
  const joined = joinedName.length > 0;

  const [nameDraft, setNameDraft] = useState(identity.name);
  const [nameError, setNameError] = useState(false);
  const [editingName, setEditingName] = useState(false);

  const [relayStatus, setRelayStatus] = useState<RelayStatus>("reconnecting");
  const [hostOnline, setHostOnline] = useState(false);
  const [snapshot, setSnapshot] = useState<PublicSnapshot | null>(null);

  const relayRef = useRef<RelayHandle | null>(null);
  const awaitingRef = useRef(false);
  const timeoutRef = useRef<number | undefined>(undefined);
  const noticeTranslatorRef = useRef<(data: NoticeData) => void>(() => {});

  const [sending, setSending] = useState(false);
  const [link, setLink] = useState("");
  const [lookup, setLookup] = useState<LookupState>({ status: "idle" });
  const checkSeq = useRef(0);
  const [searchResetKey, setSearchResetKey] = useState(0);
  const [pickingSearchId, setPickingSearchId] = useState<string | null>(null);

  const [notice, setNotice] = useState<GuestNotice | null>(null);
  const pushNotice = useCallback((text: string, tone: NoticeTone) => {
    setNotice({ id: Date.now(), text, tone });
  }, []);

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => {
      setNotice((current) => (current?.id === notice.id ? null : current));
    }, 5200);
    return () => window.clearTimeout(timer);
  }, [notice]);

  const clearPendingTimer = useCallback(() => {
    if (timeoutRef.current !== undefined) {
      window.clearTimeout(timeoutRef.current);
      timeoutRef.current = undefined;
    }
  }, []);

  useEffect(() => clearPendingTimer, [clearPendingTimer]);

  // ---- Relay connection ------------------------------------------------
  useEffect(() => {
    if (!joinedName) return;

    setRelayStatus("reconnecting");
    setHostOnline(false);
    awaitingRef.current = false;
    setSending(false);
    clearPendingTimer();

    const relay = openRelay({
      url: resolveRelayUrl(),
      hello: () => ({
        type: "GUEST_HELLO",
        channel: hostId,
        group: groupNumber,
        clientId: identity.clientId,
        clientName: joinedName,
        token: qrToken,
      }),
      onStatus: (next) => {
        setRelayStatus(next);
        if (next === "reconnecting") {
          setHostOnline(false);
          if (awaitingRef.current) {
            awaitingRef.current = false;
            setSending(false);
            clearPendingTimer();
          }
        }
      },
      onMessage: (raw) => {
        if (!raw || typeof raw !== "object") return;
        const message = raw as ServerMessage;
        switch (message.type) {
          case "WELCOME":
            setRelayStatus("connected");
            break;
          case "HOST_STATUS":
            setHostOnline(Boolean(message.online));
            break;
          case "FROM_HOST": {
            const data = message.data;
            if (!data || typeof data !== "object") return;
            if (data.kind === "STATE") setSnapshot(data.state);
            else if (data.kind === "NOTICE") noticeTranslatorRef.current(data);
            break;
          }
          case "ERROR": {
            if (message.code === "HOST_OFFLINE") {
              setHostOnline(false);
              if (awaitingRef.current) {
                awaitingRef.current = false;
                setSending(false);
                clearPendingTimer();
                pushNotice(tRef.current("join.hostOfflineSend"), "error");
              }
            }
            break;
          }
          default:
            break;
        }
      },
    });
    relayRef.current = relay;

    return () => {
      relay.close();
      if (relayRef.current === relay) relayRef.current = null;
      if (timeoutRef.current !== undefined) {
        window.clearTimeout(timeoutRef.current);
        timeoutRef.current = undefined;
      }
      awaitingRef.current = false;
    };
  }, [hostId, groupNumber, qrToken, joinedName, identity.clientId, clearPendingTimer, pushNotice]);

  // ---- Host notices ----------------------------------------------------
  noticeTranslatorRef.current = (data: NoticeData) => {
    clearPendingTimer();
    awaitingRef.current = false;
    setSending(false);

    const result = translateNotice(tRef.current, langRef.current, data);
    pushNotice(result.text, result.tone);
    if (result.accepted) {
      checkSeq.current += 1;
      setLookup({ status: "idle" });
      setLink("");
      setSearchResetKey((value) => value + 1);
    } else if (data.reason === "GROUP_DISABLED" || data.reason === "INVALID_QR") {
      // Leave the preview on screen so the guest can retry once the host fixes it.
    }
  };

  // ---- Derived snapshot views -----------------------------------------
  const groupInfo = snapshot?.groups.find((group) => group.groupNumber === groupNumber);
  const groupEnabled = snapshot ? (groupInfo?.isEnabled ?? false) : true;
  const queue = useMemo(() => {
    if (!snapshot) return [];
    return snapshot.queue
      .filter((item) => item.groupNumber === groupNumber)
      .sort((a, b) => STATUS_RANK[a.status] - STATUS_RANK[b.status]);
  }, [snapshot, groupNumber]);
  const playingItem = queue.find((item) => item.status === "playing") ?? null;
  const nearEndId = snapshot?.nearEndByGroup?.[groupNumber] ?? snapshot?.nearEndItemId;
  const nearEnd = Boolean(playingItem && nearEndId === playingItem.id);
  const relayConnected = relayStatus === "connected";
  const canReachHost = relayConnected && hostOnline;
  const queueFull = Boolean(
    snapshot &&
      snapshot.settings.maxQueuePerGroup > 0 &&
      queue.length >= snapshot.settings.maxQueuePerGroup,
  );

  // ---- Name gate -------------------------------------------------------
  const saveName = (raw: string): boolean => {
    const name = raw.trim().slice(0, 32);
    if (!name) {
      setNameError(true);
      return false;
    }
    const next: GuestIdentity = { clientId: identity.clientId, name };
    saveGuestIdentity(next);
    setIdentity(next);
    setNameDraft(name);
    setNameError(false);
    return true;
  };

  const handleNameSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (editingName) {
      if (saveName(nameDraft)) setEditingName(false);
      return;
    }
    saveName(nameDraft);
  };

  // ---- Song lookup -----------------------------------------------------
  const runLookup = async (value: string): Promise<void> => {
    if (!parseYouTubeId(value)) {
      setLookup({ status: "error", code: "INVALID_LINK" });
      return;
    }
    checkSeq.current += 1;
    const seq = checkSeq.current;
    setLookup({ status: "loading" });
    const result = await lookupVideoInfo(value);
    if (seq !== checkSeq.current) return;
    if (result.ok) setLookup({ status: "ready", video: result.video });
    else setLookup({ status: "error", code: result.code });
  };

  const handleCheck = async (event: FormEvent) => {
    event.preventDefault();
    if (lookup.status === "loading" || sending) return;
    const value = link.trim();
    if (!value) return;
    await runLookup(value);
  };

  /** A row in the YouTube search results was tapped: check it, then show the preview card. */
  const handlePickSearchResult = async (videoId: string) => {
    if (lookup.status === "loading" || sending || pickingSearchId) return;
    setPickingSearchId(videoId);
    setLink(videoId);
    try {
      await runLookup(videoId);
    } finally {
      setPickingSearchId(null);
    }
  };

  const changeVideo = () => {
    checkSeq.current += 1;
    setLookup({ status: "idle" });
    setLink("");
  };

  const handleSend = () => {
    if (lookup.status !== "ready" || sending || awaitingRef.current) return;
    if (!canReachHost) {
      pushNotice(t("join.hostOfflineSend"), "error");
      return;
    }
    if (!lookup.video.embeddable) {
      pushNotice(t("join.notEmbeddable"), "error");
      return;
    }
    if (queueFull) {
      pushNotice(t("join.queueFullHint"), "warn");
      return;
    }
    const relay = relayRef.current;
    if (!relay || !relay.isOpen()) {
      pushNotice(t("join.hostOfflineSend"), "error");
      return;
    }
    const sent = relay.send({ type: "TO_HOST", data: { kind: "REQUEST", video: lookup.video } });
    if (!sent) {
      pushNotice(t("join.hostOfflineSend"), "error");
      return;
    }
    haptic("light");
    awaitingRef.current = true;
    setSending(true);
    clearPendingTimer();
    timeoutRef.current = window.setTimeout(() => {
      timeoutRef.current = undefined;
      if (!awaitingRef.current) return;
      awaitingRef.current = false;
      setSending(false);
      pushNotice(tRef.current("join.sendTimeout"), "error");
    }, REQUEST_TIMEOUT_MS);
  };

  const lookupErrorText =
    lookup.status === "error"
      ? lookup.code === "INVALID_LINK"
        ? t("join.invalidLink")
        : lookup.code === "VIDEO_UNAVAILABLE"
          ? t("join.videoUnavailable")
          : t("join.metadataError")
      : "";

  const connectionPill = !relayConnected
    ? { label: t("connOffline"), box: "border-rose-400/25 bg-rose-400/10 text-rose-200", icon: WifiOff }
    : hostOnline
      ? { label: t("online"), box: "border-emerald-400/25 bg-emerald-400/10 text-emerald-200", icon: Wifi }
      : { label: t("join.waitingHost"), box: "border-gold-400/25 bg-gold-400/10 text-gold-200", icon: Loader2 };

  // ---- Name gate screen ------------------------------------------------
  if (!joined) {
    return (
      <JoinFrame>
        <section className="glass animate-fade-up mx-auto my-auto w-full max-w-md rounded-3xl p-6 sm:p-8">
          <div className="mb-4 flex flex-wrap items-center gap-2">
            <span className="chip chip-brand">
              <Users size={12} />
              {t("join.groupBadge", { n: groupNumber })}
            </span>
            <span className="chip chip-gold">
              <Mic2 size={12} />
              {t("join.kicker")}
            </span>
          </div>
          <div className="mb-4 grid h-12 w-12 place-items-center rounded-2xl bg-gradient-to-br from-brand-500 to-violet-400 text-white shadow-lg shadow-brand-500/25">
            <Mic2 size={22} />
          </div>
          <h1 className="font-display text-2xl font-semibold tracking-tight text-white">{t("join.nameTitle")}</h1>
          <p className="mt-2 text-sm leading-relaxed text-slate-400">{t("join.nameDesc")}</p>

          <form onSubmit={handleNameSubmit} className="mt-5 space-y-3" noValidate>
            <div>
              <label htmlFor="guest-name" className="label">
                {t("join.nameLabel")}
              </label>
              <input
                id="guest-name"
                type="text"
                value={nameDraft}
                maxLength={32}
                autoComplete="nickname"
                enterKeyHint="done"
                placeholder={t("join.namePlaceholder")}
                onChange={(event) => {
                  setNameDraft(event.target.value);
                  if (nameError) setNameError(false);
                }}
                className={`input mt-1.5 ${nameError ? "border-rose-400/70 focus:border-rose-400 focus:ring-rose-400/20" : ""}`}
                aria-invalid={nameError}
                aria-describedby={nameError ? "guest-name-error" : undefined}
              />
              {nameError && (
                <p id="guest-name-error" className="mt-1.5 text-xs font-medium text-rose-300">
                  {t("join.nameRequired")}
                </p>
              )}
            </div>
            <button type="submit" className="btn btn-primary w-full py-3">
              <Send size={16} />
              {t("join.nameButton")}
            </button>
          </form>
        </section>
      </JoinFrame>
    );
  }

  // ---- Joined room -----------------------------------------------------
  const PillIcon = connectionPill.icon;
  const sendBlockText =
    !relayConnected || !hostOnline
      ? t("join.hostOfflineSend")
      : queueFull
        ? t("join.queueFullHint")
        : "";
  const videoReady = lookup.status === "ready" ? lookup.video : null;
  const sendDisabled = sending || !videoReady || !videoReady.embeddable || !canReachHost || queueFull;

  return (
    <JoinFrame>
      <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="mb-1.5 inline-flex items-center gap-1.5 text-xs font-bold tracking-[0.18em] text-brand-300 uppercase">
            <Mic2 size={14} />
            {t("join.kicker")}
          </p>
          <h1 className="font-display text-2xl font-semibold tracking-tight sm:text-3xl">{t("join.title")}</h1>
          <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
            <span className="chip chip-brand">
              <Users size={12} />
              {t("join.groupBadge", { n: groupNumber })}
            </span>
            {snapshot?.hostName && (
              <span className="chip chip-muted">{t("join.hostLine", { name: snapshot.hostName })}</span>
            )}
            <span className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold ${connectionPill.box}`}>
              <PillIcon size={12} className={PillIcon === Loader2 && relayConnected ? "animate-spin" : ""} />
              {connectionPill.label}
            </span>
          </div>
        </div>

        {editingName ? (
          <form onSubmit={handleNameSubmit} className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
            <input
              type="text"
              value={nameDraft}
              maxLength={32}
              autoFocus
              aria-label={t("join.nameLabel")}
              placeholder={t("join.namePlaceholder")}
              onChange={(event) => {
                setNameDraft(event.target.value);
                if (nameError) setNameError(false);
              }}
              className={`input h-9 min-w-0 flex-1 py-1.5 sm:w-44 sm:flex-none ${nameError ? "border-rose-400/70" : ""}`}
            />
            <button type="submit" className="btn btn-primary btn-sm h-9">
              {t("join.saveName")}
            </button>
            <button
              type="button"
              onClick={() => {
                setEditingName(false);
                setNameDraft(identity.name);
                setNameError(false);
              }}
              className="btn btn-ghost btn-sm h-9"
            >
              {t("cancel")}
            </button>
          </form>
        ) : (
          <button
            type="button"
            onClick={() => {
              setNameDraft(identity.name);
              setNameError(false);
              setEditingName(true);
            }}
            className="btn btn-ghost btn-sm shrink-0"
            disabled={sending}
          >
            <Mic2 size={13} className="text-brand-300" />
            <span className="max-w-28 truncate">{joinedName}</span>
            <Pencil size={12} className="text-slate-400" />
            <span className="sr-only">{t("join.editName")}</span>
          </button>
        )}
      </div>

      {!hostOnline && snapshot && (
        <div className="mb-4 flex items-start gap-2.5 rounded-2xl border border-gold-400/25 bg-gold-400/10 px-4 py-3 text-sm leading-relaxed text-gold-100">
          <WifiOff size={17} className="mt-0.5 shrink-0" />
          <p>{t("join.hostOfflineDesc")}</p>
        </div>
      )}

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1.08fr)_minmax(0,0.92fr)]">
        {/* Request area */}
        <section className="min-w-0">
          {!snapshot ? (
            hostOnline ? (
              <div className="glass grid min-h-72 place-items-center rounded-3xl p-6 text-center">
                <div>
                  <Loader2 size={30} className="mx-auto animate-spin text-brand-300" />
                  <p className="mt-3 text-sm text-slate-300">{t("connecting")}</p>
                </div>
              </div>
            ) : (
              <div className="glass grid min-h-72 place-items-center rounded-3xl p-6 text-center">
                <div className="max-w-sm">
                  <div className="mx-auto mb-4 grid h-14 w-14 place-items-center rounded-2xl bg-gold-400/10 text-gold-300">
                    <Radio size={26} className="animate-pulse" />
                  </div>
                  <h2 className="font-display text-xl font-semibold text-white">{t("join.hostOfflineTitle")}</h2>
                  <p className="mt-2 text-sm leading-relaxed text-slate-400">{t("join.hostOfflineDesc")}</p>
                  <p className="mt-4 inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/5 px-3 py-1.5 text-xs font-semibold text-slate-300">
                    <Loader2 size={13} className="animate-spin" />
                    {relayConnected ? t("join.waitingHost") : t("connecting")}
                  </p>
                </div>
              </div>
            )
          ) : !groupEnabled ? (
            <div className="glass grid min-h-72 place-items-center rounded-3xl border-gold-400/20 p-6 text-center">
              <div className="max-w-sm">
                <div className="mx-auto mb-4 grid h-14 w-14 place-items-center rounded-2xl bg-gold-400/10 text-gold-300">
                  <Clock3 size={26} />
                </div>
                <h2 className="font-display text-xl font-semibold text-white">{t("join.groupDisabledTitle")}</h2>
                <p className="mt-2 text-sm leading-relaxed text-slate-400">{t("join.groupDisabledDesc")}</p>
              </div>
            </div>
          ) : (
            <div className="glass rounded-3xl p-4 sm:p-5">
              <div className="mb-4 flex items-center gap-2.5">
                <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-brand-500/15 text-brand-300">
                  <Music2 size={17} />
                </span>
                <div className="min-w-0">
                  <p className="text-[11px] font-bold tracking-[0.16em] text-brand-300 uppercase">{t("join.requestKicker")}</p>
                  <h2 className="section-title leading-tight">{t("join.requestTitle")}</h2>
                </div>
              </div>

              <div className={lookup.status === "ready" ? "hidden" : undefined}>
                <SongSearch
                  resetKey={searchResetKey}
                  pickingId={pickingSearchId}
                  onPick={(videoId) => void handlePickSearchResult(videoId)}
                />
              </div>

              {lookup.status === "ready" ? (
                <div className="animate-fade-up space-y-3.5">
                  <div className="overflow-hidden rounded-2xl border border-white/10 bg-night-950/50">
                    <div className="relative aspect-video w-full bg-black">
                      <img
                        src={lookup.video.thumbnailUrl}
                        alt=""
                        referrerPolicy="no-referrer"
                        className="h-full w-full object-cover"
                      />
                      {lookup.video.durationSeconds > 0 && (
                        <span className="absolute right-2 bottom-2 rounded-lg bg-black/85 px-2 py-1 text-xs font-semibold text-white tabular-nums">
                          {formatDuration(lookup.video.durationSeconds)}
                        </span>
                      )}
                    </div>
                    <div className="p-3.5">
                      <h3 className="line-clamp-2 font-display text-lg leading-snug font-semibold text-white">
                        {lookup.video.songTitle}
                      </h3>
                      {lookup.video.artistName && (
                        <p className="mt-0.5 truncate text-sm text-slate-400">{lookup.video.artistName}</p>
                      )}
                      <div className="mt-2.5 flex flex-wrap gap-1.5">
                        <span
                          className={`chip ${
                            lookup.video.license === "creativeCommon" ? "chip-green" : "chip-muted"
                          }`}
                        >
                          {lookup.video.license === "creativeCommon"
                            ? t("join.licenseCreative")
                            : t("join.licenseStandard")}
                        </span>
                        {lookup.video.durationSeconds > 0 && (
                          <span className="chip chip-muted">{formatDuration(lookup.video.durationSeconds)}</span>
                        )}
                      </div>
                    </div>
                  </div>

                  {!lookup.video.embeddable && (
                    <div className="flex items-start gap-2.5 rounded-2xl border border-rose-400/25 bg-rose-500/10 px-3.5 py-3 text-sm leading-relaxed text-rose-100">
                      <AlertTriangle size={17} className="mt-0.5 shrink-0" />
                      <p>{t("join.notEmbeddable")}</p>
                    </div>
                  )}

                  {lookup.video.embeddable && sendBlockText && (
                    <div className="flex items-start gap-2.5 rounded-2xl border border-gold-400/25 bg-gold-400/10 px-3.5 py-3 text-sm leading-relaxed text-gold-100">
                      <Info size={17} className="mt-0.5 shrink-0" />
                      <p>{sendBlockText}</p>
                    </div>
                  )}

                  <div className="flex flex-col gap-2 sm:flex-row">
                    <button
                      type="button"
                      onClick={handleSend}
                      disabled={sendDisabled}
                      className="btn btn-primary flex-1 py-3"
                    >
                      {sending ? <Loader2 size={17} className="animate-spin" /> : <Send size={17} />}
                      {sending ? t("join.sending") : t("join.sendSong")}
                    </button>
                    <button
                      type="button"
                      onClick={changeVideo}
                      disabled={sending}
                      className="btn btn-ghost py-3 sm:flex-none"
                    >
                      {t("join.changeVideo")}
                    </button>
                  </div>
                </div>
              ) : (
                <form onSubmit={(event) => void handleCheck(event)} className="mt-4 space-y-3 border-t border-white/10 pt-4" noValidate>
                  <p className="flex items-center gap-2 text-[11px] font-semibold tracking-wide text-slate-400 uppercase">
                    <Link2 size={13} />
                    {t("join.searchOrPaste")}
                  </p>
                  <div>
                    <label htmlFor="yt-link" className="sr-only">
                      {t("join.requestTitle")}
                    </label>
                    <div className="relative">
                      <Link2
                        size={16}
                        className="pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2 text-slate-500"
                      />
                      <input
                        id="yt-link"
                        type="url"
                        inputMode="url"
                        autoComplete="off"
                        autoCapitalize="off"
                        spellCheck={false}
                        enterKeyHint="search"
                        value={link}
                        disabled={lookup.status === "loading" || sending}
                        onChange={(event) => {
                          setLink(event.target.value);
                          if (lookup.status === "error") setLookup({ status: "idle" });
                        }}
                        placeholder={t("join.inputPlaceholder")}
                        className="input pr-3.5 pl-10"
                      />
                    </div>
                    <p className="hint mt-2">{t("join.requestHint")}</p>
                  </div>

                  {lookup.status === "error" && (
                    <div className="flex items-start gap-2.5 rounded-2xl border border-rose-400/25 bg-rose-500/10 px-3.5 py-3 text-sm leading-relaxed text-rose-100">
                      <XCircle size={17} className="mt-0.5 shrink-0" />
                      <p>{lookupErrorText}</p>
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={!link.trim() || lookup.status === "loading" || sending}
                    className="btn btn-primary w-full py-3"
                  >
                    {lookup.status === "loading" ? (
                      <Loader2 size={17} className="animate-spin" />
                    ) : (
                      <Search size={17} />
                    )}
                    {lookup.status === "loading" ? t("join.checking") : t("join.checkSong")}
                  </button>
                </form>
              )}
            </div>
          )}

          {snapshot && !groupEnabled && (
            <p className="mt-3 flex items-start gap-2 text-xs leading-relaxed text-slate-500">
              <Info size={13} className="mt-0.5 shrink-0" />
              {t("join.groupDisabledDesc")}
            </p>
          )}
        </section>

        <GuestQueuePanel queue={queue} playing={playingItem} nearEnd={nearEnd} clientId={identity.clientId} />
      </div>

      {notice && (
        <div className="pointer-events-none fixed inset-x-0 bottom-4 z-50 flex justify-center px-4">
          <div
            key={notice.id}
            role="status"
            aria-live="polite"
            className={`animate-fade-up pointer-events-auto flex max-w-md items-start gap-2.5 rounded-2xl border px-4 py-3 text-sm leading-snug shadow-2xl backdrop-blur ${NOTICE_BOX[notice.tone]}`}
          >
            {notice.tone === "ok" ? (
              <CheckCircle2 size={17} className="mt-0.5 shrink-0" />
            ) : notice.tone === "warn" ? (
              <AlertTriangle size={17} className="mt-0.5 shrink-0" />
            ) : notice.tone === "error" ? (
              <XCircle size={17} className="mt-0.5 shrink-0" />
            ) : (
              <Info size={17} className="mt-0.5 shrink-0" />
            )}
            <span className="flex-1">{notice.text}</span>
            <button
              type="button"
              onClick={() => setNotice(null)}
              aria-label={t("close")}
              className="-mr-1 rounded-lg p-0.5 opacity-60 transition hover:opacity-100"
            >
              <X size={15} />
            </button>
          </div>
        </div>
      )}
    </JoinFrame>
  );
}

/* ------------------------------------------------------------------ */
/* Queue panel shown next to the request form                         */
/* ------------------------------------------------------------------ */

function GuestQueuePanel({
  queue,
  playing,
  nearEnd,
  clientId,
}: {
  queue: PublicQueueItem[];
  playing: PublicQueueItem | null;
  nearEnd: boolean;
  clientId: string;
}) {
  const { t } = useI18n();
  const waiting = queue.filter((item) => item.status !== "playing");

  return (
    <aside className="glass h-fit min-w-0 rounded-3xl p-4 sm:p-5">
      <div className="mb-4 flex items-center gap-2.5">
        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-aqua-400/10 text-aqua-400">
          <ListMusic size={17} />
        </span>
        <h2 className="section-title flex-1">{t("join.queueTitle")}</h2>
        <span className="chip chip-muted">{queue.length}</span>
      </div>

      {playing ? (
        <article className="relative overflow-hidden rounded-2xl border border-brand-400/30 bg-gradient-to-br from-brand-500/15 via-white/[0.03] to-aqua-400/5 p-3.5">
          <div className="flex gap-3">
            <div className="relative h-16 w-28 shrink-0 overflow-hidden rounded-xl bg-black ring-1 ring-white/10">
              <img
                src={playing.thumbnailUrl}
                alt=""
                loading="lazy"
                referrerPolicy="no-referrer"
                className="h-full w-full object-cover"
              />
            </div>
            <div className="min-w-0 flex-1">
              <p className="flex items-center gap-1.5 text-[10px] font-bold tracking-[0.16em] text-brand-300 uppercase">
                <span className="flex h-3.5 items-end gap-[2px]" aria-hidden="true">
                  <span className="eq-bar h-2 w-[3px] rounded-sm bg-brand-300" />
                  <span className="eq-bar h-3 w-[3px] rounded-sm bg-brand-300 [animation-delay:150ms]" />
                  <span className="eq-bar h-2.5 w-[3px] rounded-sm bg-brand-300 [animation-delay:300ms]" />
                </span>
                {t("join.nowPlaying")}
              </p>
              <h3 className="mt-1 line-clamp-2 text-sm leading-snug font-semibold text-white" title={playing.songTitle}>
                {playing.songTitle}
              </h3>
              {playing.artistName && <p className="mt-0.5 truncate text-xs text-slate-400">{playing.artistName}</p>}
              <div className="mt-2 flex flex-wrap gap-1.5">
                <span className="chip chip-gold">
                  <Mic2 size={11} />
                  {playing.clientName}
                </span>
                {playing.clientId === clientId && <span className="chip chip-brand">{t("join.myRequest")}</span>}
              </div>
            </div>
          </div>
          {nearEnd && (
            <div className="animate-pulse mt-3 flex items-center gap-2 rounded-xl border border-gold-400/30 bg-gold-400/10 px-3 py-2 text-xs font-semibold text-gold-200">
              <BellRing size={14} className="shrink-0" />
              {t("join.nearEnd")}
            </div>
          )}
        </article>
      ) : queue.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-white/10 px-4 py-6 text-center">
          <Music2 size={22} className="mx-auto mb-2 text-slate-500" />
          <p className="text-sm leading-relaxed text-slate-400">{t("join.queueEmpty")}</p>
        </div>
      ) : null}

      {waiting.length > 0 && (
        <ol className="mt-3 space-y-2">
          {waiting.slice(0, 20).map((item, index) => {
            const mine = item.clientId === clientId;
            return (
              <li
                key={item.id}
                className={`flex items-center gap-2.5 rounded-2xl border px-2.5 py-2 ${
                  mine ? "border-brand-400/25 bg-brand-500/[0.07]" : "border-white/5 bg-white/[0.03]"
                }`}
              >
                <span className="w-5 shrink-0 text-center font-display text-xs font-bold text-slate-500 tabular-nums">
                  {String(index + 1).padStart(2, "0")}
                </span>
                <div className="h-10 w-16 shrink-0 overflow-hidden rounded-lg bg-black/40 ring-1 ring-white/10">
                  <img
                    src={item.thumbnailUrl}
                    alt=""
                    loading="lazy"
                    referrerPolicy="no-referrer"
                    className="h-full w-full object-cover"
                  />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-xs font-semibold text-slate-100" title={item.songTitle}>
                    {item.songTitle}
                  </p>
                  <p className="mt-0.5 truncate text-[11px] text-slate-500">{item.clientName}</p>
                </div>
                <div className="flex shrink-0 flex-col items-end gap-1">
                  {item.status === "pending" ? (
                    <span className="chip chip-gold">{t("join.waitingApproval")}</span>
                  ) : (
                    <span className="chip chip-aqua">{t("join.waiting")}</span>
                  )}
                  {mine && <span className="chip chip-brand">{t("join.myRequest")}</span>}
                </div>
              </li>
            );
          })}
        </ol>
      )}

      {waiting.length > 20 && (
        <p className="mt-2 text-center text-xs text-slate-500">
          +{waiting.length - 20} {t("songsUnit")}
        </p>
      )}
    </aside>
  );
}
