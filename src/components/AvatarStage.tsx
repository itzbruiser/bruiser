import { useEffect, useState } from 'react';
import { Bot, Mic, Sparkles, AlertTriangle, Brain, Flame } from 'lucide-react';
import { AVATAR_OPTIONS, type AvatarExpression } from '../types/bruiser.ts';

interface AvatarStageProps {
  avatarId: string;
  expression: AvatarExpression;
  botName: string;
  size?: 'sm' | 'md' | 'lg';
  isSpeakingAudio?: boolean;
  audioLevel?: number; // 0..1 live Web Audio RMS level
  customIdleUrl?: string;
  customTalkingUrl?: string;
  customHypedUrl?: string;
  customSarcasticUrl?: string;
  customAlertUrl?: string;
}

const EXPRESSION_META: Record<
  AvatarExpression,
  {
    label: string;
    ringClass: string;
    glowClass: string;
    badgeClass: string;
    motionClass: string;
    accentBar: string;
  }
> = {
  idle: {
    label: 'Listening',
    ringClass: 'ring-white/15',
    glowClass: '',
    badgeClass: 'text-slate-400',
    motionClass: 'animate-bruiser-breathe',
    accentBar: 'bg-violet-400',
  },
  thinking: {
    label: 'Thinking',
    ringClass: 'ring-blue-500/80',
    glowClass: 'shadow-[0_0_24px_rgba(59,130,246,0.35)]',
    badgeClass: 'text-blue-400',
    motionClass: 'animate-bruiser-think',
    accentBar: 'bg-blue-400',
  },
  speaking: {
    label: 'Speaking',
    ringClass: 'ring-violet-500',
    glowClass: 'shadow-[0_0_26px_rgba(139,92,246,0.45)]',
    badgeClass: 'text-violet-300',
    motionClass: 'animate-bruiser-talk',
    accentBar: 'bg-violet-400',
  },
  hyped: {
    label: 'Hyped',
    ringClass: 'ring-cyan-400',
    glowClass: 'shadow-[0_0_32px_rgba(34,211,238,0.55)]',
    badgeClass: 'text-cyan-300',
    motionClass: 'animate-bruiser-hyped',
    accentBar: 'bg-cyan-300',
  },
  sarcastic: {
    label: 'Sarcastic',
    ringClass: 'ring-fuchsia-400',
    glowClass: 'shadow-[0_0_26px_rgba(232,121,249,0.45)]',
    badgeClass: 'text-fuchsia-300',
    motionClass: 'animate-bruiser-sarcastic',
    accentBar: 'bg-fuchsia-400',
  },
  alert: {
    label: 'Alert',
    ringClass: 'ring-amber-400',
    glowClass: 'shadow-[0_0_28px_rgba(251,191,36,0.5)]',
    badgeClass: 'text-amber-300',
    motionClass: 'animate-bruiser-alert',
    accentBar: 'bg-amber-400',
  },
};

function ExpressionIcon({ expression }: { expression: AvatarExpression }) {
  switch (expression) {
    case 'speaking':
      return <Mic className="w-3.5 h-3.5" />;
    case 'hyped':
      return <Flame className="w-3.5 h-3.5" />;
    case 'thinking':
      return <Brain className="w-3.5 h-3.5" />;
    case 'sarcastic':
      return <Sparkles className="w-3.5 h-3.5" />;
    case 'alert':
      return <AlertTriangle className="w-3.5 h-3.5" />;
    default:
      return <Bot className="w-3.5 h-3.5" />;
  }
}

/**
 * Animated 2D/SVG Cyber Co-Host ("Bruiser Live"):
 * - Blinks naturally every ~3.4s
 * - Changes eyes, eyebrows, visor glow, and mouth distinctly for every AvatarExpression
 * - Lip-syncs mouth height to live audioLevel or synthetic speech pulse when talking
 */
