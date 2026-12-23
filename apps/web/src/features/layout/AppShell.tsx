import { useRef, type TouchEvent } from 'react';
import { setNav } from '../../controllers/ui';
import { isMobile } from '../../lib/media';
import { useApp } from '../../store/appStore';
import { AdminView } from '../admin/AdminView';
import { AllChatsView } from '../admin/AllChatsView';
import { ChatHeader } from '../chat/ChatHeader';
import { ChatView } from '../chat/ChatView';
import { VoiceView } from '../calls/VoiceView';
import { HomeView } from '../home/HomeView';
import { Rail } from './Rail';
import { Sidebar } from './Sidebar';

function Main() {
  const view = useApp((s) => s.view);
  const openKey = useApp((s) => s.openKey);
  let content;
  if (view.kind === 'home') content = <HomeView />;
  else if (view.kind === 'admin') content = <AdminView />;
  else if (view.kind === 'chats') content = <AllChatsView />;
  else if (view.kind === 'voice')
    content = (
      <>
        <ChatHeader view={view} />
        <VoiceView channelId={view.id} />
      </>
    );
  else if (openKey) content = <ChatView view={view} conversationKey={openKey} />;
  return (
    <main className="main" id="main">
      {content}
    </main>
  );
}

export function AppShell() {
  const navOpen = useApp((s) => s.navOpen);
  const swipe = useRef<{ x: number; y: number; open: boolean; time: number } | null>(null);
  const onTouchStart = (e: TouchEvent) => {
    if (!isMobile() || e.touches.length !== 1) return;
    if ((e.target as Element).closest('.call-tiles, .composer-uploads, input[type="range"]')) return;
    const t = e.touches[0];
    swipe.current = { x: t.clientX, y: t.clientY, open: navOpen, time: Date.now() };
  };
  const onTouchEnd = (e: TouchEvent) => {
    const start = swipe.current;
    swipe.current = null;
    if (!start) return;
    const t = e.changedTouches[0];
    const dx = t.clientX - start.x;
    const dy = t.clientY - start.y;
    if (Date.now() - start.time < 600 && Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.6) {
      if (dx > 0 && !start.open && start.x < window.innerWidth * 0.6) setNav(true);
      else if (dx < 0 && start.open) setNav(false);
    }
  };
  return (
    <div className={`app ${navOpen ? 'nav-open' : ''}`} id="app" onTouchStart={onTouchStart} onTouchEnd={onTouchEnd}>
      <div className="nav" id="nav">
        <Rail />
        <Sidebar />
      </div>
      <div className="nav-backdrop" onClick={() => setNav(false)} />
      <Main />
    </div>
  );
}
