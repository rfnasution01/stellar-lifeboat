import { useState } from 'react';
import Icon from './Icon';

interface Props {
  label: string;
  text: string;
  disabled: boolean;
  onPick: (file: File) => void;
}

/** A file input that also accepts drag and drop. */
export default function DropZone({ label, text, disabled, onPick }: Props) {
  const [over, setOver] = useState(false);

  return (
    <label
      className={`drop ${over ? 'over' : ''}`}
      onDragOver={(e) => {
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        const file = e.dataTransfer.files[0];
        if (file && !disabled) onPick(file);
      }}
    >
      <Icon name="upload" size={30} />
      <span>{text}</span>
      <input
        type="file"
        accept="application/json,.json"
        aria-label={label}
        disabled={disabled}
        onChange={(e) => {
          const file = e.target.files?.[0];
          // Cleared so choosing the same file again still triggers a read.
          e.target.value = '';
          if (file) onPick(file);
        }}
      />
    </label>
  );
}
