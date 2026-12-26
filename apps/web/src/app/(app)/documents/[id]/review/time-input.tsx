"use client";

import { useEffect, useState } from "react";
import { formatTime, parseTime } from "@pointage/shared";
import { cn } from "@/lib/utils";

/** Heure saisie librement (8h30, 830, 08:30), normalisée en quittant le champ. */
export function TimeInput({
  value,
  onCommit,
  inputRef,
  ...rest
}: {
  value: number | null;
  onCommit: (v: number | null) => void;
  inputRef?: (el: HTMLInputElement | null) => void;
} & Omit<React.InputHTMLAttributes<HTMLInputElement>, "value" | "onBlur">) {
  const [text, setText] = useState(formatTime(value));
  const [bad, setBad] = useState(false);
  useEffect(() => setText(formatTime(value)), [value]);

  return (
    <input
      ref={inputRef}
      inputMode="numeric"
      placeholder="hh:mm"
      aria-invalid={bad || undefined}
      {...rest}
      className={cn(rest.className, bad && "border-red-500 bg-red-50")}
      value={text}
      onChange={(e) => setText(e.target.value)}
      onBlur={() => {
        if (text.trim() === "") {
          setBad(false);
          return onCommit(null);
        }
        const v = parseTime(text);
        setBad(v == null);
        if (v != null) {
          setText(formatTime(v));
          onCommit(v);
        }
      }}
    />
  );
}
