import { useState, useRef } from 'react';
import { Text } from '@astryxdesign/core/Text';
import { UploadIcon, FileIcon } from './BrandMark';
import { formatSize } from '../../../lib/format';

interface DropzoneProps {
  file: File | null;
  onFile: (f: File | null) => void;
  onRemove: () => void;
}

export function Dropzone({ file, onFile, onRemove }: DropzoneProps) {
  const [dragOver, setDragOver] = useState(false);
  const [hover, setHover] = useState(false);
  const counter = useRef(0);
  const inputRef = useRef<HTMLInputElement>(null);

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    counter.current = 0;
    setDragOver(false);
    setHover(false);
    const f = e.dataTransfer.files?.[0] ?? null;
    onFile(f);
  };

  const style: React.CSSProperties = {
    minHeight: 180,
    border: dragOver ? '2px solid #E03E00' : (hover ? '1px solid #141414' : '1px dashed #E6E4DF'),
    borderRadius: 12,
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    cursor: 'pointer',
    padding: 20,
    background: dragOver ? 'rgba(224,62,0,0.08)' : '#FFFFFF',
    transform: dragOver ? 'scale(1.01)' : 'scale(1)',
    transition: 'border-color 0.15s, background 0.15s, transform 0.15s',
  };

  return (
    <div
      style={style}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
      onDragEnter={(e) => { e.preventDefault(); counter.current += 1; setDragOver(true); }}
      onDragOver={(e) => { e.preventDefault(); }}
      onDragLeave={(e) => { e.preventDefault(); counter.current -= 1; if (counter.current <= 0) { counter.current = 0; setDragOver(false); } }}
      onDrop={handleDrop}
      onClick={() => inputRef.current?.click()}
    >
      <input
        ref={inputRef}
        type="file"
        style={{ display: 'none' }}
        onChange={(e) => onFile(e.target.files?.[0] ?? null)}
      />
      {file ? (
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, width: '100%', padding: '12px 14px', border: '1px solid #E6E4DF', borderRadius: 10, background: '#FFFFFF' }}>
          <FileIcon />
          <div style={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0, flex: 1 }}>
            <Text as="span" style={{ fontSize: 15, fontWeight: 500, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{file.name}</Text>
            <Text as="span" style={{ fontSize: 13, color: '#6F6F6F' }}>{formatSize(file.size)}</Text>
          </div>
          <button type="button" style={{ background: 'transparent', border: 'none', fontSize: 20, lineHeight: 1, cursor: 'pointer', color: '#6F6F6F', padding: 4 }} onClick={(e) => { e.stopPropagation(); onRemove(); }} aria-label="Remove file">×</button>
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 10 }}>
          <div style={{ width: 56, height: 56, borderRadius: 28, background: dragOver ? 'rgba(224,62,0,0.22)' : 'rgba(224,62,0,0.10)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <UploadIcon />
          </div>
          <Text as="span" style={{ fontSize: 16, fontWeight: 600, color: '#141414' }}>{dragOver ? 'Drop it here' : 'Drag your file here'}</Text>
          <Text as="span" style={{ fontSize: 13, color: '#6F6F6F' }}>or click to browse. Code up to 100 MB, Direct any size</Text>
        </div>
      )}
    </div>
  );
}