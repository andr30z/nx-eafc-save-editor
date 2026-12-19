import { profileSaves, slotDirectory } from './titles.ts';
import type { Slot, EditableField } from './types.ts';
import { state, hex, addressSteps, type MenuItem, type Page } from './editorState.ts';
import { positions, careerFields, validate, writeCareer } from './career.ts';
import { inspect, encodeChanges } from './slot.ts';

function read(path: URL, limit: number) {
  const size = Switch.statSync(path)?.size;
  if (!size || size > limit) throw Error('File missing or too large.');
  const buffer = Switch.readFileSync(path);
  if (buffer?.byteLength !== size) throw Error('Could not read the entire file.');

  return new Uint8Array(buffer);
}

function loadSlot(dir: URL): Slot {
  const slotName = new TextDecoder().decode(read(new URL('name', dir), 128));
  const index = read(new URL('INDEX', dir), 240);
  const data = read(new URL('DATA', dir), 32 * 1024 * 1024);

  return {
    dir,
    slotName,
    index,
    data,
    model: inspect(index, data, slotName),
    changes: {},
  };
}

function library() {
  const root = state.dirs[0];
  state.slot = null;
  const items = [];

  for (const entry of Switch.readDirSync(root) ?? []) {
    try {
      const dir = slotDirectory(root, entry);
      if (!dir) continue;
      const slot = loadSlot(dir);
      items.push({
        label: slot.model.label,
        run() {
          busy('Opening save…', async () => {
            const selected = loadSlot(dir);
            selected.career = await careerFields(selected);
            state.slot = selected;
            fields();
          });
        },
      });
    } catch {
      items.push({ label: entry + '   ·   Unknown format' });
    }
  }

  items.push({ label: 'Advanced · Hex Editor', run: directory });
  menu('library', items);
}

async function busy(message: string, action: () => Promise<void>) {
  if (state.busy) return;
  state.busy = true;
  state.note = message;
  state.refresh();

  try {
    await action();
  } catch (err) {
    state.note = String(err instanceof Error ? err.message : err);
  } finally {
    state.busy = false;
    state.refresh();
  }
}

function fieldList(slot: Slot): EditableField[] {
  return [
    { key: 'label', label: 'Save Title', value: slot.model.label },
    ...slot.model.fields,
    ...(slot.career?.fields ?? []),
  ];
}

function displayValue(field: EditableField, value: string) {
  if (field.key === 'position') return positions.get(value) ?? value;
  if (field.key !== 'selectionStatus') return value;
  if (value === '0') return 'Reserve';
  if (value === '3') return 'Starting XI';

  return 'Unknown (' + value + ')';
}

function fields(selectedKey?: string) {
  const slot = state.slot!;
  const items = fieldList(slot).map((field) => ({
    label: field.label + '   ·   ' + displayValue(field, slot.changes[field.key] ?? field.value),
    run: () => {
      if (field.key === 'selectionStatus' || field.key === 'position') {
        const options = field.key === 'position' ? [...positions.keys()] : ['0', '3'];
        if (!options.includes(field.value)) options.unshift(field.value);
        menu(
          field.key,
          options.map((value) => ({
            label: displayValue(field, value),
            run() {
              if (value === field.value) delete slot.changes[field.key];
              else slot.changes[field.key] = value;
              fields(field.key);
            },
          })),
        );

        state.index = options.indexOf(slot.changes[field.key] ?? field.value);
      } else if (
        'starOffset' in field ||
        field.key.startsWith('skill') ||
        field.key === 'selectionProgress'
      ) {
        state.rating = {
          field,
          value: Number(slot.changes[field.key] ?? field.value),
          min: field.key === 'selectionProgress' ? 0 : 1,
          max: 'max' in field ? field.max : 99,
        };
        menu('rating', []);
      } else if ('shift' in field) selectStars(slot, field);
      else typeField(slot, field);
    },
  }));

  if (Object.keys(slot.changes).length) items.unshift({ label: 'Review Changes', run: reviewSlot });
  menu('fields', items);
  if (selectedKey)
    state.index = Math.max(
      0,
      fieldList(slot).findIndex((f) => f.key === selectedKey) +
        (Object.keys(slot.changes).length ? 1 : 0),
    );

  if (!slot.career && slot.model.kind === 'Player Career')
    state.note = 'Only summary fields are available for this save.';
}