function CyberLiveSvg({
  expression,
  mouthOpen,
  blinking,
  botName,
}: {
  expression: AvatarExpression;
  mouthOpen: number; // 0..1
  blinking: boolean;
  botName: string;
}) {
  const accent =
    expression === 'hyped'
      ? '#22d3ee'
      : expression === 'sarcastic'
        ? '#e879f9'
        : expression === 'alert'
          ? '#fbbf24'
          : expression === 'thinking'
            ? '#60a5fa'
            : '#a78bfa';

  const eyeHeight = blinking
    ? 1.5
    : expression === 'hyped'
      ? 11
      : expression === 'alert'
        ? 12
        : expression === 'sarcastic'
          ? 5.5
          : 8.5;

  const leftPupilOffsetX =
    expression === 'sarcastic' ? 4 : expression === 'thinking' ? 3 : 0;
  const pupilOffsetY = expression === 'thinking' ? -2.5 : 0;

  // Dynamic mouth height driven by live audio / speaking state
  const mouthH = Math.max(2, Math.min(14, 2 + mouthOpen * 12));

  return (
    <svg
      viewBox="0 0 120 120"
      className="w-full h-full"
      role="img"
      aria-label={`Animated ${botName} co-host (${expression})`}
    >
      <defs>
        <linearGradient id="bruiserBg" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#161829" />
          <stop offset="100%" stopColor="#090a12" />
        </linearGradient>
        <linearGradient id="bruiserHelmet" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#262942" />
          <stop offset="100%" stopColor="#141626" />
        </linearGradient>
      </defs>

      <rect width="120" height="120" fill="url(#bruiserBg)" />

      {/* Subtle ambient aura */}
      <circle cx="60" cy="62" r="46" fill={accent} fillOpacity="0.12" />

      {/* Headset ear cups */}
      <rect x="12" y="46" width="12" height="32" rx="6" fill="#1e2236" stroke={accent} strokeWidth="2" />
      <rect x="96" y="46" width="12" height="32" rx="6" fill="#1e2236" stroke={accent} strokeWidth="2" />
      <path d="M 18 52 C 18 16, 102 16, 102 52" fill="none" stroke={accent} strokeWidth="3.5" strokeLinecap="round" opacity="0.85" />

      {/* Head / Helmet shell */}
      <rect x="22" y="28" width="76" height="68" rx="26" fill="url(#bruiserHelmet)" stroke="rgba(255,255,255,0.14)" strokeWidth="2" />

      {/* Visor faceplate */}
      <rect x="30" y="40" width="60" height="44" rx="14" fill="#0b0c14" stroke={accent} strokeOpacity="0.55" strokeWidth="1.75" />

      {/* Eyebrows (expressive per mode) */}
      {expression === 'sarcastic' ? (
        <>
          <line x1="38" y1="49" x2="53" y2="51" stroke={accent} strokeWidth="2.8" strokeLinecap="round" />
          <path d="M 67 48 Q 74 42 82 47" fill="none" stroke={accent} strokeWidth="2.8" strokeLinecap="round" />
        </>
      ) : expression === 'alert' ? (
        <>
          <line x1="39" y1="46" x2="53" y2="51" stroke={accent} strokeWidth="3" strokeLinecap="round" />
          <line x1="81" y1="46" x2="67" y2="51" stroke={accent} strokeWidth="3" strokeLinecap="round" />
        </>
      ) : expression === 'hyped' ? (
        <>
          <path d="M 38 49 Q 45 43 53 48" fill="none" stroke={accent} strokeWidth="2.8" strokeLinecap="round" />
          <path d="M 67 48 Q 75 43 82 49" fill="none" stroke={accent} strokeWidth="2.8" strokeLinecap="round" />
        </>
      ) : expression === 'thinking' ? (
        <>
          <line x1="39" y1="48" x2="52" y2="48" stroke={accent} strokeWidth="2.4" strokeLinecap="round" />
          <line x1="68" y1="45" x2="81" y2="48" stroke={accent} strokeWidth="2.4" strokeLinecap="round" />
        </>
      ) : null}

      {/* Eyes */}
      <g transform={`translate(${leftPupilOffsetX}, ${pupilOffsetY})`}>
        {expression === 'hyped' && !blinking ? (
          <>
            <path d="M 39 60 Q 46 50 53 60" fill="none" stroke={accent} strokeWidth="3.5" strokeLinecap="round" />
            <path d="M 67 60 Q 74 50 81 60" fill="none" stroke={accent} strokeWidth="3.5" strokeLinecap="round" />
          </>
        ) : (
          <>
            <rect
              x="40"
              y={59 - eyeHeight / 2}
              width="12"
              height={eyeHeight}
              rx={Math.min(5, eyeHeight / 2)}
              fill={accent}
            />
            <rect
              x="68"
              y={59 - eyeHeight / 2}
              width="12"
              height={eyeHeight}
              rx={Math.min(5, eyeHeight / 2)}
              fill={accent}
            />
          </>
        )}
      </g>

      {/* Mouth / Audio-reactive equalizer */}
      {mouthOpen > 0.08 ? (
        <rect
          x="47"
          y={75 - mouthH / 2}
          width="26"
          height={mouthH}
          rx={Math.min(6, mouthH / 2)}
          fill={accent}
          fillOpacity="0.92"
        />
      ) : expression === 'sarcastic' ? (
        <path d="M 48 75 Q 62 76 74 70" fill="none" stroke={accent} strokeWidth="2.8" strokeLinecap="round" />
      ) : expression === 'alert' ? (
        <ellipse cx="60" cy="75" rx="6" ry="4.5" fill="none" stroke={accent} strokeWidth="2.6" />
      ) : expression === 'thinking' ? (
        <line x1="51" y1="75" x2="68" y2="73" stroke={accent} strokeWidth="2.6" strokeLinecap="round" />
      ) : (
        <path d="M 48 73 Q 60 80 72 73" fill="none" stroke={accent} strokeWidth="2.8" strokeLinecap="round" />
      )}

      {/* Boom mic arm */}
      <path d="M 22 72 Q 30 88 46 86" fill="none" stroke="#475569" strokeWidth="2.5" strokeLinecap="round" />
      <circle cx="47" cy="86" r="3" fill={accent} />

      {/* Expression accent glyphs */}
      {expression === 'thinking' && (
        <g fill={accent}>
          <circle cx="93" cy="24" r="3" opacity="0.9" />
          <circle cx="101" cy="17" r="4" opacity="0.75" />
        </g>
      )}
      {expression === 'alert' && (
        <text x="95" y="28" fill="#fbbf24" fontSize="18" fontWeight="bold">
          !
        </text>
      )}
      {expression === 'hyped' && (
        <text x="91" y="28" fill="#22d3ee" fontSize="16" fontWeight="bold">
          ★
        </text>
      )}
    </svg>
  );
}

