import { useMemo } from 'react';
import { Settings2 } from 'lucide-react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { resolveTeammateStatus, type TeammateStatus } from '@cindy/maker-shared/teammate-status';

import { WINDOW_NO_DRAG_STYLE } from '@/components/layout/windowDrag';
import { ChromeIconButton } from '@/components/title-bar/ChromeIconButton';
import {
  useRightSidebarHost,
  type RightSidebarHostBridge,
} from '@/features/right-sidebar/lib/rightSidebarHostContext';
import { useAgentIslandActivityMap } from '@/state/agentIslandActivity';
import type { BotStatusArtwork } from '../../../shared/botStatusArtwork';
import { useRegisterContentHeader } from '../feature-context';
import { BotAddToGroupMenu } from './BotAddToGroupMenu';
import { BotAvatar, type BotAvatarSize } from './BotAvatar';
import { BotChatContentActions } from './BotChatContentActions';
import { BotGlanceButton } from './BotGlancePopover';
import { preloadBotSettingsDrawer } from './botRoutePreload';
import { useBotProfiles, useBotUnreadCounts } from './botStore';
import { isCloudCompanionRemote } from './companionCloudPresentation';
import { useCompanionCloud } from './companionCloudStore';
import { isRemoteBotUnread } from './remoteBotRoster';
import { localTeammateStatus, remoteTeammateStatus } from './teammateRosterStatus';
import { useRemoteBots } from './useRemoteBots';

export interface BotChatIdentity {
  id: string;
  templateId?: string;
  deviceId?: string;
  deviceName?: string;
  sessionId?: string | null;
  name: string;
  avatar?: string | null;
  avatarColor?: string | null;
  statusArtwork?: BotStatusArtwork | null;
  canonicalChat?: boolean;
}

function useBotChatHeaderStatus(bot: BotChatIdentity): TeammateStatus {
  const localBots = useBotProfiles();
  const unreadByBotId = useBotUnreadCounts();
  const remoteBots = useRemoteBots();
  const cloud = useCompanionCloud();
  const islandActivity = useAgentIslandActivityMap();

  if (bot.deviceId) {
    const remoteBot = remoteBots.find((row) => row.id === bot.id && row.deviceId === bot.deviceId);
    if (remoteBot) {
      return remoteTeammateStatus(remoteBot, isRemoteBotUnread(remoteBot), isCloudCompanionRemote(cloud, remoteBot));
    }
    return resolveTeammateStatus({
      online: null,
      quietOffline: isCloudCompanionRemote(cloud, { id: bot.id, deviceId: bot.deviceId }),
    });
  }

  const localBot = localBots.find((row) => row.id === bot.id);
  const unread = (unreadByBotId[bot.id] ?? 0) > 0;
  if (localBot) {
    return localTeammateStatus(localBot, islandActivity, unread);
  }
  return resolveTeammateStatus({
    unread,
    activities: [bot.sessionId ? islandActivity.get(bot.sessionId) : undefined],
  });
}

function useOpenBotSettings() {
  const navigate = useNavigate();
  const location = useLocation();
  return () => {
    const search = new URLSearchParams(location.search);
    search.set('settings', '1');
    navigate(`${location.pathname}?${search.toString()}`);
  };
}

function BotSessionActions({
  bot,
  rightSidebarHost,
}: {
  bot: BotChatIdentity;
  rightSidebarHost?: RightSidebarHostBridge | null;
}) {
  const { t } = useTranslation();
  const openSettings = useOpenBotSettings();
  const cloud = useCompanionCloud();
  const homeKnown =
    cloud.enabled &&
    cloud.actors.some((actor) => actor.externalId === bot.id && !!actor.homeDeviceId);
  return (
    <div className="ml-auto flex shrink-0 items-center gap-1 text-[hsl(var(--titlebar-icon))]">
      {bot.canonicalChat && !bot.deviceId ? <BotAddToGroupMenu botId={bot.id} /> : null}
      {bot.sessionId ? (
        <BotGlanceButton bot={bot} cloudHome={homeKnown} rightSidebarHost={rightSidebarHost} />
      ) : null}
      <ChromeIconButton
        tooltip={t('bots.settings')}
        onClick={openSettings}
        onMouseEnter={preloadBotSettingsDrawer}
        onFocus={preloadBotSettingsDrawer}
        aria-label={t('bots.settings')}
        className="shrink-0 focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"
        style={WINDOW_NO_DRAG_STYLE}
      >
        <Settings2 size={15} aria-hidden />
      </ChromeIconButton>
    </div>
  );
}

export function BotChatLiveAvatar({
  bot,
  size = 'sm',
  className,
}: {
  bot: BotChatIdentity;
  size?: BotAvatarSize;
  className?: string;
}) {
  const status = useBotChatHeaderStatus(bot);
  return <BotAvatar bot={bot} size={size} status={status} className={className} />;
}

export function BotSessionContentHeader({
  bot,
  showActions = true,
  rightSidebarHost,
}: {
  bot: BotChatIdentity;
  showActions?: boolean;
  rightSidebarHost?: RightSidebarHostBridge | null;
}) {
  const { t } = useTranslation();
  const openSettings = useOpenBotSettings();
  return (
    <div
      data-testid="bot-session-content-header"
      className="flex h-full w-full min-w-0 items-center gap-2 pr-2"
    >
      <button
        type="button"
        onClick={openSettings}
        onMouseEnter={preloadBotSettingsDrawer}
        onFocus={preloadBotSettingsDrawer}
        title={bot.deviceName || t('bots.settings')}
        className="flex min-w-0 items-center gap-2 rounded-full px-2 py-1 text-13 font-medium text-[var(--text-primary)] hover:bg-[var(--surface-hover)]"
        style={WINDOW_NO_DRAG_STYLE}
      >
        <BotChatLiveAvatar bot={bot} size="xs" />
        <span className="min-w-0 truncate">{bot.name}</span>
      </button>
      {showActions && <BotSessionActions bot={bot} rightSidebarHost={rightSidebarHost} />}
    </div>
  );
}

export function BotSessionContentHeaderRegistration(props: { bot: BotChatIdentity }) {
  const { bot } = props;
  const rightSidebarHost = useRightSidebarHost();
  const actionsInContent = window.electronAPI?.platform === 'win32';
  useRegisterContentHeader(useMemo(
    () => (
      <BotSessionContentHeader
        bot={bot}
        showActions={!actionsInContent}
        rightSidebarHost={rightSidebarHost}
      />
    ),
    [bot, actionsInContent, rightSidebarHost],
  ));
  return actionsInContent ? (
    <BotChatContentActions>
      <BotSessionActions bot={bot} rightSidebarHost={rightSidebarHost} />
    </BotChatContentActions>
  ) : null;
}
