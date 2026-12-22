import { useNarrow } from '../../lib/media';
import { setState, useApp } from '../../store/appStore';
import type { View } from '../../types';
import { CallStage } from '../calls/CallStage';
import { MembersPanel } from '../members/MembersPanel';
import { ChatHeader } from './ChatHeader';
import { Composer } from './Composer';
import { MessageList } from './MessageList';
import { SidePanel } from './SidePanel';

export function ChatView({ view, conversationKey }: { view: View; conversationKey: string }) {
  const narrow = useNarrow();
  const drawer = useApp((s) => s.membersDrawer);
  return (
    <>
      <ChatHeader view={view} />
      <CallStage view={view} />
      <div className={`chat-body ${narrow && drawer ? 'drawer-open' : ''}`}>
        <div className="chat-column" id="chat-column">
          <MessageList key={conversationKey} conversationKey={conversationKey} view={view} />
          <Composer conversationKey={conversationKey} view={view} />
        </div>
        <MembersPanel view={view} />
        <div className="drawer-backdrop" onClick={() => setState({ membersDrawer: false })} />
      </div>
      <SidePanel />
    </>
  );
}
