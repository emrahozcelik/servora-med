/** @vitest-environment jsdom */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { AppShell } from '../src/AppShell';
import { UserDetailView } from '../src/UserManagement';
import { InstallOpportunityProvider, type InstallOpportunityController } from '../src/install/InstallOpportunity';
import { getCurrentUser, type CurrentUser } from '../src/services/api';
import { userAvatarSrc } from '../src/services/avatar-api';
import { getUser, type ManagedUser } from '../src/services/people-api';
import { ProfileSettingsPage } from '../src/settings/SettingsPages';
import {
  avatarSourceRect,
  AVATAR_MAX_OUTPUT_BYTES,
  AVATAR_MAX_SOURCE_BYTES,
  prepareAvatarBlob,
  type AvatarCanvasLike,
} from '../src/settings/avatar-image';
import { ShellUserMenu } from '../src/shell/ShellUserMenu';
import { UserAvatar } from '../src/ui/antd/UserAvatar';
import { stubDesktopMatchMedia } from './antd-match-media';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const avatarMocks = vi.hoisted(() => ({
  prepareAvatarBlob: vi.fn(),
  uploadUserAvatar: vi.fn(),
  removeUserAvatar: vi.fn(),
}));

vi.mock('../src/settings/avatar-image', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/settings/avatar-image')>()),
  prepareAvatarBlob: (...args: Parameters<typeof prepareAvatarBlob>) =>
    avatarMocks.prepareAvatarBlob(...args),
}));

vi.mock('../src/services/avatar-api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/services/avatar-api')>()),
  uploadUserAvatar: (...args: unknown[]) => avatarMocks.uploadUserAvatar(...args),
  removeUserAvatar: (...args: unknown[]) => avatarMocks.removeUserAvatar(...args),
}));

const baseUser: CurrentUser = {
  id: 'user-1',
  organizationId: 'org-1',
  name: 'Ayşe Yılmaz',
  email: 'ayse@example.com',
  role: 'STAFF',
  mustChangePassword: false,
  isActive: true,
  version: 1,
  avatarVersion: null,
  capabilities: { overviewDashboard: false, calendar: false, messaging: false },
  support: { displayLabel: 'Destek', email: null, helpUrl: null },
};

const managedBase: ManagedUser = {
  id: 'staff-2',
  organizationId: 'org-1',
  name: 'Mehmet Demir',
  email: 'mehmet@example.com',
  role: 'STAFF',
  mustChangePassword: false,
  isActive: true,
  version: 1,
  avatarVersion: null,
  lastLoginAt: null,
  createdAt: '2026-07-12T08:00:00Z',
  updatedAt: '2026-07-12T08:00:00Z',
};

const fakeInstallSnapshot = {
  canPrompt: false,
  installed: false,
  outcome: null,
  appleCandidate: false,
  guidanceDismissed: false,
  shouldOfferAppleGuidance: false,
};

const fakeInstallController: InstallOpportunityController = {
  start: () => {},
  stop: () => {},
  subscribe: () => () => {},
  getSnapshot: () => fakeInstallSnapshot,
  prompt: async () => {},
  dismissGuidance: () => {},
  resetGuidance: () => {},
};

function makeFakeCanvas(
  handler: (type: string | undefined, quality: number | undefined) => Blob | null,
): AvatarCanvasLike {
  return {
    width: 256,
    height: 256,
    getContext: () => ({
      drawImage: vi.fn(),
    }),
    toBlob: (callback, type, quality) => {
      callback(handler(type, quality));
    },
  };
}

