import type { EditorState } from './editorState.ts';

export function pageSubtitle({ rating, page, slot, index, items, name, dirs, starField }: EditorState) {
  if (rating) return `Saved rating: ${rating.field.value} / ${rating.max}`;

  switch (page) {
    case 'stars':
      return `${starField?.label}   ·   Saved rating: ${starField?.value} / 5`;
    case 'fields':
      return `${slot!.model.kind}   ·   ${index + 1}/${items.length}`;
    case 'edit':
      return name;
    case 'files':
      return decodeURIComponent(dirs.at(-1)!.pathname);
    case 'review':
      return `${name}   ·   ${items.length} change(s)`;
    case 'home':
      return 'Select the profile you use in the game.';
    default:
      return '';
  }
}

export function editorNotice({ note, page, items, index }: EditorState) {
  if (note) return note;
  if (page === 'slotReview' || page === 'review') {
    return 'Some changes only take effect after you play at least one match or advance time in Career Mode.';
  }

  if (page === 'files' && items.length === 0) return 'Empty folder';
  if (page !== 'fields') return '';

  const label = items[index]?.label ?? '';

  if (label.includes('(provisional)')) {
    return 'Attribute inferred from its position. Check which rating changed in the game.';
  }

  if (label.startsWith('Season Counter')) {
    return 'In Player Career, the game forces retirement when this counter reaches 15.';
  }

  if (/^(First Name|Last Name)/.test(label)) {
    return 'Keep the same byte length as the current name.';
  }

  return '';
}

export function controlHint({ rating, page, slot }: EditorState) {
  if (rating) {
    const largeStepHint = rating.field.key === 'selectionProgress' ? 'L/R ±10    ' : '';
    return largeStepHint + '← → Adjust    X Reset    A Confirm    B Cancel';
  }

  switch (page) {
    case 'stars':
      return '↑ ↓ Select    ← → Adjust    A Confirm    B Cancel';
    case 'edit':
      return '← → Address    ↑ ↓ Value    L/R Step    X Reset byte    A Review    B Back';
    case 'review':
    case 'slotReview':
      return '↑ ↓ Browse    Y Back up and save    B Edit';
    case 'fields':
      return slot && Object.keys(slot.changes).length
        ? '↑ ↓ Navigate    L/R Page    A Select    X Review    B Back'
        : '↑ ↓ Navigate    L/R Page    A Edit    B Back';
    default:
      return '↑ ↓ Navigate    A Select    B Back';
  }
}
