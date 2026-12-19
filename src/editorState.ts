import type { Slot, EditableField } from './types.ts';

export const pageTitles = {
  position: 'Player Position',
  selectionStatus: 'Squad Selection Status',
  rating: 'Adjust Rating',
  stars: 'Choose Star Rating',
  library: 'My Saves',
  fields: 'Edit Save',
  slotReview: 'Review Changes',
  discardSlot: 'Discard Changes?',
  home: 'Save Editor',
  saves: 'Select Save',
  files: 'Save Files',
  edit: 'Edit Bytes',
  review: 'Review Changes',
  discard: 'Discard Changes?',
};

export interface TextDraft {
  field: EditableField;
  text: string;
  cursor: number;
  limit: number;
}

export const hex = (n: number | bigint, width = 2) => n.toString(16).toUpperCase().padStart(width, '0');

export type Page = keyof typeof pageTitles;

export type MenuItem = { label: string; run?: () => void };

export interface EditorState {
  starField?: EditableField;
  rating?: { field: EditableField; value: number; min: number; max: number };
  gameTitle?: string;
  page: Page;
  items: MenuItem[];
  index: number;
  note: string;
  dirs: URL[];
  step: number;
  save: Switch.SaveData | null;
  slot: Slot | null;
  file: URL | null;
  name: string;
  bytes: Uint8Array;
  edits: Map<number, number>;
  offset: number;
  draft?: TextDraft;
  typing: boolean;
  busy: boolean;
  refresh: () => void;
}

export const state: EditorState = {
  save: null,
  slot: null,
  file: null,
  name: '',
  bytes: new Uint8Array(0),
  edits: new Map(),
  offset: 0,
  typing: false,
  busy: false,
  refresh: () => {},
  page: 'home',
  items: [],
  index: 0,
  note: '',
  dirs: [],
  step: 0,
};

export const addressSteps = [1, 16, 256, 4096, 65536, 1048576];