describe('profile avatar UI, helpers, and parsers', () => {
  let container: HTMLDivElement;
  let root: Root;
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    stubDesktopMatchMedia();
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
    avatarMocks.prepareAvatarBlob.mockReset();
    avatarMocks.uploadUserAvatar.mockReset();
    avatarMocks.removeUserAvatar.mockReset();
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it('shows notice and Fotoğraf yükle when user has no photo', async () => {
    await act(async () => root.render(
      <MemoryRouter>
        <ProfileSettingsPage user={baseUser} />
      </MemoryRouter>,
    ));

    expect(container.textContent).toContain(
      'Profil fotoğrafınız organizasyondaki kullanıcılara adınızın yanında gösterilir. Fotoğrafı istediğiniz zaman kaldırabilirsiniz; işten ayrılışınızda silinir.',
    );
    const buttons = Array.from(container.querySelectorAll('button'));
    expect(buttons.map((b) => b.textContent?.trim())).toEqual(['Fotoğraf yükle']);
    const fileInput = container.querySelector<HTMLInputElement>('input[type="file"]');
    expect(fileInput).not.toBeNull();
    expect(fileInput?.getAttribute('accept')).toBe('image/jpeg,image/png,image/webp');
    expect(fileInput?.getAttribute('aria-label')).toBeTruthy();
  });

  it('shows preview with Vazgeç before Fotoğrafı kaydet in DOM order, saves via PUT, and refreshes identity', async () => {
    const preparedBlob = new Blob([new Uint8Array(128)], { type: 'image/webp' });
    avatarMocks.prepareAvatarBlob.mockResolvedValue(preparedBlob);
    avatarMocks.uploadUserAvatar.mockResolvedValue({ avatarVersion: 'deadbeef' });
    const onIdentityChanged = vi.fn();

    const createObjectUrlSpy = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:preview-1');
    const revokeObjectUrlSpy = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});

    await act(async () => root.render(
      <MemoryRouter>
        <ProfileSettingsPage user={baseUser} onIdentityChanged={onIdentityChanged} />
      </MemoryRouter>,
    ));

    const fileInput = container.querySelector<HTMLInputElement>('input[type="file"]')!;
    const file = new File(['raw'], 'avatar.png', { type: 'image/png' });
    Object.defineProperty(fileInput, 'files', { value: [file], configurable: true });
    await act(async () => {
      fileInput.dispatchEvent(new Event('change', { bubbles: true }));
    });

    const footerButtons = Array.from(container.querySelectorAll('.profile-photo-actions button'));
    expect(footerButtons.map((b) => b.textContent?.trim())).toEqual(['Vazgeç', 'Fotoğrafı kaydet']);
    expect(createObjectUrlSpy).toHaveBeenCalledWith(preparedBlob);

    await act(async () => {
      (footerButtons[1] as HTMLButtonElement).click();
    });

    expect(avatarMocks.uploadUserAvatar).toHaveBeenCalledWith('user-1', preparedBlob);
    expect(onIdentityChanged).toHaveBeenCalledTimes(1);
    const status = container.querySelector('[role="status"]');
    expect(status?.textContent).toBe('Profil fotoğrafı güncellendi.');
    expect(revokeObjectUrlSpy).toHaveBeenCalledWith('blob:preview-1');
  });

  it('moves keyboard focus with the photo step and keeps the file input out of Tab order (lead review)', async () => {
    const preparedBlob = new Blob([new Uint8Array(128)], { type: 'image/webp' });
    avatarMocks.prepareAvatarBlob.mockResolvedValue(preparedBlob);
    avatarMocks.uploadUserAvatar.mockResolvedValue({ avatarVersion: 'feedface' });
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:preview-focus');
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});

    await act(async () => root.render(
      <MemoryRouter>
        <ProfileSettingsPage user={baseUser} />
      </MemoryRouter>,
    ));

    const fileInput = container.querySelector<HTMLInputElement>('input[type="file"]')!;
    expect(fileInput.tabIndex).toBe(-1);
    const choose = async () => {
      Object.defineProperty(fileInput, 'files', { value: [new File(['raw'], 'a.png', { type: 'image/png' })], configurable: true });
      await act(async () => { fileInput.dispatchEvent(new Event('change', { bubbles: true })); });
    };

    const protectedDraft = () => !window.dispatchEvent(new Event('beforeunload', { cancelable: true }));
    await choose();
    expect(protectedDraft()).toBe(true);
    expect(document.activeElement?.textContent?.trim()).toBe('Fotoğrafı kaydet');

    const cancel = Array.from(container.querySelectorAll<HTMLButtonElement>('.profile-photo-actions button'))[0]!;
    await act(async () => { cancel.click(); });
    expect(protectedDraft()).toBe(false);
    expect(document.activeElement?.textContent?.trim()).toBe('Fotoğraf yükle');

    await choose();
    const save = Array.from(container.querySelectorAll<HTMLButtonElement>('.profile-photo-actions button'))[1]!;
    await act(async () => { save.click(); });
    expect(protectedDraft()).toBe(false);
    expect(document.activeElement?.textContent?.trim()).toBe('Fotoğrafı değiştir');
  });

  it('focuses the alert when image preparation or upload fails and keeps preview on upload error', async () => {
    const preparedBlob = new Blob([new Uint8Array(128)], { type: 'image/webp' });
    avatarMocks.prepareAvatarBlob.mockRejectedValueOnce(new Error('Görsel dosyası 15 MB sınırını aşıyor.'));

    await act(async () => root.render(
      <MemoryRouter>
        <ProfileSettingsPage user={baseUser} />
      </MemoryRouter>,
    ));

    const fileInput = container.querySelector<HTMLInputElement>('input[type="file"]')!;
    const file = new File(['raw'], 'big.png', { type: 'image/png' });
    Object.defineProperty(fileInput, 'files', { value: [file], configurable: true });
    await act(async () => {
      fileInput.dispatchEvent(new Event('change', { bubbles: true }));
    });

    const alert = container.querySelector<HTMLElement>('[role="alert"]');
    expect(alert?.textContent).toBe('Görsel dosyası 15 MB sınırını aşıyor.');
    expect(document.activeElement).toBe(alert);

    avatarMocks.prepareAvatarBlob.mockResolvedValueOnce(preparedBlob);
    avatarMocks.uploadUserAvatar.mockRejectedValueOnce(new Error('Sunucuya ulaşılamadı.'));

    Object.defineProperty(fileInput, 'files', { value: [file], configurable: true });
    await act(async () => {
      fileInput.dispatchEvent(new Event('change', { bubbles: true }));
    });

    const saveBtn = Array.from(container.querySelectorAll('.profile-photo-actions button'))
      .find((b) => b.textContent?.trim() === 'Fotoğrafı kaydet') as HTMLButtonElement;
    await act(async () => {
      saveBtn.click();
    });

    const retryAlert = container.querySelector<HTMLElement>('[role="alert"]');
    expect(retryAlert?.textContent).toBe('Sunucuya ulaşılamadı.');
    expect(document.activeElement).toBe(retryAlert);
    // Preview stays in place for manual retry.
    expect(container.textContent).toContain('Fotoğrafı kaydet');
  });

  it('removes own photo through CompactConfirmationAction and announces status', async () => {
    avatarMocks.removeUserAvatar.mockResolvedValue(undefined);
    const onIdentityChanged = vi.fn();

    await act(async () => root.render(
      <MemoryRouter>
        <ProfileSettingsPage
          user={{ ...baseUser, avatarVersion: 'v123' }}
          onIdentityChanged={onIdentityChanged}
        />
      </MemoryRouter>,
    ));

    const removeBtn = Array.from(container.querySelectorAll('.profile-photo-actions button'))
      .find((b) => b.textContent?.trim() === 'Fotoğrafı kaldır') as HTMLButtonElement;
    expect(removeBtn.className).toContain('destructive-button');

    await act(async () => {
      removeBtn.click();
    });

    const confirmBtn = Array.from(document.body.querySelectorAll('.ant-popconfirm-buttons button'))
      .find((b) => b.textContent?.trim() === 'Fotoğrafı kaldır') as HTMLButtonElement;
    expect(confirmBtn).toBeTruthy();

    await act(async () => {
      confirmBtn.click();
    });

    expect(avatarMocks.removeUserAvatar).toHaveBeenCalledWith('user-1');
    expect(onIdentityChanged).toHaveBeenCalledTimes(1);
    expect(container.querySelector('[role="status"]')?.textContent).toBe('Profil fotoğrafı kaldırıldı.');
  });

  it('targets the selected active account, never the ADMIN viewing it', async () => {
    const blob = new Blob(['crop'], { type: 'image/webp' });
    avatarMocks.prepareAvatarBlob.mockResolvedValue(blob);
    avatarMocks.uploadUserAvatar.mockResolvedValue({ avatarVersion: 'admin-set' });
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:target');
    const onChanged = vi.fn();
    const render = (isActive: boolean, organizationId = 'org-1') => act(async () => root.render(
      <MemoryRouter>
        <UserDetailView key={String(isActive) + organizationId}
          viewer={{ id: 'admin-1', organizationId, role: 'ADMIN' }}
          user={{ ...managedBase, isActive }} onChanged={onChanged} />
      </MemoryRouter>,
    ));
    await render(false);
    expect(container.querySelector('input[type=file]')).toBeNull();
    await render(true, 'other');
    expect(container.querySelector('input[type=file]')).toBeNull();
    await render(true);
    expect(container.querySelector('.profile-photo-notice')?.textContent).toContain(managedBase.name);
    const input = container.querySelector<HTMLInputElement>('input[type=file]')!;
    Object.defineProperty(input, 'files', { value: [new File(['input'], 'photo.png')] });
    await act(async () => { input.dispatchEvent(new Event('change', { bubbles: true })); });
    await act(async () => container.querySelector<HTMLButtonElement>('.profile-photo-actions .primary-button')!.click());
    expect(avatarMocks.uploadUserAvatar).toHaveBeenCalledWith(managedBase.id, blob);
    expect(onChanged).toHaveBeenCalledWith({ ...managedBase, avatarVersion: 'admin-set' });
    expect(container.querySelector('.user-avatar-section img')?.getAttribute('src'))
      .toBe('/api/users/staff-2/avatar?v=admin-set');
  });

  it('renders F11 Profil fotoğrafı section only for ADMIN with remove or empty copy', async () => {
    avatarMocks.removeUserAvatar.mockResolvedValue(undefined);
    const onChanged = vi.fn();

    // ADMIN with photo
    await act(async () => root.render(
      <MemoryRouter>
        <UserDetailView
          viewer={{ id: 'admin-1', organizationId: 'org-1', role: 'ADMIN' }}
          user={{ ...managedBase, avatarVersion: 'abc123' }}
          onChanged={onChanged}
        />
      </MemoryRouter>,
    ));

    const section = container.querySelector('.user-avatar-section');
    expect(section).not.toBeNull();
    expect(section?.textContent).toContain('Profil fotoğrafı');
    const removeTrigger = section?.querySelector<HTMLButtonElement>('button.destructive-button');
    expect(removeTrigger?.textContent?.trim()).toBe('Fotoğrafı kaldır');

    await act(async () => {
      removeTrigger!.click();
    });
    const confirmBtn = Array.from(document.body.querySelectorAll('.ant-popconfirm-buttons button'))
      .find((b) => b.textContent?.trim() === 'Fotoğrafı kaldır') as HTMLButtonElement;
    await act(async () => {
      confirmBtn.click();
    });
    expect(avatarMocks.removeUserAvatar).toHaveBeenCalledWith('staff-2');
    expect(onChanged).toHaveBeenCalledWith(expect.objectContaining({ avatarVersion: null }));
    expect(section?.textContent).toContain('Profil fotoğrafı yok.');

    // MANAGER does not see section
    await act(async () => root.render(
      <MemoryRouter>
        <UserDetailView
          viewer={{ id: 'mgr-1', organizationId: 'org-1', role: 'MANAGER' }}
          user={{ ...managedBase, avatarVersion: 'abc123' }}
          onChanged={onChanged}
        />
      </MemoryRouter>,
    ));
    expect(container.querySelector('.user-avatar-section')).toBeNull();
  });

  it('passes avatar src in AppShell and ShellUserMenu only when avatarVersion is set', async () => {
    // Desktop: ShellUserMenu is in the topbar
    await act(async () => root.render(
      <MemoryRouter>
        <ShellUserMenu user={baseUser} roleLabel="Personel" pendingSignOut={false} onSignOut={() => {}} />
      </MemoryRouter>,
    ));
    expect(container.querySelector('.shell-user-menu-trigger img')).toBeNull();

    await act(async () => root.render(
      <MemoryRouter>
        <ShellUserMenu
          user={{ ...baseUser, avatarVersion: 'ver99' }}
          roleLabel="Personel"
          pendingSignOut={false}
          onSignOut={() => {}}
        />
      </MemoryRouter>,
    ));
    const menuImg = container.querySelector<HTMLImageElement>('.shell-user-menu-trigger img');
    expect(menuImg?.getAttribute('src')).toBe('/api/users/user-1/avatar?v=ver99');

    // Mobile drawer: AppShell Account renders .shell-identity
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      value: (query: string) => ({
        matches: query.includes('max-width'),
        media: query,
        onchange: null,
        addListener: () => {},
        removeListener: () => {},
        addEventListener: () => {},
        removeEventListener: () => {},
        dispatchEvent: () => false,
      }),
    });

    await act(async () => root.render(
      <MemoryRouter initialEntries={['/jobs']}>
        <InstallOpportunityProvider controller={fakeInstallController}>
          <AppShell user={baseUser} pendingSignOut={false} onSignOut={() => {}}>
            <div>Content</div>
          </AppShell>
        </InstallOpportunityProvider>
      </MemoryRouter>,
    ));
    const menuTrigger = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Menü'),
    )!;
    await act(async () => menuTrigger.click());
    expect(container.querySelector('.shell-identity img')).toBeNull();

    await act(async () => root.render(
      <MemoryRouter initialEntries={['/jobs']}>
        <InstallOpportunityProvider controller={fakeInstallController}>
          <AppShell user={{ ...baseUser, avatarVersion: 'ver99' }} pendingSignOut={false} onSignOut={() => {}}>
            <div>Content</div>
          </AppShell>
        </InstallOpportunityProvider>
      </MemoryRouter>,
    ));
    const shellImg = container.querySelector<HTMLImageElement>('.shell-identity img');
    expect(shellImg?.getAttribute('src')).toBe(userAvatarSrc('user-1', 'ver99'));
  });

  it('keeps the selected square within portrait, landscape and tiny images', () => {
    expect(avatarSourceRect(400, 800, { zoom: 100, x: 50, y: 0 }))
      .toEqual({ sx: 0, sy: 0, size: 400 });
    expect(avatarSourceRect(400, 800, { zoom: 100, x: 50, y: 100 }))
      .toEqual({ sx: 0, sy: 400, size: 400 });
    expect(avatarSourceRect(800, 400, { zoom: 200, x: 100, y: 50 }))
      .toEqual({ sx: 600, sy: 100, size: 200 });
    expect(avatarSourceRect(1, 1, { zoom: 300, x: 100, y: 100 }))
      .toEqual({ sx: 0, sy: 0, size: 1 });
  });

  it('prepareAvatarBlob validates, center-crops, lowers quality, and falls back to jpeg', async () => {
    const actualPrepare = (await vi.importActual<typeof import('../src/settings/avatar-image')>(
      '../src/settings/avatar-image',
    )).prepareAvatarBlob;

    // Non-image rejected before bitmap decode
    const createBitmap = vi.fn();
    await expect(
      actualPrepare(new File(['txt'], 'note.txt', { type: 'text/plain' }), { createBitmap }),
    ).rejects.toThrow('Lütfen geçerli bir görsel dosyası seçin');
    expect(createBitmap).not.toHaveBeenCalled();

    // >15 MB rejected before bitmap decode
    const bigFile = new File([new Uint8Array(1)], 'huge.png', { type: 'image/png' });
    Object.defineProperty(bigFile, 'size', { value: AVATAR_MAX_SOURCE_BYTES + 1 });
    await expect(actualPrepare(bigFile, { createBitmap })).rejects.toThrow('15 MB');
    expect(createBitmap).not.toHaveBeenCalled();

    // Quality step-down for WebP
    const drawImage = vi.fn();
    const close = vi.fn();
    const webpCalls: Array<number | undefined> = [];
    const blob = await actualPrepare(new File(['img'], 'photo.png', { type: 'image/png' }), {
      createBitmap: async () => ({ width: 400, height: 200, close }),
      stripMetadata: (bytes) => bytes,
      createCanvas: () => ({
        width: 256,
        height: 256,
        getContext: () => ({ drawImage }),
        toBlob: (cb, type, q) => {
          webpCalls.push(q);
          const size = (q ?? 1) > 0.75 ? AVATAR_MAX_OUTPUT_BYTES + 100 : 1024;
          cb(new Blob([new Uint8Array(size)], { type: type ?? 'image/webp' }));
        },
      }),
    });
    expect(drawImage).toHaveBeenCalledWith(expect.anything(), 100, 0, 200, 200, 0, 0, 256, 256);
    expect(close).toHaveBeenCalledTimes(1);
    expect(webpCalls.length).toBeGreaterThan(1);
    expect(blob.type).toBe('image/webp');
    expect(blob.size).toBeLessThanOrEqual(AVATAR_MAX_OUTPUT_BYTES);

    // JPEG fallback when browser returns image/png for image/webp
    const jpegBlob = await actualPrepare(new File(['img'], 'photo.png', { type: 'image/png' }), {
      createBitmap: async () => ({ width: 256, height: 256, close: vi.fn() }),
      stripMetadata: (bytes) => bytes,
      createCanvas: () =>
        makeFakeCanvas((type) =>
          type === 'image/webp'
            ? new Blob([new Uint8Array(500)], { type: 'image/png' })
            : new Blob([new Uint8Array(500)], { type: 'image/jpeg' }),
        ),
    });
    expect(jpegBlob.type).toBe('image/jpeg');

    // Fails when even lowest quality exceeds 200 KB
    await expect(
      actualPrepare(new File(['img'], 'photo.png', { type: 'image/png' }), {
        createBitmap: async () => ({ width: 256, height: 256, close: vi.fn() }),
        stripMetadata: (bytes) => bytes,
        createCanvas: () =>
          makeFakeCanvas(
            () => new Blob([new Uint8Array(AVATAR_MAX_OUTPUT_BYTES + 1)], { type: 'image/webp' }),
          ),
      }),
    ).rejects.toThrow('200 KB');
  });

  it('CurrentUser and ManagedUser parsers tolerate missing avatarVersion as null', async () => {
    const { avatarVersion: _omitCurrent, ...meWithoutAvatar } = baseUser;
    globalThis.fetch = vi.fn().mockResolvedValueOnce(
      new Response(JSON.stringify({ user: meWithoutAvatar }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
    );
    const me = await getCurrentUser();
    expect(me?.avatarVersion).toBeNull();

    const { avatarVersion: _omitManaged, ...managedWithoutAvatar } = managedBase;
    globalThis.fetch = vi.fn().mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          ...managedWithoutAvatar,
          canPermanentlyDelete: false,
          permanentDeleteBlockers: [],
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      ),
    );
    const detail = await getUser('staff-2');
    expect(detail.avatarVersion).toBeNull();
  });

  it('UserAvatar preserves default accent colors without userId and assigns deterministic tones with userId', () => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    const root = createRoot(host);

    act(() => {
      root.render(
        <div>
          <UserAvatar name="Ayşe Yılmaz" />
          <UserAvatar name="Selin Kaya" userId="staff-4" />
          <UserAvatar name="Selin Kaya" userId="staff-4" />
        </div>,
      );
    });

    const avatars = Array.from(host.querySelectorAll<HTMLElement>('.servora-user-avatar'));
    expect(avatars).toHaveLength(3);
    expect(avatars[0].style.backgroundColor).toBe('var(--accent-soft)');
    expect(avatars[0].style.color).toBe('var(--accent)');
    expect(avatars[1].style.color).toBe('var(--ink)');
    expect(avatars[1].style.backgroundColor).toBe('var(--success-soft)');
    expect(avatars[1].style.backgroundColor).toBe(avatars[2].style.backgroundColor);

    act(() => root.unmount());
    host.remove();
  });
});