export function AvatarStage({
  avatarId,
  expression,
  botName,
  size = 'md',
  isSpeakingAudio = false,
  audioLevel = 0,
  customIdleUrl = '',
  customTalkingUrl = '',
  customHypedUrl = '',
  customSarcasticUrl = '',
  customAlertUrl = '',
}: AvatarStageProps) {
  const [imgFailed, setImgFailed] = useState(false);
  const [talkingImgFailed, setTalkingImgFailed] = useState(false);
  const [blinking, setBlinking] = useState(false);
  const [syntheticMouth, setSyntheticMouth] = useState(0);

  const presetAvatar = AVATAR_OPTIONS.find((a) => a.id === avatarId) ?? AVATAR_OPTIONS[0];
  const meta = EXPRESSION_META[expression] ?? EXPRESSION_META.idle;
  const activeSpeaking = isSpeakingAudio || expression === 'speaking' || expression === 'hyped';
  const isCyberLive = avatarId === 'cyber-live';
  const isCustom = avatarId === 'custom';

  // Pick per-expression custom PNGTuber slot with smart fallback
  let customImage = customIdleUrl || customTalkingUrl;
  if (isCustom) {
    if (expression === 'hyped' && customHypedUrl) {
      customImage = customHypedUrl;
    } else if (expression === 'sarcastic' && customSarcasticUrl) {
      customImage = customSarcasticUrl;
    } else if (expression === 'alert' && customAlertUrl) {
      customImage = customAlertUrl;
    } else if (activeSpeaking && customTalkingUrl) {
      customImage = customTalkingUrl;
    } else {
      customImage = customIdleUrl || customTalkingUrl;
    }
  }

  const resolvedUrl = isCustom && customImage ? customImage : presetAvatar.imageUrl;
  const talkingFrameUrl = !isCustom && !isCyberLive ? presetAvatar.talkingImageUrl || '' : '';
  const displayAvatarName = isCustom && customImage ? 'Custom PNGTuber' : presetAvatar.name;

  useEffect(() => {
    setImgFailed(false);
    setTalkingImgFailed(false);
  }, [resolvedUrl, talkingFrameUrl]);

  // Natural blinking loop for Bruiser Live animated avatar
  useEffect(() => {
    if (!isCyberLive) return;
    let blinkTimeout: number | null = null;
    const interval = window.setInterval(() => {
      setBlinking(true);
      blinkTimeout = window.setTimeout(() => setBlinking(false), 140);
    }, 3400);
    return () => {
      window.clearInterval(interval);
      if (blinkTimeout !== null) window.clearTimeout(blinkTimeout);
    };
  }, [isCyberLive]);

  // Rhythmic syllable cadence for mouth animation when audio RMS isn't streaming
  useEffect(() => {
    if (!activeSpeaking || audioLevel > 0.05) {
      setSyntheticMouth(0);
      return;
    }
    let tick = 0;
    const interval = window.setInterval(() => {
      tick += 1;
      // Natural open/closed speech cadence (~70% open syllables, ~30% brief pauses)
      const isOpenBeat = tick % 3 !== 0;
      setSyntheticMouth(isOpenBeat ? 0.45 + Math.random() * 0.5 : 0.08 + Math.random() * 0.14);
    }, 115);
    return () => window.clearInterval(interval);
  }, [activeSpeaking, audioLevel]);

  const effectiveMouth = Math.max(audioLevel, syntheticMouth);
  const showTalkingFrame =
    Boolean(talkingFrameUrl) &&
    !talkingImgFailed &&
    activeSpeaking &&
    (audioLevel > 0.08 || effectiveMouth > 0.32);

  const dynamicScale = activeSpeaking ? 1 + Math.min(0.06, effectiveMouth * 0.06) : 1;

  const dimensions =
    size === 'lg' ? 'w-32 h-32' : size === 'sm' ? 'w-16 h-16' : 'w-24 h-24';

  const motionClass =
    isSpeakingAudio && expression === 'idle' ? 'animate-bruiser-talk' : meta.motionClass;

  return (
    <div className="flex flex-col items-center gap-2">
      <div className="relative flex items-center justify-center">
        <div
          style={{ transform: `scale(${dynamicScale.toFixed(3)})` }}
          className={`relative rounded-2xl overflow-hidden bg-[#11121A] ring-2 transition-shadow duration-200 ${dimensions} ${meta.ringClass} ${meta.glowClass} ${motionClass}`}
        >
          {isCyberLive ? (
            <CyberLiveSvg
              expression={expression}
              mouthOpen={effectiveMouth}
              blinking={blinking}
              botName={botName}
            />
          ) : !imgFailed && resolvedUrl ? (
            <>
              <img
                src={resolvedUrl}
                alt={`${botName} virtual co-host avatar (${displayAvatarName})`}
                referrerPolicy="no-referrer"
                onError={() => setImgFailed(true)}
                className="w-full h-full object-cover block"
              />
              {talkingFrameUrl && !talkingImgFailed && (
                <img
                  src={talkingFrameUrl}
                  alt=""
                  aria-hidden="true"
                  referrerPolicy="no-referrer"
                  onError={() => setTalkingImgFailed(true)}
                  className={`absolute inset-0 w-full h-full object-cover transition-opacity duration-75 pointer-events-none ${
                    showTalkingFrame ? 'opacity-100' : 'opacity-0'
                  }`}
                />
              )}
              {expression !== 'idle' && (
                <span
                  aria-hidden="true"
                  className={`absolute top-1.5 right-1.5 p-1 rounded-lg bg-black/70 border border-white/15 ${meta.badgeClass}`}
                >
                  <ExpressionIcon expression={expression} />
                </span>
              )}
            </>
          ) : (
            <div className="w-full h-full flex flex-col items-center justify-center bg-gradient-to-br from-violet-950 via-[#12131d] to-blue-950 text-violet-200">
              <Bot className="w-9 h-9 mb-1" />
              <span className="text-xs font-medium">{displayAvatarName}</span>
            </div>
          )}

          {/* Live audio-reactive equalizer bar strip when speaking */}
          {activeSpeaking && (
            <div
              aria-hidden="true"
              className="absolute bottom-1.5 left-1/2 -translate-x-1/2 flex items-end gap-0.5 px-1.5 py-0.5 rounded-full bg-black/70"
            >
              {[0.55, 1, 0.75, 0.9, 0.5].map((mult, idx) => (
                <span
                  key={idx}
                  className={`w-1 rounded-full ${meta.accentBar} transition-all duration-75`}
                  style={{
                    height: `${Math.max(3, Math.round(4 + effectiveMouth * 12 * mult))}px`,
                  }}
                />
              ))}
            </div>
          )}
        </div>
      </div>

      <div className="flex items-center gap-2 text-xs font-medium">
        <span className={`inline-flex items-center gap-1.5 ${meta.badgeClass}`}>
          <ExpressionIcon expression={expression} />
          <span>{meta.label}</span>
        </span>
        <span aria-hidden="true" className="text-slate-600">
          ·
        </span>
        <span className="text-slate-400">{displayAvatarName}</span>
      </div>
    </div>
  );
}
