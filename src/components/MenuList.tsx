import React from "react";
import { Rect } from "react-tela";
import { Label } from "./Label.tsx";
import type { MenuItem } from "../editorState.ts";

export function MenuList({ items, selectedIndex }: { items: MenuItem[]; selectedIndex: number }) {
  const start = Math.floor(selectedIndex / 6) * 6;
  return (
    <>
      {items.slice(start, start + 6).map((item, row) => (
          <React.Fragment key={row}>
            <Rect
              x={54}
              y={203 + 57 * row}
              width={1172}
              height={50}
              fill={selectedIndex === start + row ? "#83edb9" : "#21343a"}
            />
            <Label
              x={75}
              y={212 + 57 * row}
              color={selectedIndex === start + row ? "#10221e" : "#edf4f2"}
            >
              {item.label}
            </Label>
          </React.Fragment>
        ))}
    </>
  );
}
