export interface Field {
  key: string;
  label: string;
  value: string;
}

export interface Section {
  start: number;
  end: number;
  size: number;
  row: number;
}

export interface SlotModel {
  sections: Record<string, Section>;
  label: string;
  fields: (Field & { locations: number[] })[];
  kind: string;
  club?: string;
}

type NumericField = Field & { width: number; min: number; max: number };

export type CareerField =
  | (NumericField & { offsets: number[]; pointsTotal?: number })
  | (NumericField & { starOffset: number })
  | (NumericField & { offset: number; shift: number; careerOffset?: number })
  | (Field & { key: 'birth' })
  | (Field & { key: 'first' | 'last'; bodyPos: number[]; dataPos: number[] });

export interface Career {
  body: Uint8Array;
  start: number;
  packed: number;
  stars: ReturnType<typeof import('./stars.ts').starRecord>;
  fields: CareerField[];
  fullPos?: number[];
  fullData?: number;
}

export interface Slot {
  dir: URL;
  slotName: string;
  index: Uint8Array;
  data: Uint8Array;
  model: SlotModel;
  changes: Record<string, string>;
  career?: Career | null;
}

export type EditableField = Field | CareerField;
