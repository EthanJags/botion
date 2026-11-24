import { useState } from 'react';
import { Popover } from '../ui/Popover';
import { IconView } from '../ui/PageIcon';
import { EmojiPicker } from '../pickers/EmojiPicker';

export function EmojiPopoverButton({
  icon,
  size = 22,
  onSelect,
  onRemove,
  disabled,
  className = '',
  fallback,
}: {
  icon?: string;
  size?: number;
  onSelect: (icon: string) => void;
  onRemove?: () => void;
  disabled?: boolean;
  className?: string;
  fallback?: React.ReactNode;
}) {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  return (
    <>
      <button
        className={'emoji-btn ' + className}
        disabled={disabled}
        onMouseDown={(e) => e.preventDefault()}
        onClick={(e) => setAnchor(anchor ? null : e.currentTarget)}
      >
        <IconView icon={icon} size={size} fallback={fallback ?? <span style={{ width: size, height: size }} />} />
      </button>
      {anchor && (
        <Popover anchor={anchor} onClose={() => setAnchor(null)}>
          <EmojiPicker
            onSelect={(i) => {
              onSelect(i);
              setAnchor(null);
            }}
            onRemove={
              onRemove
                ? () => {
                    onRemove();
                    setAnchor(null);
                  }
                : undefined
            }
          />
        </Popover>
      )}
    </>
  );
}
