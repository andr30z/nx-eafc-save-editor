import React from "react";
import { Rect } from "react-tela";
import { Label } from "./Label.tsx";
import { hex, addressSteps, type EditorState } from "../editorState.ts";

export function ByteEditor({ bytes, edits, offset, step }: Pick<EditorState, "bytes" | "edits" | "offset" | "step">) {
  const rowStart = Math.floor(offset / 8) * 8;
  return (
    <>
      <Label y={225}>Address 0x</Label>
      <Label x={245} y={225}>
        {hex(offset, 8)}
      </Label>
      {Array.from(bytes.subarray(rowStart, rowStart + 8), (originalByte, column) => {
        const address = rowStart + column,
          active = address === offset;
        return (
          <React.Fragment key={column}>
            <Rect
              x={54 + column * 144}
              y={292}
              width={128}
              height={84}
              fill={active ? "#83edb9" : "#23383d"}
            />
            <Label
              x={85 + column * 144}
              y={311}
              size={38}
              color={active ? "#10221e" : "#edf4f2"}
            >
              {hex(edits.get(address) ?? originalByte)}
            </Label>
          </React.Fragment>
        );
      })}
      <Label y={420}>
        {"Original   " +
          hex(bytes[offset]) +
          "     ·     Step   " +
          addressSteps[step] +
          " byte(s)     ·     Changes   " +
          edits.size}
      </Label>
    </>
  );
}
