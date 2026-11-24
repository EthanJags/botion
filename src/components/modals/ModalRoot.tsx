import { useStore } from '../../lib/store';
import { SearchModal } from './SearchModal';
import { SettingsModal } from './SettingsModal';
import { TemplatesModal } from './TemplatesModal';
import { TrashModal } from './TrashModal';
import { MoveToModal } from './MoveToModal';
import { Lightbox } from './Lightbox';
import { PageHistoryModal } from './PageHistoryModal';
import { ImportModal } from './ImportModal';
import './modals.css';

export function ModalRoot() {
  const modal = useStore((s) => s.modal);
  if (!modal) return null;
  switch (modal.type) {
    case 'search':
      return <SearchModal scope={modal.scope} />;
    case 'settings':
      return <SettingsModal tab={modal.tab} />;
    case 'shortcuts':
      return <SettingsModal tab="shortcuts" />;
    case 'templates':
      return <TemplatesModal parent={modal.parent ?? null} />;
    case 'trash':
      return <TrashModal />;
    case 'move':
      return <MoveToModal ids={modal.ids} />;
    case 'lightbox':
      return <Lightbox src={modal.src} caption={modal.caption} />;
    case 'history':
      return <PageHistoryModal pageId={modal.pageId} />;
    case 'import':
      return <ImportModal parent={modal.parent} />;
    default:
      return null;
  }
}
