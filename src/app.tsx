import { isEaFcTitle } from "./titles.ts";
import type { Slot, EditableField } from './types.ts';
import React, { useEffect, useReducer } from "react";
import { Rect, Text } from "react-tela";
import { render } from "react-tela/render";

import { careerFields, validate, writeCareer } from "./career.ts";
import { inspect, encodeChanges } from "./slot.ts";

function read(path: URL, limit: number) {
  const size = Switch.statSync(path)?.size;
  if (!size || size > limit) throw Error("Arquivo ausente ou grande demais.");
  const buffer = Switch.readFileSync(path);
  if (buffer?.byteLength !== size) throw Error("Leitura incompleta.");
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
          busy("Abrindo carreira…", async () => {
            const selected = loadSlot(dir);
            selected.career = await careerFields(selected);
            state.slot = selected;
            fields();
          });
        },
      });
    } catch {
      items.push({ label: entry + "   ·   Formato desconhecido" });
    }
  }
  items.push({ label: "Avançado · Editor hexadecimal", run: directory });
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
    { key: "label", label: "Título do save", value: slot.model.label },
    ...slot.model.fields,
    ...(slot.career?.fields ?? []),
  ];
}
function fields(selectedKey?: string) {
  const slot = state.slot!;
  const items = fieldList(slot).map((field) => ({
    label: field.label + "   ·   " + (slot.changes[field.key] ?? field.value),
    run: () => typeField(slot, field),
  }));
  if (Object.keys(slot.changes).length)
    items.unshift({ label: "Revisar alterações", run: reviewSlot });
  menu("fields", items);
  if (selectedKey)
    state.index = Math.max(
      0,
      fieldList(slot).findIndex((f) => f.key === selectedKey) +
        (Object.keys(slot.changes).length ? 1 : 0),
    );
  if (!slot.career && slot.model.kind === "Carreira de atleta")
    state.note = "Somente os campos de resumo foram reconhecidos neste slot.";
}
function typeField(slot: Slot, field: EditableField) {
  const kb = navigator.virtualKeyboard;
  kb.minLength = 1;
  kb.maxLength = field.key === "label" ? 120 : 31;
  kb.okButtonText = "Aceitar";
  kb.value = slot.changes[field.key] ?? field.value;
  if ("width" in field && kb.value.includes("/")) kb.value = "";
  const submitted = () => {
    const value = kb.value.trim();
    if (!value || new TextEncoder().encode(value).length > kb.maxLength!) {
      state.note = "Texto vazio ou longo demais. Tente um nome menor.";
    } else {
      try {
        validate(field, value);
      } catch (err) {
        state.note = err instanceof Error ? err.message : String(err);
        state.refresh();
        return;
      }
      if (value === field.value) delete slot.changes[field.key];
      else slot.changes[field.key] = value;
      fields(field.key);
    }
    state.refresh();
  };
  const geometry = () => {
    if (kb.boundingRect.height) return;
    kb.removeEventListener("geometrychange", geometry);
    setTimeout(() => {
      kb.removeEventListener("submit", submitted);
      state.typing = false;
    }, 200);
  };
  kb.addEventListener("submit", submitted);
  kb.addEventListener("geometrychange", geometry);
  state.typing = true;
  kb.show();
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
      throw Error("O save mudou. Abra-o novamente.");
    const target = new URL(name, folder);
    if (Switch.statSync(target))
      throw Error("Já existe um backup nesse destino.");
    Switch.writeFileSync(target, bytes);
    if (!equal(Switch.readFileSync(target), bytes))
      throw Error("Backup incompleto.");
  }
  try {
    for (const [name, bytes] of Object.entries(output)) {
      const path = new URL(name, s.dir);
      Switch.writeFileSync(path, bytes);
      if (!equal(Switch.readFileSync(path), bytes))
        throw Error("Falha na verificação.");
    }
    state.save!.commit();
  } catch {
    closeSave();
    throw Error("Falha na gravação. Backup em " + folder.href);
  }
  state.slot = loadSlot(s.dir);
  state.slot.career = await careerFields(state.slot);
  fields();
  state.note = "Alterações gravadas. Backup do slot no cartão SD.";
}

