import { logStartup } from './startup.ts';
import React from 'react';
import { Rect } from 'react-tela';
import { render } from 'react-tela/render';
import { Label } from './components/Label.tsx';
import { ByteEditor } from './components/ByteEditor.tsx';
import { RatingEditor } from './components/RatingEditor.tsx';
import { MenuList } from './components/MenuList.tsx';
import { KeyboardPreview } from './components/KeyboardPreview.tsx';
import { state, pageTitles } from './editorState.ts';
import { home } from './editorActions.ts';
import { useGamepadInput } from './gamepad.ts';
import { pageSubtitle, editorNotice, controlHint } from './editorMessages.ts';

function App() {
  useGamepadInput();
  if (state.draft) return <KeyboardPreview draft={state.draft} />;
  return (
    <>
      <Rect width={1280} height={720} fill="#101d22" />
      <Label y={34} size={23} color="#6de3b0">
        {state.gameTitle || 'EA SPORTS FC'}
      </Label>
      <Label y={76} size={49}>
        {state.rating?.field.label ?? pageTitles[state.page]}
      </Label>
      <Label y={150} color="#a6bbb8">
        {pageSubtitle(state)}
      </Label>
      {state.rating ? (
        <RatingEditor rating={state.rating} />
      ) : state.page === 'edit' ? (
        <ByteEditor bytes={state.bytes} edits={state.edits} offset={state.offset} step={state.step} />
      ) : (
        <MenuList items={state.items} selectedIndex={state.index} />
      )}
      <Label y={565} size={22} color="#f7cb88">
        {editorNotice(state)}
      </Label>
      <Rect x={54} y={620} width={1172} height={2} fill="#385155" />
      <Label y={644} size={23}>
        {controlHint(state)}
      </Label>
    </>
  );
}

home();

logStartup('Rendering home screen');

const root = render(<App />, screen);

root.addEventListener('render', () => logStartup('Home screen drawn'), { once: true });
