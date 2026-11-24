import { useRef, useState, type ReactNode } from 'react';
import { Building2, Check, ChevronDown, Download, Keyboard, Plus, RotateCcw, Settings2, Upload, User, X } from 'lucide-react';
import { closeModal, createWorkspace, setSettings, setUser, switchWorkspace, toast, updateWorkspace, useStore } from '../../lib/store';
import { exportBackup, importBackup, resetAll } from '../../lib/persist';
import { cx, download, isMac } from '../../lib/utils';
import { Modal, Popover } from '../ui/Popover';
import { Menu } from '../ui/Menu';
import type { Settings } from '../../lib/types';
import { UserAvatar, isImageAvatar } from '../ui/UserAvatar';

type TabId = 'account' | 'preferences' | 'workspace' | 'shortcuts';

const EMOJIS = [
  '😀', '😎', '🤓', '🥳', '😺', '🐶', '🦊', '🐼', '🐸', '🦄', '🐙', '🦉',
  '🌵', '🌸', '🌻', '🍀', '🍎', '🍕', '☕', '🎧', '🎨', '📚', '🚀', '⭐',
  '🔥', '🌈', '⚡', '💡', '🏠', '🏢', '🏔️', '🌊', '🎯', '🧠', '💼', '🛠️',
];

function EmojiGrid({ onPick }: { onPick: (e: string) => void }) {
  return (
    <div className="emoji-grid">
      {EMOJIS.map((e) => (
        <button key={e} className="emoji-cell emoji" onClick={() => onPick(e)}>
          {e}
        </button>
      ))}
    </div>
  );
}

function EmojiButton({ value, onChange, size = 'lg' }: { value: string; onChange: (e: string) => void; size?: 'lg' | 'md' }) {
  const [el, setEl] = useState<HTMLElement | null>(null);
  return (
    <>
      <button className={cx('settings-emoji-btn emoji', size)} onClick={(e) => setEl(e.currentTarget)} title="Change icon">
        {isImageAvatar(value) ? <img src={value} alt="" style={{ width: '100%', height: '100%', borderRadius: '50%', objectFit: 'cover' }} /> : value}
      </button>
      {el && (
        <Popover anchor={el} onClose={() => setEl(null)}>
          <EmojiGrid
            onPick={(e) => {
              onChange(e);
              setEl(null);
            }}
          />
        </Popover>
      )}
    </>
  );
}

function Row({ title, desc, children }: { title: ReactNode; desc?: ReactNode; children?: ReactNode }) {
  return (
    <div className="settings-row">
      <div className="settings-row-text">
        <div className="settings-row-title">{title}</div>
        {desc && <div className="settings-row-desc">{desc}</div>}
      </div>
      {children && <div className="settings-row-control">{children}</div>}
    </div>
  );
}

function Select<T extends string | number>({ value, options, onChange }: { value: T; options: { value: T; label: string }[]; onChange: (v: T) => void }) {
  const [el, setEl] = useState<HTMLElement | null>(null);
  const cur = options.find((o) => o.value === value);
  return (
    <>
      <button className="settings-select" onClick={(e) => setEl(e.currentTarget)}>
        {cur?.label} <ChevronDown size={14} />
      </button>
      {el && (
        <Menu
          anchor={el}
          placement="bottom-end"
          onClose={() => setEl(null)}
          width={220}
          items={options.map((o) => ({ label: o.label, checked: o.value === value, onClick: () => onChange(o.value) }))}
        />
      )}
    </>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="settings-section">
      <h3 className="settings-h">{title}</h3>
      {children}
    </section>
  );
}

// ---------------------------------------------------------------------------

function AccountTab() {
  const user = useStore((s) => s.user);
  return (
    <>
      <Section title="My profile">
        <div className="settings-profile">
          <EmojiButton value={user.avatar || '😀'} onChange={(avatar) => setUser({ avatar })} />
          <div className="settings-field grow">
            <label>Preferred name</label>
            <input className="input" value={user.name} onChange={(e) => setUser({ name: e.target.value })} placeholder="Your name" />
          </div>
        </div>
      </Section>
      <Section title="Account security">
        <Row title="Email" desc="Shown on comments and your profile. Stored only in this browser.">
          <input className="input" style={{ width: 240 }} type="email" value={user.email} onChange={(e) => setUser({ email: e.target.value })} placeholder="you@example.com" />
        </Row>
      </Section>
    </>
  );
}