const backupRoot = "sdmc:/switch/nx-eafc-saveeditor/backups/";
const hex = (n: number | bigint, width = 2) => n.toString(16).toUpperCase().padStart(width, "0");
type Page = keyof typeof title;
type MenuItem = { label: string; run?: () => void };
interface EditorState {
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
  menu("home", [{ label: "Abrir save de um perfil", run: openProfile }]);
}
function openProfile() {
  const profile = Switch.Profile.select();
  if (!profile) return;
  const items = [];
  for (const app of Switch.Application) {
    if (!isEaFcTitle(app.name)) continue;
    for (const save of app.filterSaveData(
      (s) => s.type === 1 && s.uid.every((v, i) => v === profile.uid[i]),
    )) {
      items.push({
        label:
          app.name + "   /   " + profile.nickname + "   ·   " + hex(save.id),
        run() {
          const url = save.mount();
          Object.assign(state, { save, gameTitle: app.name, dirs: [url], file: null });
          try {
            library();
          } catch (err) {
            closeSave();
            throw err;
          }
        },
      });
    }
  }
  menu("saves", items);
  if (!items.length)
    state.note = "Nenhum save do EA SPORTS FC encontrado para este perfil.";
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
  if (!names) throw Error("Falha ao listar a pasta.");
  menu(
    "files",
    names.sort().map((name) => {
      const url = new URL(encodeURIComponent(name), dir);
      const stat = Switch.statSync(url);
      if (!stat) throw Error("Falha ao consultar " + name);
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
              throw Error("Abra um arquivo entre 1 byte e 32 MiB.");
            const buffer = Switch.readFileSync(url);
            if (!buffer || buffer.byteLength !== stat.size)
              throw Error("Leitura incompleta.");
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
    throw Error("O arquivo mudou. Abra-o novamente.");
  const folder = backupRoot + hex(save.id) + "/" + Date.now() + "/";
  const backup = folder + file.pathname.slice(1);
  Switch.mkdirSync(new URL(".", backup));
  if (Switch.statSync(backup))
    throw Error("Já existe uma cópia com esse nome.");
  Switch.writeFileSync(backup, bytes);
  if (!equal(Switch.readFileSync(backup), bytes))
    throw Error("Falha na verificação do backup.");
  const output = bytes.slice();
  for (const [offset, value] of edits) output[offset] = value;
  try {
    Switch.writeFileSync(file, output);
    if (!equal(Switch.readFileSync(file), output))
      throw Error("Falha ao verificar a gravação.");
    save.commit();
  } catch (err) {
    closeSave();
    throw Error("Falha ao gravar. Backup em " + backup);
  }
  Object.assign(state, {
    page: "edit",
    bytes: output,
    note: "Gravado. Backup em " + folder,
  });
  edits.clear();
}
function input(key: string) {
  const s = state;
  if (s.typing || s.busy) return;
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
          { label: "Continuar editando", run: () => (s.page = "edit") },
          { label: "Descartar alterações", run: directory },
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
    return busy("Verificando e gravando…", persistSlot);
  if (key === "Y" && s.page === "review") apply();
  if (key === "B") {
    if (s.page === "slotReview" || s.page === "discardSlot") return fields();
    if (s.page === "fields") {
      if (!Object.keys(s.slot!.changes).length) return library();
      return menu("discardSlot", [
        { label: "Continuar editando", run: fields },
        { label: "Descartar alterações", run: library },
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
  library: "Meus saves",
  fields: "Editar save",
  slotReview: "Revisar alterações",
  discardSlot: "Descartar alterações?",
  home: "Editor de saves",
  saves: "Selecionar save",
  files: "Arquivos do save",
  edit: "Editar bytes",
  review: "Revisar alterações",
  discard: "Descartar alterações?",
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
function App() {
  const [, refresh] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    state.refresh = refresh;
    let old = 0,
      heldAt = 0;
    const timer = setInterval(() => {
      const pad = Array.from(navigator.getGamepads()).find((p) => p?.connected);
      const bits = Number((pad?.rawButtons ?? 0n) & 0xffffn);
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
          heldAt = now + (repeat ? 95 : 400);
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
  const base = editing ? Math.floor(s.offset / 8) * 8 : 0;
  return (
    <>
      <Rect width={1280} height={720} fill="#101d22" />
      <Label y={34} size={23} color="#6de3b0">
        {s.gameTitle || "EA SPORTS FC"}
      </Label>
      <Label y={76} size={49}>
        {title[s.page]}
      </Label>
      <Label y={150} color="#a6bbb8">
        {s.page === "fields"
          ? s.slot!.model.kind + "   ·   " + (s.index + 1) + "/" + s.items.length
          : editing
            ? s.name
            : s.page === "files"
              ? decodeURIComponent(s.dirs.at(-1)!.pathname)
              : s.page === "review"
                ? s.name + "   ·   " + s.items.length + " alteração(ões)"
                : s.page === "home"
                  ? "Selecione o perfil usado no jogo."
                  : ""}
      </Label>
      {editing ? (
        <>
          <Label y={225}>Endereço 0x</Label>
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
              "     ·     Passo   " +
              steps[s.step] +
              " byte(s)     ·     Alterações   " +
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
          s.items[s.index]?.label.includes("(provisório)")
            ? "Nome inferido pela ordem do save. Confira qual nota mudou no jogo."
            : s.page === "fields" &&
                s.items[s.index]?.label.startsWith("Temporada")
              ? "Hipótese em teste. O efeito sobre a aposentadoria é desconhecido."
              : s.page === "fields" &&
                  /^(Primeiro nome|Sobrenome)/.test(s.items[s.index]?.label)
                ? "Mantenha o mesmo comprimento em bytes do nome atual."
                : s.page === "files" && !s.items.length
                  ? "Pasta vazia"
                  : "")}
      </Label>
      <Rect x={54} y={620} width={1172} height={2} fill="#385155" />
      <Label y={644} size={23}>
        {editing
          ? "← → endereço    ↑ ↓ valor    L/R passo    X reverter byte    A revisar    B voltar"
          : ["review", "slotReview"].includes(s.page)
            ? "↑ ↓ percorrer    Y criar backup e gravar    B editar"
            : s.page === "fields"
              ? "↑ ↓ navegar    L/R página    A editar ou revisar    B voltar"
              : "↑ ↓ navegar    A selecionar    B voltar"}
      </Label>
    </>
  );
}
home();
render(<App />, screen);