function selectStars(slot: Slot, field: EditableField) {
  const current = Number(slot.changes[field.key] ?? field.value);
  const ratings = Array.from({ length: 5 }, (_, index) => {
    const rating = index + 1;
    return {
      label: '★'.repeat(rating) + '☆'.repeat(5 - rating) + '     ' + rating + ' / 5',
      run() {
        const value = String(rating);
        if (value === field.value) delete slot.changes[field.key];
        else slot.changes[field.key] = value;
        fields(field.key);
      },
    };
  });

  state.starField = field;
  menu('stars', ratings);
  state.index = current - 1;
}

function typeField(slot: Slot, field: EditableField) {
  const keyboard = navigator.virtualKeyboard;
  const limit = field.key === 'label' ? 120 : 31;
  const initial = slot.changes[field.key] ?? field.value;
  const update = () => {
    state.draft = { field, text: keyboard.value, cursor: keyboard.cursorIndex, limit };
    state.refresh();
  };

  const submit = () => {
    const value = keyboard.value.trim();

    try {
      if (!value || new TextEncoder().encode(value).length > limit)
        throw Error('Enter a nonempty value within the byte limit.');
      validate(field, value);
      if (value === field.value) delete slot.changes[field.key];
      else slot.changes[field.key] = value;
      fields(field.key);
    } catch (error) {
      state.note = error instanceof Error ? error.message : String(error);
    }

    state.refresh();
  };

  function cleanup() {
    keyboard.removeEventListener('change', update);
    keyboard.removeEventListener('cursormove', update);
    keyboard.removeEventListener('geometrychange', geometry);
    keyboard.removeEventListener('submit', submit);
    state.draft = undefined;
    state.typing = false;
    state.refresh();
  }

  function geometry() {
    if (keyboard.boundingRect.height) return;
    // nx.js sends the hide event immediately before submit, also on cancel.
    keyboard.removeEventListener('geometrychange', geometry);
    setTimeout(cleanup, 200);
  }

  state.typing = true;
  state.note = '';
  keyboard.minLength = 1;
  keyboard.maxLength = limit;
  keyboard.okButtonText = 'Accept';
  keyboard.addEventListener('change', update);
  keyboard.addEventListener('cursormove', update);
  keyboard.addEventListener('submit', submit);

  try {
    keyboard.show();
    keyboard.addEventListener('geometrychange', geometry);
    keyboard.value = initial;
    keyboard.cursorIndex = initial.length;
    update();
  } catch (error) {
    cleanup();
    throw error;
  }
}

function reviewSlot() {
  const slot = state.slot!;
  menu(
    'slotReview',
    fieldList(slot)
      .filter((f) => f.key in slot.changes)
      .map((f) => ({
        label:
          f.label +
          '   ·   ' +
          displayValue(f, f.value) +
          '  →  ' +
          displayValue(f, slot.changes[f.key]),
      })),
  );
}

async function persistSlot() {
  const slot = state.slot!;
  const output = await writeCareer(
    encodeChanges(slot.index, slot.data, slot.slotName, slot.changes),
    slot,
    slot.changes,
  );

  const originals = {
    DATA: slot.data,
    INDEX: slot.index,
    name: new TextEncoder().encode(slot.slotName),
  };

  const folder = new URL(
    hex(state.save!.id) +
      '/' +
      Date.now() +
      '/' +
      slot.dir.pathname.split('/').filter(Boolean).pop() +
      '/',
    backupRoot,
  );

  Switch.mkdirSync(folder);

  for (const [name, bytes] of Object.entries(originals)) {
    if (!equal(Switch.readFileSync(new URL(name, slot.dir)), bytes))
      throw Error('The save has changed. Reopen it to continue.');
    const target = new URL(name, folder);
    if (Switch.statSync(target)) throw Error('A backup already exists at this location.');
    Switch.writeFileSync(target, bytes);
    if (!equal(Switch.readFileSync(target), bytes)) throw Error('Backup incomplete.');
  }

  try {
    for (const [name, bytes] of Object.entries(output)) {
      const path = new URL(name, slot.dir);
      Switch.writeFileSync(path, bytes);
      if (!equal(Switch.readFileSync(path), bytes)) throw Error('Verification failed.');
    }

    state.save!.commit();
  } catch {
    closeSave();
    throw Error('Save failed. Backup at ' + folder.href);
  }

  state.slot = loadSlot(slot.dir);
  state.slot.career = await careerFields(state.slot);
  fields();
  state.note = 'Changes saved. Slot backed up to the SD card.';
}

