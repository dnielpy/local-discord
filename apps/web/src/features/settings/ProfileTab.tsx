import { useRef, useState } from 'react';
import { updateMe } from '../../controllers/directory';
import { toast } from '../../controllers/ui';
import { api, errorMessage } from '../../lib/api';
import { useApp } from '../../store/appStore';
import { ProfileCard } from '../profile/Profile';

const BANNER_COLORS = ['#5865F2', '#3BA55C', '#FAA61A', '#ED4245', '#EB459E', '#00A8FC', '#9B59B6', '#1ABC9C', '#E67E22', '#2C2F33', '#99AAB5', '#F1C40F'];

interface Draft {
  displayName: string;
  about: string;
  bannerColor: string;
  customStatus: string;
  avatar: string | null;
  avatarFile: File | null | undefined;
}

export function ProfileTab() {
  const me = useApp((s) => s.me!);
  const initial = (): Draft => ({
    displayName: me.displayName,
    about: me.about,
    bannerColor: me.bannerColor,
    customStatus: me.customStatus,
    avatar: me.avatar,
    avatarFile: undefined,
  });
  const [draft, setDraft] = useState<Draft>(initial);
  const fileInput = useRef<HTMLInputElement>(null);
  const patch = (next: Partial<Draft>) => setDraft((d) => ({ ...d, ...next }));
  const dirty =
    draft.displayName !== me.displayName ||
    draft.about !== me.about ||
    draft.bannerColor !== me.bannerColor ||
    draft.avatarFile !== undefined ||
    draft.customStatus !== me.customStatus;
  const save = async () => {
    const body: Record<string, unknown> = {
      displayName: draft.displayName,
      about: draft.about,
      bannerColor: draft.bannerColor,
      customStatus: draft.customStatus,
    };
    try {
      if (draft.avatarFile) body.avatar = (await api.upload(draft.avatarFile, () => {})).file;
      else if (draft.avatarFile === null) body.avatar = null;
      const user = await updateMe(body);
      setDraft({ displayName: user.displayName, about: user.about, bannerColor: user.bannerColor, customStatus: user.customStatus, avatar: user.avatar, avatarFile: undefined });
      toast('Perfil actualizado.', 'ok');
    } catch (err) {
      toast(errorMessage(err), 'error');
    }
  };
  const previewUser = { ...me, displayName: draft.displayName || me.username, about: draft.about, bannerColor: draft.bannerColor, avatar: draft.avatar, customStatus: draft.customStatus };
  return (
    <>
      <h2>Perfiles</h2>
      <div className="profile-editor">
        <div className="form">
          <div className="field">
            <label>Nombre visible</label>
            <input className="input" id="pe-name" maxLength={32} value={draft.displayName} onChange={(e) => patch({ displayName: e.target.value })} />
          </div>
          <div className="field">
            <label>Avatar</label>
            <div style={{ display: 'flex', gap: 8 }}>
              <button className="btn small" onClick={() => fileInput.current?.click()}>
                Cambiar avatar
              </button>
              {me.avatar && (
                <button className="btn ghost small" onClick={() => patch({ avatarFile: null, avatar: null })}>
                  Quitar avatar
                </button>
              )}
            </div>
            <input
              type="file"
              id="pe-avatar-file"
              accept="image/*"
              hidden
              ref={fileInput}
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = '';
                if (!file) return;
                if (file.size > 8 * 1024 * 1024) return toast('El avatar debe pesar menos de 8 MB.', 'error');
                patch({ avatarFile: file, avatar: URL.createObjectURL(file) });
              }}
            />
          </div>
          <div className="field">
            <label>Color del banner</label>
            <div className="color-row">
              {BANNER_COLORS.map((color) => (
                <button
                  key={color}
                  style={{ background: color }}
                  className={color.toLowerCase() === (draft.bannerColor || '').toLowerCase() ? 'sel' : ''}
                  onClick={() => patch({ bannerColor: color })}
                />
              ))}
              <input
                type="color"
                id="pe-color"
                value={draft.bannerColor || '#5865f2'}
                onChange={(e) => patch({ bannerColor: e.target.value })}
                style={{ width: 40, height: 40, border: 0, padding: 0, background: 'none', cursor: 'pointer' }}
              />
            </div>
          </div>
          <div className="field">
            <label>Estado personalizado</label>
            <input
              className="input"
              id="pe-status"
              maxLength={128}
              value={draft.customStatus}
              placeholder="¿Qué estás haciendo?"
              onChange={(e) => patch({ customStatus: e.target.value })}
            />
          </div>
          <div className="field">
            <label>Sobre mí</label>
            <textarea
              className="input"
              id="pe-about"
              maxLength={190}
              rows={4}
              placeholder="Cuéntale a la gente algo sobre ti"
              value={draft.about}
              onChange={(e) => patch({ about: e.target.value })}
            />
            <div className="hint" id="pe-count">
              {190 - draft.about.length}
            </div>
          </div>
        </div>
        <div className="preview">
          <div className="field">
            <label>Vista previa</label>
          </div>
          <div id="profile-preview">
            <div className="popout" style={{ position: 'relative' }}>
              <ProfileCard user={previewUser} />
            </div>
          </div>
        </div>
      </div>
      {dirty && (
        <div className="save-bar">
          <span>¡Cuidado! Tienes cambios sin guardar.</span>
          <div style={{ display: 'flex', gap: 8 }}>
            <button className="btn ghost small" onClick={() => setDraft(initial())}>
              Restablecer
            </button>
            <button className="btn success small" onClick={save}>
              Guardar cambios
            </button>
          </div>
        </div>
      )}
    </>
  );
}
