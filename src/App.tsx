import { useCallback, useEffect, useRef, useState } from 'react';
import { Download, ExternalLink, FileText, SkipForward, Square, Video, X } from 'lucide-react';
import { type InteractiveZone, ZONES, type ZoneId } from './data/portfolioData';
import { grabState, navigationState, realtimeEvents } from './state/inputState';
import { useRealtimeOffice } from './hooks/useRealtimeOffice';
import { useOfficeChat } from './hooks/useOfficeChat';
import { usePortfolioLikes } from './hooks/usePortfolioLikes';
import { useRobotRunLeaderboard } from './hooks/useRobotRunLeaderboard';
import { CINEMA_TOTAL_DURATION, cinemaClock } from './components/3d/CinemaCamera';
import { Scene } from './components/3d/Scene';
import { HUD } from './components/ui/HUD';
import { MobileControls } from './components/ui/MobileControls';
import { MobileTour, shouldAutoOpenMobileTour } from './components/ui/MobileTour';
import { OfficeChat } from './components/ui/OfficeChat';
import { RealtimeWaypoints } from './components/ui/RealtimeWaypoints';
import { SecretaryModal } from './components/ui/SecretaryModal';
import { SectionModal } from './components/ui/SectionModal';
import { StickRun3D } from './components/minigame/StickRun3D';

function hasReviewQueryParam(): boolean {
  if (typeof window === 'undefined') return false;
  const params = new URLSearchParams(window.location.search);
  return params.get('resena') === '1' || params.get('review') === '1';
}

function hasCinemaQueryParam(): boolean {
  if (typeof window === 'undefined') return false;
  const params = new URLSearchParams(window.location.search);
  const val = params.get('cinema');
  return val === '1' || val === '9:16' || val === 'vertical';
}

function hasVerticalCinemaParam(): boolean {
  if (typeof window === 'undefined') return false;
  const params = new URLSearchParams(window.location.search);
  const cinema = params.get('cinema');
  const ratio = params.get('ratio');
  return cinema === '9:16' || cinema === 'vertical' || ratio === '9:16' || ratio === 'vertical';
}

function hasAutoRecordParam(): boolean {
  if (typeof window === 'undefined') return false;
  const params = new URLSearchParams(window.location.search);
  return params.get('record') === '1';
}

function hasRobotRunVideoParam(): boolean {
  if (typeof window === 'undefined') return false;
  const params = new URLSearchParams(window.location.search);
  const v = params.get('robotrun-video');
  return v === '1' || v === '9:16' || v === 'vertical';
}

function hasVerticalRobotRunVideoParam(): boolean {
  if (typeof window === 'undefined') return false;
  const params = new URLSearchParams(window.location.search);
  const v = params.get('robotrun-video');
  const ratio = params.get('ratio');
  return v === '9:16' || v === 'vertical' || ratio === '9:16' || ratio === 'vertical';
}

const INTRO_SEEN_KEY = 'portfolio_3d_intro_seen_v1';

function shouldPlayIntro(): boolean {
  if (typeof window === 'undefined') return false;
  if (hasReviewQueryParam() || hasCinemaQueryParam() || hasRobotRunVideoParam()) return false;
  try {
    return window.localStorage.getItem(INTRO_SEEN_KEY) !== '1';
  } catch {
    return true;
  }
}

