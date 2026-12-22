import React, {useRef, useState} from 'react';
import {Upload} from 'lucide-react';

interface DropZoneProps {
  accept: string;
  multiple?: boolean;
  onFiles: (files: File[]) => void;
  title: string;
  subtitle: string;
  compact?: boolean;
  id?: string;
}

export function DropZone({
  accept,
  multiple = false,
  onFiles,
  title,
  subtitle,
  compact = false,
  id,
}: DropZoneProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [isDragging, setIsDragging] = useState(false);

  const handleFiles = (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    const files = Array.from(fileList);
    onFiles(multiple ? files : [files[0]]);
  };

  const handleDragOver = (e: React.DragEvent<HTMLLabelElement>) => {
    e.preventDefault();
    e.stopPropagation();
    if (!isDragging) setIsDragging(true);
  };

  const handleDragLeave = (e: React.DragEvent<HTMLLabelElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
  };

  const handleDrop = (e: React.DragEvent<HTMLLabelElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
    handleFiles(e.dataTransfer.files);
  };

  return (
    <label
      htmlFor={id}
      onDragOver={handleDragOver}
      onDragEnter={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      className={`group relative flex cursor-pointer flex-col items-center justify-center rounded-2xl border border-dashed text-center transition-all duration-150 focus-within:ring-2 focus-within:ring-[#0051FF] dark:focus-within:ring-[var(--legendary-yellow)] ${
        compact ? 'gap-1.5 px-5 py-6' : 'min-h-[260px] gap-3 px-6 py-12'
      } ${
        isDragging
          ? 'border-[#0051FF] bg-[#0051FF]/8 dark:border-[var(--legendary-yellow)] dark:bg-[var(--legendary-yellow)]/8'
          : 'border-zinc-300 bg-white hover:border-zinc-900 dark:border-zinc-800 dark:bg-[#0c0c0c] dark:hover:border-[var(--legendary-yellow)]'
      }`}
    >
      <div
        className={`flex items-center justify-center rounded-xl transition-transform duration-150 group-hover:-translate-y-0.5 ${
          compact ? 'h-9 w-9' : 'h-12 w-12'
        } ${
          isDragging
            ? 'bg-[#0051FF] text-white dark:bg-[var(--legendary-yellow)] dark:text-black'
            : 'bg-zinc-100 text-zinc-900 dark:bg-zinc-900 dark:text-zinc-100'
        }`}
      >
        <Upload className={compact ? 'h-4 w-4' : 'h-5 w-5'} aria-hidden="true" />
      </div>

      <div className="space-y-1">
        <p
          className={`font-semibold tracking-tight text-zinc-950 dark:text-zinc-50 ${
            compact ? 'text-sm' : 'text-base sm:text-lg'
          }`}
        >
          {isDragging ? 'Solte para adicionar aqui' : title}
        </p>
        <p className="text-xs text-zinc-600 dark:text-zinc-400 sm:text-sm">
          {subtitle}
        </p>
      </div>

      {!compact && (
        <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-500">
          Clique para escolher · arraste e solte · ou pressione{' '}
          <kbd className="rounded border border-zinc-300 bg-zinc-100 px-1.5 py-0.5 font-mono text-[11px] text-zinc-800 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200">
            Ctrl+V
          </kbd>{' '}
          / <kbd className="rounded border border-zinc-300 bg-zinc-100 px-1.5 py-0.5 font-mono text-[11px] text-zinc-800 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200">
            Cmd+V
          </kbd>
        </p>
      )}

      <input
        id={id}
        ref={inputRef}
        type="file"
        accept={accept}
        multiple={multiple}
        className="sr-only"
        onChange={(e) => {
          handleFiles(e.target.files);
          e.target.value = '';
        }}
      />
    </label>
  );
}
