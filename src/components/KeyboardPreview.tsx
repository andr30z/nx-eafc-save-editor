import React from 'react';
import { Rect } from 'react-tela';
import { Label } from './Label.tsx';
import type { TextDraft } from '../editorState.ts';

export function KeyboardPreview({ draft }: { draft: TextDraft }) {
  const { field, text, cursor, limit } = draft;
  const characters = Array.from(text);
  const start = Math.max(0, Math.min(cursor - 14, characters.length - 26));
  const before = characters.slice(start, cursor).join('');
  const after = characters.slice(cursor, start + 26).join('');
  const bytes = new TextEncoder().encode(text).length;
  const capacity = 'bodyPos' in field ? new TextEncoder().encode(field.value).length : limit;
  const invalid = 'bodyPos' in field ? bytes !== capacity : bytes > capacity;

  return (
    <>
      <Rect width={1280} height={720} fill="#101d22" />
      <Label y={12} size={24} color="#83edb9">
        {field.label}
      </Label>
      <Label x={990} y={12} size={22} color={invalid ? '#f7cb88' : '#edf4f2'}>
        {bytes + ' / ' + capacity + ' bytes'}
      </Label>
      <Rect x={54} y={50} width={1172} height={62} fill="#21343a" />
      <Label x={72} y={60} size={32} width={1130}>
        {(start ? '…' : '') + before + '│' + after + (characters.length > start + 26 ? '…' : '')}
      </Label>
      <Label y={123} size={21} color={invalid ? '#f7cb88' : '#a6bbb8'}>
        {invalid ? 'Check the byte count before accepting.' : 'Original: ' + field.value}
      </Label>
    </>
  );
}