function PreferencesTab() {
  const settings = useStore((s) => s.settings);
  const set = (p: Partial<Settings>) => setSettings(p);
  return (
    <>
      <Section title="Appearance">
        <Row title="Appearance" desc="Customize how Notion looks on your device.">
          <Select
            value={settings.theme}
            onChange={(theme) => set({ theme })}
            options={[
              { value: 'system', label: 'Use system setting' },
              { value: 'light', label: 'Light' },
              { value: 'dark', label: 'Dark' },
            ]}
          />
        </Row>
      </Section>
      <Section title="Startup & navigation">
        <Row title="Open on start" desc="Choose what to show when the app starts or when you switch workspaces.">
          <Select
            value={settings.startPage}
            onChange={(startPage) => set({ startPage })}
            options={[
              { value: 'last', label: 'Last visited page' },
              { value: 'home', label: 'Home' },
            ]}
          />
        </Row>
        <Row title="Open pages in" desc="Choose how database pages open when you click them.">
          <Select
            value={settings.openPagesIn}
            onChange={(openPagesIn) => set({ openPagesIn })}
            options={[
              { value: 'side', label: 'Side peek' },
              { value: 'center', label: 'Center peek' },
              { value: 'full', label: 'Full page' },
            ]}
          />
        </Row>
      </Section>
      <Section title="Date & time">
        <Row title="Start week on Monday" desc="This will change how all calendars in your app look.">
          <div
            role="switch"
            aria-checked={settings.firstDayOfWeek === 1}
            className={cx('toggle-switch', settings.firstDayOfWeek === 1 && 'on')}
            onClick={() => set({ firstDayOfWeek: settings.firstDayOfWeek === 1 ? 0 : 1 })}
          />
        </Row>
      </Section>
      <Section title="Language">
        <Row title="Spellcheck" desc="Underline misspelled words while you type.">
          <div role="switch" aria-checked={settings.spellcheck} className={cx('toggle-switch', settings.spellcheck && 'on')} onClick={() => set({ spellcheck: !settings.spellcheck })} />
        </Row>
      </Section>
    </>
  );
}

function WorkspaceTab() {
  const workspaces = useStore((s) => s.workspaces);
  const wsId = useStore((s) => s.wsId);
  const ws = workspaces.find((w) => w.id === wsId) || workspaces[0];
  const [newName, setNewName] = useState('');
  const [confirmReset, setConfirmReset] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  if (!ws) return null;

  const doExport = () => {
    const d = new Date().toISOString().slice(0, 10);
    download(`notion-clone-backup-${d}.json`, exportBackup(), 'application/json');
    toast('Backup exported');
  };
  const doImport = async (f?: File) => {
    if (!f) return;
    try {
      await importBackup(await f.text());
      toast('Backup imported');
      closeModal();
    } catch (e) {
      toast('Import failed: ' + (e instanceof Error ? e.message : 'invalid file'));
    }
  };
  const doCreate = () => {
    const name = newName.trim();
    if (!name) return;
    createWorkspace(name, '🏢');
    setNewName('');
    toast(`Created workspace "${name}"`);
  };

  return (
    <>
      <Section title="Workspace settings">
        <div className="settings-field">
          <label>Name</label>
          <input className="input" style={{ maxWidth: 320 }} value={ws.name} onChange={(e) => updateWorkspace(ws.id, { name: e.target.value })} />
          <div className="settings-row-desc">You can use your organization or company name. Keep it simple.</div>
        </div>
        <div className="settings-field">
          <label>Icon</label>
          <EmojiButton value={ws.icon || '🏠'} onChange={(icon) => updateWorkspace(ws.id, { icon })} size="md" />
          <div className="settings-row-desc">Upload an image or pick an emoji. It will show up in your sidebar and notifications.</div>
        </div>
      </Section>
      <Section title="Workspaces">
        <div className="settings-ws-list">
          {workspaces.map((w) => (
            <div key={w.id} className={cx('settings-ws', w.id === wsId && 'current')}>
              <span className="settings-ws-icon emoji">{w.icon}</span>
              <span className="grow ellipsis">{w.name || 'Untitled workspace'}</span>
              <span className="faint" style={{ fontSize: 12 }}>
                {w.rootIds.length} page{w.rootIds.length === 1 ? '' : 's'}
              </span>
              {w.id === wsId ? (
                <span className="settings-ws-current">
                  <Check size={14} /> Current
                </span>
              ) : (
                <button className="btn btn-sm" onClick={() => (switchWorkspace(w.id), closeModal())}>
                  Switch
                </button>
              )}
            </div>
          ))}
        </div>
        <div className="row" style={{ marginTop: 10 }}>
          <input className="input" style={{ maxWidth: 260 }} placeholder="New workspace name" value={newName} onChange={(e) => setNewName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && doCreate()} />
          <button className="btn" onClick={doCreate} disabled={!newName.trim()}>
            <Plus size={14} /> Create workspace
          </button>
        </div>
      </Section>
      <Section title="Export & import">
        <Row title="Export all workspace content" desc="Download a JSON backup of every workspace, page and database.">
          <button className="btn" onClick={doExport}>
            <Download size={14} /> Export
          </button>
        </Row>
        <Row title="Import backup" desc="Restore from a JSON backup. This replaces all current data.">
          <button className="btn" onClick={() => fileRef.current?.click()}>
            <Upload size={14} /> Import
          </button>
          <input ref={fileRef} type="file" accept="application/json,.json" hidden onChange={(e) => (doImport(e.target.files?.[0]), (e.target.value = ''))} />
        </Row>
      </Section>
      <Section title="Danger zone">
        <Row title="Reset demo data" desc="Delete everything and restore the original demo workspace. This can't be undone.">
          {confirmReset ? (
            <div className="row">
              <button className="btn btn-sm" onClick={() => setConfirmReset(false)}>
                Cancel
              </button>
              <button className="btn btn-sm btn-danger" onClick={() => resetAll()}>
                Yes, reset everything
              </button>
            </div>
          ) : (
            <button className="btn btn-danger" onClick={() => setConfirmReset(true)}>
              <RotateCcw size={14} /> Reset
            </button>
          )}
        </Row>
      </Section>
    </>
  );
}

