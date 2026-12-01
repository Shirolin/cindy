import { useState } from 'react';

import { BotAvatar } from '../../../src/renderer/features/bots/BotAvatar';
import { mountPage } from '../../ui-page/harness';

const bot = { name: 'Cindy', avatar: '', avatarColor: 'violet' };

type Status = 'idle' | 'running' | 'done';

/** One avatar whose status the check switches by clicking a real button. */
function Harness() {
  const [status, setStatus] = useState<Status>('idle');
  return (
    <div className="flex items-center gap-3 p-6">
      <span data-status-avatar>
        <BotAvatar bot={bot} size="row" status={status} />
      </span>
      <button type="button" onClick={() => setStatus('running')}>running</button>
      <button type="button" onClick={() => setStatus('done')}>done</button>
    </div>
  );
}

void mountPage({ render: () => <Harness /> });
