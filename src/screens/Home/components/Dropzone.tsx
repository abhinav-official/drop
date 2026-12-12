import { useState, useRef } from 'react';
import { Text } from '@astryxdesign/core/Text';
import { UploadIcon, FileIcon } from './BrandMark';
import { formatSize } from '../../../lib/format';
import { totalSize } from '../../../lib/file-progress';

interface DropzoneProps {
  files: File[];
  onFiles: (files: File[]) => void;
  onRemove: (index: number) => void;
  onClear: () => void;
}

/**
 * Pick many files in one go: browse with multiple, or drag the set
 * in. The picked list stands with a remove per file and the total;
 * the mode switch below decides the road for the whole set.
 */
export function Dropzone({ files, onFiles, onRemove, onClear }: DropzoneProps) {
  const [dragOver, setDragOver] = useState(false);
  const [hover, setHover] = useState(false);
  const counter = useRef(0);
  const inputRef = useRef<HTMLInputElement>(null);

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    counter.current = 0;
    setDragOver(false);
    setHover(false);
    onFiles([...(e.dataTransfer.files ?? [])]);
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
      className="dropzone"
      role="button"
      tabIndex={0}
      aria-label="Pick files to send"
      onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); inputRef.current?.click(); } }}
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
        multiple
        style={{ display: 'none' }}
        onChange={(e) => {
          onFiles([...(e.target.files ?? [])]);
          e.target.value = '';
        }}
      />
      {files.length > 0 ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6, width: '100%' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <FileIcon />
            <Text as="span" style={{ fontSize: 14, fontWeight: 600, flex: 1 }}>
              {files.length === 1 ? '1 file' : `${files.length} files`} · {formatSize(totalSize(files))}
            </Text>
            <button
              type="button"
              className="icon-btn" style={{ background: 'transparent', border: 'none', fontSize: 13, cursor: 'pointer', color: '#6F6F6F', padding: '0 8px', margin: '-8px -8px -8px 0' }}
              onClick={(e) => { e.stopPropagation(); onClear(); }}
              aria-label="Remove all files"
            >
              Clear
            </button>
          </div>
          <div className="file-list-scroll" style={{ display: 'flex', flexDirection: 'column', gap: 4, maxHeight: 168, overflowY: 'auto' }}>
            {files.map((file, index) => (
              <div
                key={`${file.name}-${file.size}-${index}`}
                className="file-row" style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '4px 6px 4px 10px', border: '1px solid #E6E4DF', borderRadius: 8, background: '#FFFFFF' }}
              >
                <Text as="span" style={{ fontSize: 13, flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {file.name}
                </Text>
                <Text as="span" className="file-row-size" style={{ fontSize: 12, color: '#6F6F6F', flexShrink: 0 }}>{formatSize(file.size)}</Text>
                <button
                  type="button"
                  className="icon-btn" style={{ background: 'transparent', border: 'none', fontSize: 18, lineHeight: 1, cursor: 'pointer', color: '#6F6F6F', padding: 0, flexShrink: 0 }}
                  onClick={(e) => { e.stopPropagation(); onRemove(index); }}
                  aria-label={`Remove ${file.name}`}
                >
                  ×
                </button>
              </div>
            ))}
          </div>
          <Text as="span" style={{ fontSize: 12, color: '#6F6F6F' }}>
            Tap to pick a different set
          </Text>
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 10 }}>
          <div style={{ width: 56, height: 56, borderRadius: 28, background: dragOver ? 'rgba(224,62,0,0.22)' : 'rgba(224,62,0,0.10)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <UploadIcon />
          </div>
          <Text as="span" style={{ fontSize: 16, fontWeight: 600, color: '#141414' }}>{dragOver ? 'Drop them here' : 'Choose your files'}</Text>
          <Text as="span" style={{ fontSize: 13, color: '#6F6F6F', textAlign: 'center', lineHeight: 1.5, maxWidth: 340 }}>Tap to choose, many at once. Code: one file up to 100 MB. Direct: the whole set, any size, no limit.</Text>
        </div>
      )}
    </div>
  );
}