const backupRoot = 'sdmc:/switch/nx-eafc-saveeditor/backups/';

function menu(page: Page, items: MenuItem[]) {
  Object.assign(state, { page, items, index: 0, note: '' });
}

export function home() {
  menu('home', [{ label: "Open a Profile's Save", run: openProfile }]);
}

function openProfile() {
  const profile = Switch.Profile.select();
  if (!profile) return;
  const items = profileSaves(profile).map(({ save, title }) => ({
    label: title + '   /   ' + profile.nickname + '   ·   ' + hex(save.id),
    run() {
      const url = save.mount();
      Object.assign(state, { save, gameTitle: title, dirs: [url], file: null });

      try {
        library();
      } catch (err) {
        closeSave();
        throw err;
      }
    },
  }));

  menu('saves', items);
  if (!items.length) state.note = 'No EA SPORTS FC saves found for this profile.';
}

function closeSave() {
  state.save?.unmount();
  state.save = null;
  state.gameTitle = undefined;
  home();
}

function directory() {
  const dir = state.dirs[state.dirs.length - 1];
  const names = Switch.readDirSync(dir);
  if (!names) throw Error('Could not list folder contents.');
  menu(
    'files',
    names.sort().map((name) => {
      const url = new URL(encodeURIComponent(name), dir);
      const stat = Switch.statSync(url);
      if (!stat) throw Error('Could not read file information for ' + name);
      const folder = (stat.mode & 0xf000) === 0x4000;

      return {
        label: (folder ? '▸  ' : '') + name,
        run() {
          if (folder) {
            state.dirs.push(new URL(url.href + '/'));

            try {
              directory();
            } catch (err) {
              state.dirs.pop();
              throw err;
            }
          } else {
            if (!stat.size || stat.size > 32 * 1024 * 1024)
              throw Error('Select a file between 1 byte and 32 MiB.');
            const buffer = Switch.readFileSync(url);
            if (!buffer || buffer.byteLength !== stat.size)
              throw Error('Could not read the entire file.');
            Object.assign(state, {
              page: 'edit',
              file: url,
              name,
              bytes: new Uint8Array(buffer),
              edits: new Map(),
              offset: 0,
              step: 0,
              note: '',
            });
          }
        },
      };
    }),
  );
}

function equal(buffer: ArrayBuffer | null, bytes: Uint8Array) {
  return (
    buffer &&
    buffer.byteLength === bytes.length &&
    new Uint8Array(buffer).every((v, i) => v === bytes[i])
  );
}

function apply() {
  const { file, save, bytes, edits } = state;
  if (!file || !save) return;
  if (!equal(Switch.readFileSync(file), bytes))
    throw Error('The file has changed. Reopen it to continue.');
  const folder = backupRoot + hex(save.id) + '/' + Date.now() + '/';
  const backup = folder + file.pathname.slice(1);
  Switch.mkdirSync(new URL('.', backup));
  if (Switch.statSync(backup)) throw Error('A backup with this name already exists.');
  Switch.writeFileSync(backup, bytes);
  if (!equal(Switch.readFileSync(backup), bytes)) throw Error('Backup verification failed.');
  const output = bytes.slice();

  for (const [offset, value] of edits) output[offset] = value;

  try {
    Switch.writeFileSync(file, output);
    if (!equal(Switch.readFileSync(file), output)) throw Error('Could not verify the saved file.');
    save.commit();
  } catch (err) {
    closeSave();
    throw Error('Save failed. Backup at ' + backup);
  }

  Object.assign(state, {
    page: 'edit',
    bytes: output,
    note: 'Saved. Backup at ' + folder,
  });

  edits.clear();
}

