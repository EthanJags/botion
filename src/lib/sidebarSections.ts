import { useStore, setWorkspaceSections, setUser } from './store';
import type { WorkspaceSections } from './types';

/** Fetch the Notion sidebar grouping (private / shared / teamspaces) that ships next to the snapshot. */
export async function fetchSections(base = '/__snapshot/'): Promise<WorkspaceSections | null> {
  try {
    const r = await fetch(base + 'sidebar-sections.json');
    if (!r.ok) return null;
    const d = await r.json();
    return { private: d.private || [], shared: d.shared || [], teamspaces: d.teamspaces || [] };
  } catch {
    return null;
  }
}

/** Imported Notion workspaces created before sections existed: add them once. */
export async function ensureSections() {
  const st = useStore.getState();
  const ws = st.workspaces.find((w) => w.id.startsWith('notion-'));
  if (!ws) return;
  if (!ws.sections) {
    const sec = await fetchSections();
    if (sec) setWorkspaceSections(ws.id, sec);
  }
  // the Notion profile photo (shown in the sidebar footer, comments, share menu)
  if (!/^(data:|https?:|file:)/.test(st.user.avatar || '')) {
    try {
      const d = await (await fetch('/__snapshot/sidebar-sections.json')).json();
      if (d.profile?.avatar) {
        const svg = await (await fetch('/__snapshot/' + d.profile.avatar)).text();
        if (svg.trim().startsWith('<svg')) setUser({ avatar: 'data:image/svg+xml;base64,' + btoa(unescape(encodeURIComponent(svg))) });
      }
    } catch {
      /* offline or no snapshot: keep the emoji */
    }
  }
}