export default function App() {
  const initialReviewOpen = hasReviewQueryParam();
  const [cinemaRecording, setCinemaRecording] = useState(() => hasCinemaQueryParam());
  const [introActive, setIntroActive] = useState(() => shouldPlayIntro());
  const [robotRunVideoMode, setRobotRunVideoMode] = useState(() => hasRobotRunVideoParam());
  const isVerticalRobotRunVideo = robotRunVideoMode && hasVerticalRobotRunVideoParam();
  const cinemaMode = cinemaRecording || introActive;
  const isVerticalCinema =
    (cinemaRecording && hasVerticalCinemaParam()) || isVerticalRobotRunVideo;
  const [activeZone, setActiveZone] = useState<InteractiveZone | null>(null);
  const [nearCV, setNearCV] = useState(false);
  const [nearAssistant, setNearAssistant] = useState(false);
  const [openSection, setOpenSection] = useState<ZoneId | null>(
    initialReviewOpen ? 'reviews' : null
  );
  const [openReviewForm, setOpenReviewForm] = useState(initialReviewOpen);
  const [resetPropsSignal, setResetPropsSignal] = useState(0);
  const [tourOpen, setTourOpen] = useState(
    () => !initialReviewOpen && !hasCinemaQueryParam() && shouldAutoOpenMobileTour()
  );
  const [openMenuSignal, setOpenMenuSignal] = useState(0);
  const [lightboxImage, setLightboxImage] = useState<string | null>(null);
  const [cvModalOpen, setCvModalOpen] = useState(false);
  const [assistantOpen, setAssistantOpen] = useState(false);
  const [chatOpen, setChatOpen] = useState(false);
  const [isExportingVideo, setIsExportingVideo] = useState(false);
  const [exportProgressSec, setExportProgressSec] = useState(0);
  const [exportNotice, setExportNotice] = useState<string | null>(null);
  const [audioMuted, setAudioMuted] = useState(false);
  const [audioPlaying, setAudioPlaying] = useState(false);
  const welcomeAudioRef = useRef<HTMLAudioElement | null>(null);
  const introActiveRef = useRef(introActive);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const exportTimerRef = useRef<number | null>(null);
  const anyOverlayOpen =
    openSection !== null || lightboxImage !== null || cvModalOpen || assistantOpen;
  const hideUi = anyOverlayOpen || cinemaMode;

  useEffect(() => {
    introActiveRef.current = introActive;
  }, [introActive]);

  // Welcome ElevenLabs voiceover: plays automatically with the intro video and stops immediately if skipped
  useEffect(() => {
    if (cinemaRecording) return;
    const WELCOME_SESSION_KEY = 'portfolio_welcome_played_v1';

    const audio = new Audio('/audio/welcome.mp3');
    audio.preload = 'auto';
    audio.volume = 0.88;
    welcomeAudioRef.current = audio;

    const handleEnded = () => setAudioPlaying(false);
    const handlePause = () => setAudioPlaying(false);
    const handlePlay = () => setAudioPlaying(true);
    audio.addEventListener('ended', handleEnded);
    audio.addEventListener('pause', handlePause);
    audio.addEventListener('play', handlePlay);

    let unlocked = false;
    const cleanupUnlockListeners = () => {
      window.removeEventListener('pointerdown', handleUnlockGesture, true);
      window.removeEventListener('keydown', handleUnlockGesture, true);
    };

    const tryPlayIntroVoice = () => {
      if (unlocked || audio.muted || !introActiveRef.current) return;
      audio
        .play()
        .then(() => {
          unlocked = true;
          try {
            window.sessionStorage.setItem(WELCOME_SESSION_KEY, '1');
          } catch {
            // ignore storage errors
          }
          cleanupUnlockListeners();
        })
        .catch(() => {
          // Autoplay blocked until first user tap/keypress — listeners stay active while intro is running
        });
    };

    const handleUnlockGesture = (ev: Event) => {
      if (!introActiveRef.current) {
        cleanupUnlockListeners();
        return;
      }
      // If user clicked the "Saltar intro" button or pressed Escape/Space/Enter to skip, don't start voice
      const target = ev.target as HTMLElement | null;
      if (target?.closest('.intro-skip-btn')) {
        cleanupUnlockListeners();
        return;
      }
      if (
        ev instanceof KeyboardEvent &&
        (ev.code === 'Escape' || ev.code === 'Space' || ev.code === 'Enter')
      ) {
        cleanupUnlockListeners();
        return;
      }
      tryPlayIntroVoice();
    };

    if (introActiveRef.current) {
      tryPlayIntroVoice();
      window.addEventListener('pointerdown', handleUnlockGesture, true);
      window.addEventListener('keydown', handleUnlockGesture, true);
    }

    return () => {
      cleanupUnlockListeners();
      audio.removeEventListener('ended', handleEnded);
      audio.removeEventListener('pause', handlePause);
      audio.removeEventListener('play', handlePlay);
      audio.pause();
      welcomeAudioRef.current = null;
    };
  }, [cinemaRecording]);

  const handleToggleWelcomeAudio = useCallback(() => {
    const audio = welcomeAudioRef.current;
    if (!audio) return;
    if (audioPlaying) {
      audio.pause();
      audio.muted = true;
      setAudioMuted(true);
      return;
    }
    if (audioMuted) {
      audio.muted = false;
      setAudioMuted(false);
    }
    audio.currentTime = 0;
    audio.play().catch(() => {
      // ignore
    });
  }, [audioMuted, audioPlaying]);

  const stopVideoExport = useCallback(() => {
    if (exportTimerRef.current !== null) {
      window.clearInterval(exportTimerRef.current);
      exportTimerRef.current = null;
    }
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      recorderRef.current.stop();
    }
  }, []);

  const startVideoExport = useCallback(() => {
    if (isExportingVideo) return;
    const canvas = document.querySelector('canvas');
    if (!canvas || typeof canvas.captureStream !== 'function' || typeof MediaRecorder === 'undefined') {
      setExportNotice('Tu navegador no soporta grabación directa. Usá Chrome o Edge.');
      return;
    }

    const mimeCandidates = [
      'video/mp4;codecs=avc1.42E01E',
      'video/mp4;codecs=h264',
      'video/mp4',
      'video/webm;codecs=vp9',
      'video/webm;codecs=vp8',
      'video/webm',
    ];
    const mimeType =
      mimeCandidates.find((m) => MediaRecorder.isTypeSupported(m)) || '';
    const isMp4 = mimeType.includes('mp4');
    const ext = isMp4 ? 'mp4' : 'webm';
    const filename = isVerticalCinema
      ? `portfolio-3d-reels-9x16.${ext}`
      : `portfolio-3d-pc-16x9.${ext}`;

    // Restart the 3D scene & cinema timeline from exact t = 0 BEFORE starting MediaRecorder
    cinemaClock.resetRequested = true;
    cinemaClock.elapsed = 0;
    setResetPropsSignal((n) => n + 1);
    setExportNotice(null);
    setExportProgressSec(0);
    setIsExportingVideo(true);

    const stream = canvas.captureStream(60);
    const chunks: Blob[] = [];
    const recorder = new MediaRecorder(stream, {
      ...(mimeType ? { mimeType } : {}),
      videoBitsPerSecond: 12_000_000,
    });
    recorderRef.current = recorder;

    recorder.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) chunks.push(ev.data);
    };

    recorder.onstop = () => {
      if (exportTimerRef.current !== null) {
        window.clearInterval(exportTimerRef.current);
        exportTimerRef.current = null;
      }
      setIsExportingVideo(false);
      const blob = new Blob(chunks, { type: mimeType || 'video/mp4' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 5000);
      setExportNotice(`¡Listo! Se descargó ${filename}`);
    };

    // Wait 2 animation frames so PhysicsProps rebuilds intact "EMI CAMPOS" & camera snaps to t = 0
    window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => {
        if (recorder.state !== 'inactive') return;
        recorder.start(250);
        let maxCinemaElapsed = 0;
        let passedStart = false;

        exportTimerRef.current = window.setInterval(() => {
          const cElapsed = cinemaClock.elapsed;
          if (cElapsed > 0.5 && cElapsed < 5) {
            passedStart = true;
          }
          if (passedStart && cElapsed > maxCinemaElapsed) {
            maxCinemaElapsed = cElapsed;
          }
          setExportProgressSec(Math.min(CINEMA_TOTAL_DURATION, maxCinemaElapsed));

          const reachedEnd =
            passedStart &&
            (cElapsed >= CINEMA_TOTAL_DURATION - 0.08 ||
              (maxCinemaElapsed > CINEMA_TOTAL_DURATION * 0.85 && cElapsed < 1.0));
          if (reachedEnd) {
            stopVideoExport();
          }
        }, 60);
      });
    });
  }, [isExportingVideo, isVerticalCinema, stopVideoExport]);

  useEffect(() => {
    if (!cinemaRecording || !hasAutoRecordParam()) return;
    const t = window.setTimeout(() => {
      startVideoExport();
    }, 1500);
    return () => window.clearTimeout(t);
    // Run once on mount when ?record=1 is present
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    return () => {
      if (exportTimerRef.current !== null) {
        window.clearInterval(exportTimerRef.current);
      }
      if (recorderRef.current && recorderRef.current.state !== 'inactive') {
        recorderRef.current.stop();
      }
    };
  }, []);

  const { likesCount, hasLiked, liking, giveLike } = usePortfolioLikes();
  const {
    account: robotRunAccount,
    topScores,
    authenticate: authenticateRobotRun,
    logout: logoutRobotRun,
    submitScore,
  } = useRobotRunLeaderboard();

  const {
    onlineCount,
    localColor,
    guestName,
    remoteIds,
    remoteColors,
    localEmote,
    remoteEmotes,
    localChatBubble,
    remoteChatBubbles,
    sendEmote,
    sendChatBubble,
  } = useRealtimeOffice(robotRunAccount?.playerName);

  const {
    messages: chatMessages,
    loading: chatLoading,
    sending: chatSending,
    unreadCount: chatUnreadCount,
    error: chatError,
    clearError: clearChatError,
    sendMessage: sendChatMessage,
  } = useOfficeChat({
    account: robotRunAccount,
    guestName,
    senderColor: localColor,
    isOpen: chatOpen && !hideUi,
    onSentBubble: sendChatBubble,
  });

  const handleNavigateZone = useCallback(
    (id: ZoneId) => {
      if (activeZone?.id === id || openSection !== null) {
        navigationState.autoWalkTarget = null;
        setOpenReviewForm(false);
        setOpenSection(id);
        return;
      }

      const targetZone = ZONES.find((z) => z.id === id);
      if (targetZone) {
        navigationState.autoWalkTarget = {
          x: targetZone.walkTarget[0],
          z: targetZone.walkTarget[1],
          zoneId: id,
        };
      }
    },
    [activeZone, openSection]
  );

  const handleArriveAutoWalk = useCallback((zoneId: ZoneId) => {
    setOpenReviewForm(false);
    setOpenSection(zoneId);
  }, []);

  const handleResetProps = useCallback(() => {
    setResetPropsSignal((n) => n + 1);
    realtimeEvents.sendWorldReset?.();
  }, []);

  useEffect(() => {
    realtimeEvents.onRemoteReset = () => {
      setResetPropsSignal((n) => n + 1);
    };
    return () => {
      realtimeEvents.onRemoteReset = null;
    };
  }, []);

  const handleFinishIntro = useCallback(() => {
    introActiveRef.current = false;
    if (welcomeAudioRef.current) {
      welcomeAudioRef.current.pause();
      welcomeAudioRef.current.currentTime = 0;
    }
    setAudioPlaying(false);
    try {
      window.localStorage.setItem(INTRO_SEEN_KEY, '1');
      window.sessionStorage.setItem('portfolio_welcome_played_v1', '1');
    } catch {
      // ignore storage errors
    }
    setIntroActive(false);
    setResetPropsSignal((n) => n + 1);
  }, []);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isTyping =
        Boolean(target) &&
        (target!.tagName === 'INPUT' ||
          target!.tagName === 'TEXTAREA' ||
          target!.isContentEditable);

      if (e.code === 'Escape' && chatOpen && !hideUi) {
        e.preventDefault();
        setChatOpen(false);
        return;
      }
      if (isTyping) return;

      if (introActive && (e.code === 'Escape' || e.code === 'Space' || e.code === 'Enter')) {
        e.preventDefault();
        handleFinishIntro();
      } else if (e.code === 'Escape' && cinemaRecording) {
        e.preventDefault();
        setCinemaRecording(false);
      } else if (e.code === 'Escape' && assistantOpen) {
        e.preventDefault();
        setAssistantOpen(false);
      } else if (e.code === 'Escape' && cvModalOpen) {
        e.preventDefault();
        setCvModalOpen(false);
      } else if (e.code === 'Escape' && lightboxImage) {
        e.preventDefault();
        setLightboxImage(null);
      } else if (e.code === 'KeyE' && activeZone && !hideUi) {
        e.preventDefault();
        setOpenReviewForm(false);
        setOpenSection(activeZone.id);
      } else if (e.code === 'KeyE' && nearCV && !hideUi) {
        e.preventDefault();
        setCvModalOpen(true);
      } else if (e.code === 'KeyE' && nearAssistant && !hideUi) {
        e.preventDefault();
        setAssistantOpen(true);
      } else if (e.code === 'Escape' && openSection) {
        e.preventDefault();
        setOpenSection(null);
      } else if (e.code === 'KeyF' && !hideUi) {
        e.preventDefault();
        grabState.grabRequested = true;
      } else if (e.code === 'KeyR' && !hideUi) {
        e.preventDefault();
        handleResetProps();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    activeZone,
    nearCV,
    nearAssistant,
    openSection,
    lightboxImage,
    cvModalOpen,
    assistantOpen,
    introActive,
    cinemaRecording,
    chatOpen,
    hideUi,
    handleResetProps,
    handleFinishIntro,
  ]);

  if (robotRunVideoMode) {
    return (
      <main className={`app-root ${isVerticalRobotRunVideo ? 'app-root--vertical-9-16' : ''}`}>
        <StickRun3D
          account={robotRunAccount}
          topScores={topScores}
          videoShowcaseMode
          autoRecord={hasAutoRecordParam()}
          verticalVideo={isVerticalRobotRunVideo}
          onAuth={authenticateRobotRun}
          onLogout={logoutRobotRun}
          onSubmitScore={submitScore}
          onClose={() => setRobotRunVideoMode(false)}
        />
      </main>
    );
  }

  return (
    <main className={`app-root ${isVerticalCinema ? 'app-root--vertical-9-16' : ''}`}>
      <Scene
        activeZone={activeZone}
        modalOpen={anyOverlayOpen}
        cinemaMode={cinemaMode}
        cinemaLoop={cinemaRecording}
        resetPropsSignal={resetPropsSignal}
        likesCount={likesCount}
        topScores={topScores}
        localColor={localColor}
        remoteIds={remoteIds}
        remoteColors={remoteColors}
        localEmote={localEmote}
        remoteEmotes={remoteEmotes}
        localChatBubble={localChatBubble}
        remoteChatBubbles={remoteChatBubbles}
        onZoneChange={setActiveZone}
        onNearCVChange={setNearCV}
        onNearAssistantChange={setNearAssistant}
        onArriveAutoWalk={handleArriveAutoWalk}
        onOpenPressImage={setLightboxImage}
        onOpenCV={() => setCvModalOpen(true)}
        onOpenAssistant={() => setAssistantOpen(true)}
        onCinemaLoopRestart={() => setResetPropsSignal((n) => n + 1)}
        onCinemaComplete={handleFinishIntro}
      />

      {cinemaRecording && (
        <div className="cinema-recorder-bar" aria-label="Exportador de video MP4">
          {!isExportingVideo ? (
            <button
              type="button"
              className="cinema-recorder-btn"
              onClick={startVideoExport}
            >
              <Video size={16} />
              <span>
                Grabar MP4 ({Math.round(CINEMA_TOTAL_DURATION)}s ·{' '}
                {isVerticalCinema ? '9:16' : '16:9'})
              </span>
            </button>
          ) : (
            <button
              type="button"
              className="cinema-recorder-btn cinema-recorder-btn--recording"
              onClick={stopVideoExport}
            >
              <Square size={14} fill="currentColor" />
              <span>
                Grabando... {exportProgressSec.toFixed(1)}s /{' '}
                {CINEMA_TOTAL_DURATION.toFixed(1)}s
              </span>
            </button>
          )}
          {exportNotice && (
            <span className="cinema-recorder-notice">
              <Download size={14} />
              {exportNotice}
            </span>
          )}
        </div>
      )}

      {introActive && (
        <div className="intro-overlay" aria-label="Intro cinematográfica">
          <div className="intro-brand">
            <span className="intro-brand__dot" />
            <span>EMILIANO CAMPOS · PORTFOLIO 3D</span>
          </div>
          <button
            type="button"
            className="intro-skip-btn"
            onClick={handleFinishIntro}
          >
            <span>Saltar intro</span>
            <SkipForward size={17} />
          </button>
        </div>
      )}

      <RealtimeWaypoints
        modalOpen={hideUi}
        onNavigateZone={handleNavigateZone}
      />

      {!cinemaMode && (
        <HUD
          activeZone={activeZone}
          nearCV={nearCV}
          nearAssistant={nearAssistant}
          modalOpen={anyOverlayOpen}
          onlineCount={onlineCount}
          openMenuSignal={openMenuSignal}
          onNavigateZone={handleNavigateZone}
          onOpenSection={(id) => {
            setOpenReviewForm(false);
            setOpenSection(id);
          }}
          onOpenCV={() => setCvModalOpen(true)}
          onOpenAssistant={() => setAssistantOpen(true)}
          onResetProps={handleResetProps}
          onOpenTour={() => setTourOpen(true)}
          onSendEmote={sendEmote}
          audioMuted={audioMuted}
          audioPlaying={audioPlaying}
          onToggleAudio={handleToggleWelcomeAudio}
        />
      )}

      {!hideUi && (
        <OfficeChat
          isOpen={chatOpen}
          onToggle={() => setChatOpen((o) => !o)}
          onlineCount={onlineCount}
          messages={chatMessages}
          loading={chatLoading}
          sending={chatSending}
          unreadCount={chatUnreadCount}
          error={chatError}
          onClearError={clearChatError}
          onSendMessage={sendChatMessage}
          account={robotRunAccount}
          guestName={guestName}
          onAuthenticate={authenticateRobotRun}
          onLogout={logoutRobotRun}
        />
      )}

      <MobileControls
        activeZone={activeZone}
        nearCV={nearCV}
        nearAssistant={nearAssistant}
        modalOpen={hideUi}
        onOpenSection={(id) => {
          setOpenReviewForm(false);
          setOpenSection(id);
        }}
        onOpenCV={() => setCvModalOpen(true)}
        onOpenAssistant={() => setAssistantOpen(true)}
      />

      <MobileTour
        open={tourOpen && !hideUi}
        onClose={() => setTourOpen(false)}
        onOpenMenu={() => setOpenMenuSignal((n) => n + 1)}
      />

      <SecretaryModal
        open={assistantOpen}
        visitorName={robotRunAccount?.playerName ?? null}
        onClose={() => setAssistantOpen(false)}
        onNavigateZone={handleNavigateZone}
        onOpenCV={() => setCvModalOpen(true)}
      />

      {cvModalOpen && (
        <div
          className="lightbox-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Currículum Vitae de Emiliano Campos"
          onClick={() => setCvModalOpen(false)}
        >
          <div className="cv-viewer-modal" onClick={(e) => e.stopPropagation()}>
            <header className="cv-viewer-header">
              <div className="cv-viewer-title">
                <FileText size={18} />
                <span>Currículum Vitae — Emiliano Campos</span>
              </div>
              <div className="cv-viewer-actions">
                <a
                  href="/cv-emiliano-campos.pdf"
                  download="CV-Emiliano-Campos.pdf"
                  className="cv-viewer-btn cv-viewer-btn--primary"
                >
                  <Download size={15} />
                  <span>Descargar PDF</span>
                </a>
                <a
                  href="/cv-emiliano-campos.pdf"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="cv-viewer-btn"
                >
                  <ExternalLink size={15} />
                  <span>Abrir aparte</span>
                </a>
                <button
                  type="button"
                  className="cv-viewer-close"
                  onClick={() => setCvModalOpen(false)}
                  aria-label="Cerrar currículum"
                >
                  <X size={20} />
                </button>
              </div>
            </header>
            <iframe
              src="/cv-emiliano-campos.pdf#view=FitH"
              title="Currículum Vitae de Emiliano Campos"
              className="cv-viewer-iframe"
            />
          </div>
        </div>
      )}

      {lightboxImage && (
        <div
          className="lightbox-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Recorte de diario ampliado"
          onClick={() => setLightboxImage(null)}
        >
          <div className="lightbox-card" onClick={(e) => e.stopPropagation()}>
            <button
              type="button"
              className="lightbox-close"
              onClick={() => setLightboxImage(null)}
              aria-label="Cerrar imagen"
            >
              <X size={22} />
            </button>
            <img
              src={lightboxImage}
              alt="Nota de prensa Mascotas Trelew - Emiliano Campos"
              className="lightbox-img"
            />
          </div>
        </div>
      )}

      <SectionModal
        section={openSection}
        openReviewForm={openReviewForm}
        likesCount={likesCount}
        hasLiked={hasLiked}
        liking={liking}
        topScores={topScores}
        robotRunAccount={robotRunAccount}
        onAuthRobotRun={authenticateRobotRun}
        onLogoutRobotRun={logoutRobotRun}
        onSubmitRobotRunScore={submitScore}
        onGiveLike={giveLike}
        onClose={() => setOpenSection(null)}
      />
    </main>
  );
}
