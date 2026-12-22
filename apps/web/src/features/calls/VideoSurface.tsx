import { useEffect, useRef } from 'react';
import { Avatar } from '../../components/Avatar';
import { Icon } from '../../components/Icon';
import { useVideoFit } from '../../hooks/useVideoFit';
import { useVoice } from '../../hooks/useVoice';
import { useApp } from '../../store/appStore';
import { userIn } from '../../store/selectors';

function StreamVideo({ stream, mirror }: { stream: MediaStream; mirror?: boolean }) {
  const ref = useRef<HTMLVideoElement>(null);
  useVideoFit(ref);
  useEffect(() => {
    const video = ref.current!;
    if (video.srcObject !== stream) video.srcObject = stream;
    video.play().catch(() => {});
  }, [stream]);
  return <video ref={ref} muted playsInline autoPlay className={mirror ? 'mirror' : undefined} />;
}

function RelayImage({ userId, initial }: { userId: number; initial: string }) {
  const voice = useVoice();
  const ref = useRef<HTMLImageElement>(null);
  useVideoFit(ref);
  useEffect(() => voice.onRelayFrame(userId, (url) => {
    if (ref.current) ref.current.src = url;
  }), [voice, userId]);
  return <img ref={ref} alt="" src={initial} data-relay-video={userId} />;
}

export function VideoSurface({ userId }: { userId: number }) {
  const voice = useVoice();
  const isMe = useApp((s) => s.me?.id === userId);
  const user = useApp((s) => userIn(s, userId));
  let content;
  if (isMe) {
    content = voice.camStream ? (
      <StreamVideo stream={voice.camStream} mirror={voice.facing === 'user'} />
    ) : (
      <div className="video-wait">
        <Icon name="videoOff" size={28} />
      </div>
    );
  } else {
    const source = voice.remoteVideo(userId);
    if (source?.kind === 'stream') content = <StreamVideo stream={source.stream} />;
    else if (source?.kind === 'img') content = <RelayImage userId={userId} initial={source.url} />;
    else
      content = (
        <div className="video-wait">
          <Avatar user={user} size={64} />
          <span>Conectando vídeo…</span>
        </div>
      );
  }
  return (
    <div className="tile-video" data-video-for={userId}>
      {content}
    </div>
  );
}
