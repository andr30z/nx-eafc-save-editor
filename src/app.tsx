import { logStartup } from "./startup.ts";
import { profileSaves } from "./titles.ts";
import type { Slot, EditableField } from './types.ts';
import React, { useEffect, useReducer } from "react";
import { Rect, Text } from "react-tela";
import { render } from "react-tela/render";

import { careerFields, validate, writeCareer } from "./career.ts";
import { inspect, encodeChanges } from "./slot.ts";

function read(path: URL, limit: number) {
  const size = Switch.statSync(path)?.size;
  if (!size || size > limit) throw Error("File missing or too large.");
  const buffer = Switch.readFileSync(path);
  if (buffer?.byteLength !== size) throw Error("Could not read the entire file.");
  return new Uint8Array(buffer);
}
function loadSlot(dir: URL): Slot {
  const slotName = new TextDecoder().decode(read(new URL("name", dir), 128));
  const index = read(new URL("INDEX", dir), 240);
  const data = read(new URL("DATA", dir), 32 * 1024 * 1024);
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
    const dir = new URL(encodeURIComponent(entry) + "/", root);
    if (!/^[0-9a-f]{8}$/i.test(entry)) continue;
    try {
      const slot = loadSlot(dir);
      items.push({
        label: slot.model.label,
        run() {
          busy("Opening save…", async () => {
            const selected = loadSlot(dir);
            selected.career = await careerFields(selected);
            state.slot = selected;
            fields();
          });
        },
      });
    } catch {
      items.push({ label: entry + "   ·   Unknown format" });
    }
  }
  items.push({ label: "Advanced · Hex Editor", run: directory });
  menu("library", items);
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
    { key: "label", label: "Save Title", value: slot.model.label },
    ...slot.model.fields,
    ...(slot.career?.fields ?? []),
  ];
}
function fields(selectedKey?: string) {
  const slot = state.slot!;
  const items = fieldList(slot).map((field) => ({
    label: field.label + "   ·   " + (slot.changes[field.key] ?? field.value),
    run: () => {
      if ("starOffset" in field || field.key.startsWith("skill")) {
        state.rating = { field, value: Number(slot.changes[field.key] ?? field.value),
          max: "starOffset" in field ? 5 : 99 };
        menu("rating", []);
      }
      else if ("shift" in field) selectStars(slot, field);
      else typeField(slot, field);
    },
  }));
  if (Object.keys(slot.changes).length)
    items.unshift({ label: "Review Changes", run: reviewSlot });
  menu("fields", items);
  if (selectedKey)
    state.index = Math.max(
      0,
      fieldList(slot).findIndex((f) => f.key === selectedKey) +
        (Object.keys(slot.changes).length ? 1 : 0),
    );
  if (!slot.career && slot.model.kind === "Player Career")
    state.note = "Only summary fields are available for this save.";
}
function selectStars(slot: Slot, field: EditableField) {
  const current = Number(slot.changes[field.key] ?? field.value);
  const ratings = Array.from({ length: 5 }, (_, index) => {
    const rating = index + 1;
    return {
      label: "★".repeat(rating) + "☆".repeat(5 - rating) + "     " + rating + " / 5",
      run() {
        const value = String(rating);
        if (value === field.value) delete slot.changes[field.key];
        else slot.changes[field.key] = value;
        fields(field.key);
      },
    };
  });
  state.starField = field;
  menu("stars", ratings);
  state.index = current - 1;
}
interface TextDraft {
  field: EditableField;
  text: string;
  cursor: number;
  limit: number;
}

