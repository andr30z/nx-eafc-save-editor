import React from 'react';
import { Rect } from 'react-tela';
import { Label } from './Label.tsx';
import type { EditorState } from '../editorState.ts';

export function RatingEditor({ rating }: { rating: NonNullable<EditorState['rating']> }) {
  return (
    <>
      <Label y={228} size={76} color="#83edb9">
        {rating.value + ' / ' + rating.max}
      </Label>
      <Rect x={54} y={350} width={1172} height={26} fill="#385155" />
      <Rect x={54} y={350} width={(1172 * rating.value) / rating.max} height={26} fill="#83edb9" />
      <Label y={413} size={36}>
        {rating.max === 5
          ? '★'.repeat(rating.value) + '☆'.repeat(5 - rating.value)
          : 'Hold left or right on the D-pad or either stick.'}
      </Label>
    </>
  );
}
