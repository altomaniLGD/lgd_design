export type EditorToolId =
  | 'crop'
  | 'size'
  | 'adjust'
  | 'magic-text'
  | 'gif'
  | 'video-gif';

export type ToolId = 'home' | EditorToolId;

export type ToastTone = 'info' | 'success' | 'warning' | 'error';

export interface ToastMessage {
  id: string;
  tone: ToastTone;
  text: string;
}

export interface TransferredAsset {
  id: string;
  target: EditorToolId;
  file: File;
  sourceLabel: string;
  append?: boolean;
}