function typeField(slot: Slot, field: EditableField) {
  const kb = navigator.virtualKeyboard;
  const limit = field.key === "label" ? 120 : 31;
  const initial = slot.changes[field.key] ?? field.value;
  const update = () => {
    state.draft = { field, text: kb.value, cursor: kb.cursorIndex, limit };
    state.refresh();
  };
  const submit = () => {
    const value = kb.value.trim();
    try {
      if (!value || new TextEncoder().encode(value).length > limit)
        throw Error("Enter a nonempty value within the byte limit.");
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
    kb.removeEventListener("change", update);
    kb.removeEventListener("cursormove", update);
    kb.removeEventListener("geometrychange", geometry);
    kb.removeEventListener("submit", submit);
    state.draft = undefined;
    state.typing = false;
    state.refresh();
  }
  function geometry() {
    if (kb.boundingRect.height) return;
    // nx.js sends the hide event immediately before submit, also on cancel.
    kb.removeEventListener("geometrychange", geometry);
    setTimeout(cleanup, 200);
  }
  state.typing = true;
  state.note = "";
  kb.minLength = 1;
  kb.maxLength = limit;
  kb.okButtonText = "Accept";
  kb.addEventListener("change", update);
  kb.addEventListener("cursormove", update);
  kb.addEventListener("submit", submit);
  try {
    kb.show();
    kb.addEventListener("geometrychange", geometry);
    kb.value = initial;
    kb.cursorIndex = initial.length;
    update();
  } catch (error) {
    cleanup();
    throw error;
  }
}

function KeyboardPreview({ draft }: { draft: TextDraft }) {
  const { field, text, cursor, limit } = draft;
  const characters = Array.from(text);
  const start = Math.max(0, Math.min(cursor - 14, characters.length - 26));
  const before = characters.slice(start, cursor).join("");
  const after = characters.slice(cursor, start + 26).join("");
  const bytes = new TextEncoder().encode(text).length;
  const capacity = "bodyPos" in field ? new TextEncoder().encode(field.value).length : limit;
  const invalid = "bodyPos" in field ? bytes !== capacity : bytes > capacity;
  return (
    <>
      <Rect width={1280} height={720} fill="#101d22" />
      <Label y={12} size={24} color="#83edb9">{field.label}</Label>
      <Label x={990} y={12} size={22} color={invalid ? "#f7cb88" : "#edf4f2"}>
        {bytes + " / " + capacity + " bytes"}
      </Label>
      <Rect x={54} y={50} width={1172} height={62} fill="#21343a" />
      <Label x={72} y={60} size={32} width={1130}>
        {(start ? "…" : "") + before + "│" + after + (characters.length > start + 26 ? "…" : "")}
      </Label>
      <Label y={123} size={21} color={invalid ? "#f7cb88" : "#a6bbb8"}>
        {invalid ? "Check the byte count before accepting." : "Original: " + field.value}
      </Label>
    </>
  );
}
function reviewSlot() {
  const s = state.slot!;
  menu(
    "slotReview",
    fieldList(s)
      .filter((f) => f.key in s.changes)
      .map((f) => ({
        label: f.label + "   ·   " + f.value + "  →  " + s.changes[f.key],
      })),
  );
}
async function persistSlot() {
  const s = state.slot!;
  const output = await writeCareer(
    encodeChanges(s.index, s.data, s.slotName, s.changes),
    s,
    s.changes,
  );
  const originals = {
    DATA: s.data,
    INDEX: s.index,
    name: new TextEncoder().encode(s.slotName),
  };
  const folder = new URL(
    hex(state.save!.id) +
      "/" +
      Date.now() +
      "/" +
      s.dir.pathname.split("/").filter(Boolean).pop() +
      "/",
    backupRoot,
  );
  Switch.mkdirSync(folder);
  for (const [name, bytes] of Object.entries(originals)) {
    if (!equal(Switch.readFileSync(new URL(name, s.dir)), bytes))
      throw Error("The save has changed. Reopen it to continue.");
    const target = new URL(name, folder);
    if (Switch.statSync(target))
      throw Error("A backup already exists at this location.");
    Switch.writeFileSync(target, bytes);
    if (!equal(Switch.readFileSync(target), bytes))
      throw Error("Backup incomplete.");
  }
  try {
    for (const [name, bytes] of Object.entries(output)) {
      const path = new URL(name, s.dir);
      Switch.writeFileSync(path, bytes);
      if (!equal(Switch.readFileSync(path), bytes))
        throw Error("Verification failed.");
    }
    state.save!.commit();
  } catch {
    closeSave();
    throw Error("Save failed. Backup at " + folder.href);
  }
  state.slot = loadSlot(s.dir);
  state.slot.career = await careerFields(state.slot);
  fields();
  state.note = "Changes saved. Slot backed up to the SD card.";
}

const backupRoot = "sdmc:/switch/nx-eafc-saveeditor/backups/";
const hex = (n: number | bigint, width = 2) => n.toString(16).toUpperCase().padStart(width, "0");
type Page = keyof typeof title;
type MenuItem = { label: string; run?: () => void };
interface EditorState {
  starField?: EditableField;
  rating?: { field: EditableField; value: number; max: number };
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
  edits: Map<number,number>;
  offset: number;
  draft?: TextDraft;
  typing: boolean;
  busy: boolean;
  refresh: () => void;
}
const state: EditorState = {
  save: null, slot: null, file: null, name: "", bytes: new Uint8Array(0),
  edits: new Map(), offset: 0, typing: false, busy: false, refresh: () => {},
  page: "home",
  items: [],
  index: 0,
  note: "",
  dirs: [],
  step: 0,
};
const steps = [1, 16, 256, 4096, 65536, 1048576];
function menu(page: Page, items: MenuItem[]) {
  Object.assign(state, { page, items, index: 0, note: "" });
}
function home() {
  menu("home", [{ label: "Open a Profile's Save", run: openProfile }]);
}
function openProfile() {
  const profile = Switch.Profile.select();
  if (!profile) return;
  const items = profileSaves(profile).map(({ save, title }) => ({
    label: title + "   /   " + profile.nickname + "   ·   " + hex(save.id),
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
  menu("saves", items);
  if (!items.length)
    state.note = "No EA SPORTS FC saves found for this profile.";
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
  if (!names) throw Error("Could not list folder contents.");
  menu(
    "files",
    names.sort().map((name) => {
      const url = new URL(encodeURIComponent(name), dir);
      const stat = Switch.statSync(url);
      if (!stat) throw Error("Could not read file information for " + name);
      const folder = (stat.mode & 0xf000) === 0x4000;
      return {
        label: (folder ? "▸  " : "") + name,
        run() {
          if (folder) {
            state.dirs.push(new URL(url.href + "/"));
            try {
              directory();
            } catch (err) {
              state.dirs.pop();
              throw err;
            }
          } else {
            if (!stat.size || stat.size > 32 * 1024 * 1024)
              throw Error("Select a file between 1 byte and 32 MiB.");
            const buffer = Switch.readFileSync(url);
            if (!buffer || buffer.byteLength !== stat.size)
              throw Error("Could not read the entire file.");
            Object.assign(state, {
              page: "edit",
              file: url,
              name,
              bytes: new Uint8Array(buffer),
              edits: new Map(),
              offset: 0,
              step: 0,
              note: "",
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
    throw Error("The file has changed. Reopen it to continue.");
  const folder = backupRoot + hex(save.id) + "/" + Date.now() + "/";
  const backup = folder + file.pathname.slice(1);
  Switch.mkdirSync(new URL(".", backup));
  if (Switch.statSync(backup))
    throw Error("A backup with this name already exists.");
  Switch.writeFileSync(backup, bytes);
  if (!equal(Switch.readFileSync(backup), bytes))
    throw Error("Backup verification failed.");
  const output = bytes.slice();
  for (const [offset, value] of edits) output[offset] = value;
  try {
    Switch.writeFileSync(file, output);
    if (!equal(Switch.readFileSync(file), output))
      throw Error("Could not verify the saved file.");
    save.commit();
  } catch (err) {
    closeSave();
    throw Error("Save failed. Backup at " + backup);
  }
  Object.assign(state, {
    page: "edit",
    bytes: output,
    note: "Saved. Backup at " + folder,
  });
  edits.clear();
}
function input(key: string) {
  const s = state;
  if (s.typing || s.busy) return;
  if (s.page === "rating" && s.rating && s.slot) {
    const { field, max, value } = s.rating;
    if (key === "left") s.rating.value = Math.max(1, value - 1);
    if (key === "right") s.rating.value = Math.min(max, value + 1);
    if (key === "X") s.rating.value = Number(field.value);
    if (key === "A") {
      if (value === Number(field.value)) delete s.slot.changes[field.key];
      else s.slot.changes[field.key] = String(value);
    }
    if (key === "A" || key === "B") {
      s.rating = undefined;
      fields(field.key);
    }
    return;
  }
  if (s.page === "stars") {
    if (key === "B") return fields(s.starField?.key);
    if (key === "A") return s.items[s.index].run?.();
    if (key === "left" || key === "up") s.index = Math.max(0, s.index - 1);
    if (key === "right" || key === "down") s.index = Math.min(4, s.index + 1);
    return;
  }
  if (s.page === "edit") {
    const value = s.edits.get(s.offset) ?? s.bytes[s.offset];
    if (key === "left" || key === "right")
      s.offset = Math.max(
        0,
        Math.min(
          s.bytes.length - 1,
          s.offset + (key === "left" ? -1 : 1) * steps[s.step],
        ),
      );
    if (key === "L" || key === "R")
      s.step = Math.max(
        0,
        Math.min(steps.length - 1, s.step + (key === "L" ? -1 : 1)),
      );
    if (key === "up" || key === "down") {
      const next = (value + (key === "up" ? 1 : 255)) & 255;
      if (next === s.bytes[s.offset]) s.edits.delete(s.offset);
      else s.edits.set(s.offset, next);
      s.note = "";
    }
    if (key === "X") s.edits.delete(s.offset);
    if (key === "A" && s.edits.size)
      menu(
        "review",
        [...s.edits].map(([i, v]) => ({
          label: hex(i, 8) + "     " + hex(s.bytes[i]) + "  →  " + hex(v),
        })),
      );
    if (key === "B") {
      if (s.edits.size)
        menu("discard", [
          { label: "Keep Editing", run: () => (s.page = "edit") },
          { label: "Discard Changes", run: directory },
        ]);
      else directory();
    }
    return;
  }
  if (s.page === "fields" && (key === "L" || key === "R"))
    s.index = Math.min(
      s.items.length - 1,
      Math.max(0, s.index + (key === "L" ? -6 : 6)),
    );
  if (key === "up") s.index = Math.max(0, s.index - 1);
  if (key === "down")
    s.index = Math.min(Math.max(0, s.items.length - 1), s.index + 1);
  if (key === "A") s.items[s.index]?.run?.();
  if (key === "Y" && s.page === "slotReview")
    return busy("Verifying and saving…", persistSlot);
  if (key === "Y" && s.page === "review") apply();
  if (key === "B") {
    if (s.page === "slotReview" || s.page === "discardSlot") return fields();
    if (s.page === "fields") {
      if (!Object.keys(s.slot!.changes).length) return library();
      return menu("discardSlot", [
        { label: "Keep Editing", run: fields },
        { label: "Discard Changes", run: library },
      ]);
    }
    if (s.page === "files" && s.dirs.length === 1) return library();
    if (["review", "discard"].includes(s.page)) s.page = "edit";
    else if (s.page === "files" && s.dirs.length > 1) {
      s.dirs.pop();
      directory();
    } else closeSave();
  }
}
const title = {
  rating: "Adjust Rating",
  stars: "Choose Star Rating",
  library: "My Saves",
  fields: "Edit Save",
  slotReview: "Review Changes",
  discardSlot: "Discard Changes?",
  home: "Save Editor",
  saves: "Select Save",
  files: "Save Files",
  edit: "Edit Bytes",
  review: "Review Changes",
  discard: "Discard Changes?",
};
const keys = {
  0: "A",
  1: "B",
  2: "X",
  3: "Y",
  6: "L",
  7: "R",
  12: "left",
  13: "up",
  14: "right",
  15: "down",
};
function Label({
  x = 54,
  y,
  size = 26,
  color = "#edf4f2",
  children,
  width = 1160,
}: { x?: number; y: number; size?: number; color?: string; children: React.ReactNode; width?: number }) {
  return (
    <Text
      x={x}
      y={y}
      fontSize={size}
      fill={color}
      maxWidth={width}
      overflow="ellipsis"
    >
      {String(children)}
    </Text>
  );
}
function menuButtons(raw: bigint, axes: readonly number[], page: Page) {
  let bits = Number(raw & 0xffffn);
  if (page === "edit" || (bits & 0xf000)) return bits;

  // libnx reports each stick's directions in the same order as the D-pad.
  if (page !== "rating") {
    const sticks = Number((raw >> 16n) & 0xffn);
    const up = sticks & 0x22, down = sticks & 0x88;
    if (up && down) return bits;
    if (up) return bits | (1 << 13);
    if (down) return bits | (1 << 15);
    if (page !== "stars") return bits;
  }
  const left = 1 << 12, right = 1 << 14;
  if (axes[0] < -0.55 || axes[2] < -0.55) bits |= left;
  if (axes[0] > 0.55 || axes[2] > 0.55) bits |= right;
  if ((bits & left) && (bits & right)) bits &= ~(left | right);
  return bits;
}

function App() {
  const [, refresh] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    state.refresh = refresh;
    let old = 0,
      heldAt = 0;
    const timer = setInterval(() => {
      const pad = Array.from(navigator.getGamepads()).find((p) => p?.connected);
      const bits = pad ? menuButtons(pad.rawButtons, pad.axes, state.page) : 0;
      const now = Date.now();
      const repeat = bits === old && now >= heldAt;
      for (const [bit, key] of Object.entries(keys)) {
        const mask = 1 << Number(bit);
        if (bits & mask && (!(old & mask) || (repeat && Number(bit) >= 12))) {
          try {
            if (!state.typing) input(key);
          } catch (err) {
            state.note = String(err instanceof Error ? err.message : err);
          }
          const interval = state.rating?.max === 99 ? 55 : 95;
          heldAt = now + (repeat ? interval : 400);
          refresh();
          break;
        }
      }
      old = bits;
    }, 32);
    return () => clearInterval(timer);
  }, []);
  const s = state,
    editing = s.page === "edit",
    start = Math.floor(s.index / 6) * 6;
  if (s.draft) return <KeyboardPreview draft={s.draft} />;
  const base = editing ? Math.floor(s.offset / 8) * 8 : 0;
  return (
    <>
      <Rect width={1280} height={720} fill="#101d22" />
      <Label y={34} size={23} color="#6de3b0">
        {s.gameTitle || "EA SPORTS FC"}
      </Label>
      <Label y={76} size={49}>
        {s.rating?.field.label ?? title[s.page]}
      </Label>
      <Label y={150} color="#a6bbb8">
        {s.rating
          ? "Saved rating: " + s.rating.field.value + " / " + s.rating.max
          : s.page === "stars"
          ? s.starField?.label + "   ·   Saved rating: " + s.starField?.value + " / 5"
          : s.page === "fields"
          ? s.slot!.model.kind + "   ·   " + (s.index + 1) + "/" + s.items.length
          : editing
            ? s.name
            : s.page === "files"
              ? decodeURIComponent(s.dirs.at(-1)!.pathname)
              : s.page === "review"
                ? s.name + "   ·   " + s.items.length + " change(s)"
                : s.page === "home"
                  ? "Select the profile you use in the game."
                  : ""}
      </Label>
      {s.rating ? (
        <>
          <Label y={228} size={76} color="#83edb9">
            {s.rating.value + " / " + s.rating.max}
          </Label>
          <Rect x={54} y={350} width={1172} height={26} fill="#385155"/>
          <Rect x={54} y={350} width={1172 * s.rating.value / s.rating.max} height={26} fill="#83edb9"/>
          <Label y={413} size={36}>
            {s.rating.max === 5
              ? "★".repeat(s.rating.value) + "☆".repeat(5 - s.rating.value)
              : "Hold left or right on the D-pad or either stick."}
          </Label>
        </>
      ) : editing ? (
        <>
          <Label y={225}>Address 0x</Label>
          <Label x={245} y={225}>
            {hex(s.offset, 8)}
          </Label>
          {Array.from(s.bytes.subarray(base, base + 8), (v, j) => {
            const i = base + j,
              active = i === s.offset;
            return (
              <React.Fragment key={j}>
                <Rect
                  x={54 + j * 144}
                  y={292}
                  width={128}
                  height={84}
                  fill={active ? "#83edb9" : "#23383d"}
                />
                <Label
                  x={85 + j * 144}
                  y={311}
                  size={38}
                  color={active ? "#10221e" : "#edf4f2"}
                >
                  {hex(s.edits.get(i) ?? v)}
                </Label>
              </React.Fragment>
            );
          })}
          <Label y={420}>
            {"Original   " +
              hex(s.bytes[s.offset]) +
              "     ·     Step   " +
              steps[s.step] +
              " byte(s)     ·     Changes   " +
              s.edits.size}
          </Label>
        </>
      ) : (
        s.items.slice(start, start + 6).map((item, j) => (
          <React.Fragment key={j}>
            <Rect
              x={54}
              y={203 + 57 * j}
              width={1172}
              height={50}
              fill={s.index === start + j ? "#83edb9" : "#21343a"}
            />
            <Label
              x={75}
              y={212 + 57 * j}
              color={s.index === start + j ? "#10221e" : "#edf4f2"}
            >
              {item.label}
            </Label>
          </React.Fragment>
        ))
      )}
      <Label y={565} size={22} color="#f7cb88">
        {s.note ||
          (s.page === "fields" &&
          s.items[s.index]?.label.includes("(provisional)")
            ? "Attribute inferred from its position. Check which rating changed in the game."
            : s.page === "fields" &&
                s.items[s.index]?.label.startsWith("Season")
              ? "Experimental counter. Its effect on retirement is unknown."
              : s.page === "fields" &&
                  /^(First Name|Last Name)/.test(s.items[s.index]?.label)
                ? "Keep the same byte length as the current name."
                : s.page === "files" && !s.items.length
                  ? "Empty folder"
                  : "")}
      </Label>
      <Rect x={54} y={620} width={1172} height={2} fill="#385155" />
      <Label y={644} size={23}>
        {s.rating
          ? "← → Adjust    X Reset    A Confirm    B Cancel"
          : s.page === "stars"
          ? "↑ ↓ Select    ← → Adjust    A Confirm    B Cancel"
          : editing
          ? "← → Address    ↑ ↓ Value    L/R Step    X Reset byte    A Review    B Back"
          : ["review", "slotReview"].includes(s.page)
            ? "↑ ↓ Browse    Y Back up and save    B Edit"
            : s.page === "fields"
              ? "↑ ↓ Navigate    L/R Page    A Edit or review    B Back"
              : "↑ ↓ Navigate    A Select    B Back"}
      </Label>
    </>
  );
}
home();
logStartup("Rendering home screen");
const root = render(<App />, screen);
root.addEventListener("render", () => logStartup("Home screen drawn"), { once: true });