const mac = isMac();
const M = mac ? '⌘' : 'Ctrl';
const ALT = mac ? '⌥' : 'Alt';
const SHIFT = mac ? '⇧' : 'Shift';

const SHORTCUTS: { group: string; items: [string, string[]][] }[] = [
  {
    group: 'General',
    items: [
      ['Search / jump to page', [M, 'K']],
      ['Create a new page', [M, 'N']],
      ['Open a new tab', [M, 'T']],
      ['Close the current tab', [M, 'W']],
      ['Open a new window', [M, SHIFT, 'N']],
      ['Toggle sidebar', [M, '\\']],
      ['Go back', [M, '[']],
      ['Go forward', [M, ']']],
      ['Toggle dark mode', [M, SHIFT, 'L']],
      ['Undo', [M, 'Z']],
      ['Redo', [M, SHIFT, 'Z']],
    ],
  },
  {
    group: 'Text formatting',
    items: [
      ['Bold', [M, 'B']],
      ['Italic', [M, 'I']],
      ['Underline', [M, 'U']],
      ['Strikethrough', [M, SHIFT, 'S']],
      ['Inline code', [M, 'E']],
      ['Add link', [M, 'K']],
    ],
  },
  {
    group: 'Blocks',
    items: [
      ['Select block (exit editing)', ['Esc']],
      ['Indent', ['Tab']],
      ['Un-indent', [SHIFT, 'Tab']],
      ['Duplicate selected blocks', [M, 'D']],
      ['Move block up', [M, SHIFT, '↑']],
      ['Move block down', [M, SHIFT, '↓']],
      ['Turn into text', [M, ALT, '0']],
      ['Turn into heading 1 / 2 / 3', [M, ALT, '1–3']],
      ['Turn into to-do', [M, ALT, '4']],
      ['Turn into bulleted list', [M, ALT, '5']],
      ['Turn into numbered list', [M, ALT, '6']],
      ['Turn into toggle', [M, ALT, '7']],
      ['Turn into code', [M, ALT, '8']],
      ['Turn into page', [M, ALT, '9']],
      ['Open slash menu', ['/']],
      ['Mention a page or date', ['@']],
      ['Link to page', ['[[']],
    ],
  },
  {
    group: 'Markdown shortcuts',
    items: [
      ['Heading 1', ['#', 'space']],
      ['Heading 2', ['##', 'space']],
      ['Heading 3', ['###', 'space']],
      ['Bulleted list', ['-', 'space']],
      ['Numbered list', ['1.', 'space']],
      ['To-do checkbox', ['[]']],
      ['Toggle list', ['>', 'space']],
      ['Quote', ['"', 'space']],
      ['Divider', ['---']],
      ['Code block', ['```']],
      ['**Bold**', ['**text**']],
      ['*Italic*', ['*text*']],
      ['`Inline code`', ['`text`']],
      ['~Strikethrough~', ['~text~']],
    ],
  },
];

