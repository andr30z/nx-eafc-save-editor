import React from "react";
import { Text } from "react-tela";

export function Label({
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
