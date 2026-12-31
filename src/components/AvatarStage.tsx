import { useState } from 'react';
import { Bot, Mic, Sparkles, AlertTriangle, Brain, Flame } from 'lucide-react';
import { AVATAR_OPTIONS, type AvatarExpression } from '../types/bruiser.ts';

interface AvatarStageProps {
  avatarId: string;
  expression: AvatarExpression;
  botName: string;
  size?: 'sm' | 'md' | 'lg';
  isSpeakingAudio?: boolean;
}

const EXPRESSION_META: Record<
  AvatarExpression,
  { label: string; ringClass: string; badgeClass: string }
> = {
  idle: {
    label: 'Listening',
    ringClass: 'ring-white/10',
    badgeClass: 'text-slate-400',
  },
  thinking: {
    label: 'Thinking',
    ringClass: 'ring-blue-500/60',
    badgeClass: 'text-blue-400',
  },
  speaking: {
    label: 'Speaking',
    ringClass: 'ring-violet-500',
    badgeClass: 'text-violet-300',
  },
  hyped: {
    label: 'Hyped',
    ringClass: 'ring-blue-400',
    badgeClass: 'text-blue-300',
  },
  sarcastic: {
    label: 'Sarcastic',
    ringClass: 'ring-purple-400',
    badgeClass: 'text-purple-300',
  },
  alert: {
    label: 'Alert',
    ringClass: 'ring-amber-500',
    badgeClass: 'text-amber-300',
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

export function AvatarStage({
  avatarId,
  expression,
  botName,
  size = 'md',
  isSpeakingAudio = false,
}: AvatarStageProps) {
  const [imgFailed, setImgFailed] = useState(false);
  const avatar = AVATAR_OPTIONS.find((a) => a.id === avatarId) ?? AVATAR_OPTIONS[0];
  const meta = EXPRESSION_META[expression] ?? EXPRESSION_META.idle;
  const activeSpeaking = isSpeakingAudio || expression === 'speaking' || expression === 'hyped';

  const dimensions =
    size === 'lg' ? 'w-36 h-36' : size === 'sm' ? 'w-14 h-14' : 'w-24 h-24';

  return (
    <div className="flex flex-col items-center gap-3">
      <div className="relative flex items-center justify-center">
        <div
          className={`rounded-2xl overflow-hidden bg-[#11121A] ring-2 transition-transform duration-200 ${dimensions} ${meta.ringClass} ${
            activeSpeaking ? 'animate-bruiser-ring scale-[1.03]' : 'animate-bruiser-breathe'
          }`}
        >
          {!imgFailed ? (
            <img
              src={avatar.imageUrl}
              alt={`${botName} virtual co-host avatar (${avatar.name})`}
              referrerPolicy="no-referrer"
              onError={() => setImgFailed(true)}
              className="w-full h-full object-cover"
            />
          ) : (
            <div className="w-full h-full flex flex-col items-center justify-center bg-gradient-to-br from-violet-950 via-[#12131d] to-blue-950 text-violet-200">
              <Bot className="w-10 h-10 mb-1" />
              <span className="text-xs font-medium">{avatar.name}</span>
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
        <span className="text-slate-400">{avatar.name}</span>
      </div>
    </div>
  );
}