function ShortcutsTab() {
  return (
    <>
      {SHORTCUTS.map((g) => (
        <Section key={g.group} title={g.group}>
          <div className="shortcut-list">
            {g.items.map(([label, keys]) => (
              <div key={label} className="shortcut-row">
                <span>{label}</span>
                <span className="shortcut-keys">
                  {keys.map((k, i) => (
                    <kbd key={i} className="k">
                      {k}
                    </kbd>
                  ))}
                </span>
              </div>
            ))}
          </div>
        </Section>
      ))}
    </>
  );
}

// ---------------------------------------------------------------------------

export function SettingsModal({ tab: initial }: { tab?: string }) {
  const user = useStore((s) => s.user);
  const workspaces = useStore((s) => s.workspaces);
  const wsId = useStore((s) => s.wsId);
  const ws = workspaces.find((w) => w.id === wsId) || workspaces[0];
  const valid: TabId[] = ['account', 'preferences', 'workspace', 'shortcuts'];
  const [tab, setTab] = useState<TabId>(valid.includes(initial as TabId) ? (initial as TabId) : 'account');

  const nav: { id: TabId; label: string; icon: ReactNode; group: 'account' | 'workspace' }[] = [
    { id: 'account', label: 'My account', icon: <User size={16} />, group: 'account' },
    { id: 'preferences', label: 'Preferences', icon: <Settings2 size={16} />, group: 'account' },
    { id: 'shortcuts', label: 'Keyboard shortcuts', icon: <Keyboard size={16} />, group: 'account' },
    { id: 'workspace', label: 'General', icon: <Building2 size={16} />, group: 'workspace' },
  ];
  const titles: Record<TabId, string> = { account: 'My account', preferences: 'Preferences', workspace: 'Workspace', shortcuts: 'Keyboard shortcuts' };

  return (
    <Modal onClose={closeModal} className="settings-modal" width={1060}>
      <div className="settings-layout">
        <nav className="settings-nav">
          <div className="settings-nav-label">Account</div>
          <div className="settings-nav-user">
            <UserAvatar size={22} />
            <div className="ellipsis">
              <div className="ellipsis" style={{ fontWeight: 500 }}>
                {user.name || 'You'}
              </div>
              {user.email && <div className="faint ellipsis" style={{ fontSize: 12 }}>{user.email}</div>}
            </div>
          </div>
          {nav
            .filter((n) => n.group === 'account')
            .map((n) => (
              <button key={n.id} className={cx('settings-nav-item', tab === n.id && 'active')} onClick={() => setTab(n.id)}>
                {n.icon}
                {n.label}
              </button>
            ))}
          <div className="settings-nav-label" style={{ marginTop: 12 }}>
            Workspace
          </div>
          <div className="settings-nav-ws ellipsis">
            <span className="emoji">{ws?.icon}</span> {ws?.name}
          </div>
          {nav
            .filter((n) => n.group === 'workspace')
            .map((n) => (
              <button key={n.id} className={cx('settings-nav-item', tab === n.id && 'active')} onClick={() => setTab(n.id)}>
                {n.icon}
                {n.label}
              </button>
            ))}
        </nav>
        <div className="settings-body">
          <div className="settings-body-head">
            <h2>{titles[tab]}</h2>
            <button className="icon-btn" onClick={closeModal} title="Close">
              <X size={18} />
            </button>
          </div>
          <div className="settings-content">
            {tab === 'account' && <AccountTab />}
            {tab === 'preferences' && <PreferencesTab />}
            {tab === 'workspace' && <WorkspaceTab />}
            {tab === 'shortcuts' && <ShortcutsTab />}
          </div>
        </div>
      </div>
    </Modal>
  );
}