export function handleInput(key: string) {
  if (state.typing || state.busy) return;
  if (state.page === 'rating' && state.rating && state.slot) {
    const { field, max, value } = state.rating;
    if (key === 'left') state.rating.value = Math.max(state.rating.min, value - 1);
    if (field.key === 'selectionProgress' && (key === 'L' || key === 'R'))
      state.rating.value = Math.max(0, Math.min(max, value + (key === 'R' ? 10 : -10)));
    if (key === 'right') state.rating.value = Math.min(max, value + 1);
    if (key === 'X') state.rating.value = Number(field.value);
    if (key === 'A') {
      if (value === Number(field.value)) delete state.slot.changes[field.key];
      else state.slot.changes[field.key] = String(value);
    }

    if (key === 'A' || key === 'B') {
      state.rating = undefined;
      fields(field.key);
    }

    return;
  }

  if (state.page === 'stars') {
    if (key === 'B') return fields(state.starField?.key);
    if (key === 'A') return state.items[state.index].run?.();
    if (key === 'left' || key === 'up') state.index = Math.max(0, state.index - 1);
    if (key === 'right' || key === 'down') state.index = Math.min(4, state.index + 1);

    return;
  }

  if (state.page === 'edit') {
    const value = state.edits.get(state.offset) ?? state.bytes[state.offset];
    if (key === 'left' || key === 'right')
      state.offset = Math.max(
        0,
        Math.min(
          state.bytes.length - 1,
          state.offset + (key === 'left' ? -1 : 1) * addressSteps[state.step],
        ),
      );

    if (key === 'L' || key === 'R')
      state.step = Math.max(0, Math.min(addressSteps.length - 1, state.step + (key === 'L' ? -1 : 1)));

    if (key === 'up' || key === 'down') {
      const next = (value + (key === 'up' ? 1 : 255)) & 255;
      if (next === state.bytes[state.offset]) state.edits.delete(state.offset);
      else state.edits.set(state.offset, next);
      state.note = '';
    }

    if (key === 'X') state.edits.delete(state.offset);
    if (key === 'A' && state.edits.size)
      menu(
        'review',
        [...state.edits].map(([i, v]) => ({
          label: hex(i, 8) + '     ' + hex(state.bytes[i]) + '  →  ' + hex(v),
        })),
      );

    if (key === 'B') {
      if (state.edits.size)
        menu('discard', [
          { label: 'Keep Editing', run: () => (state.page = 'edit') },
          { label: 'Discard Changes', run: directory },
        ]);
      else directory();
    }

    return;
  }

  if (state.page === 'fields' && key === 'X' && Object.keys(state.slot!.changes).length)
    return reviewSlot();
  if (state.page === 'fields' && (key === 'L' || key === 'R'))
    state.index = Math.min(state.items.length - 1, Math.max(0, state.index + (key === 'L' ? -6 : 6)));

  if (key === 'up') state.index = Math.max(0, state.index - 1);
  if (key === 'down') state.index = Math.min(Math.max(0, state.items.length - 1), state.index + 1);
  if (key === 'A') state.items[state.index]?.run?.();
  if (key === 'Y' && state.page === 'slotReview') return busy('Verifying and saving…', persistSlot);
  if (key === 'Y' && state.page === 'review') apply();
  if (key === 'B') {
    if (state.page === 'position') return fields('position');
    if (state.page === 'selectionStatus') return fields('selectionStatus');
    if (state.page === 'slotReview' || state.page === 'discardSlot') return fields();
    if (state.page === 'fields') {
      if (!Object.keys(state.slot!.changes).length) return library();
      return menu('discardSlot', [
        { label: 'Keep Editing', run: fields },
        { label: 'Discard Changes', run: library },
      ]);
    }

    if (state.page === 'files' && state.dirs.length === 1) return library();
    if (['review', 'discard'].includes(state.page)) state.page = 'edit';
    else if (state.page === 'files' && state.dirs.length > 1) {
      state.dirs.pop();
      directory();
    } else closeSave();
  }
}
