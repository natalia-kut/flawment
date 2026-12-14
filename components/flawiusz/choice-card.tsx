"use client";

import { useId, useState } from "react";
import type { ChoiceQuestion } from "@/lib/flawiusz/tools/tool-list";

/** A question from Flawiusz with answers to click; several to tick when it allows more than one. */
export function ChoiceCard({ choice, disabled, onAnswer }: {
  choice: ChoiceQuestion;
  disabled: boolean;
  onAnswer: (answer: string) => void;
}) {
  const [picked, setPicked] = useState<string[]>([]);
  const titleId = useId();
  const toggle = (option: string) =>
    setPicked((current) => current.includes(option) ? current.filter((item) => item !== option) : [...current, option]);

  return <fieldset className="flawiusz-choice" aria-labelledby={titleId} disabled={disabled}>
    <p id={titleId} className="flawiusz-choice-question">{choice.question}</p>
    {choice.multiple ? <>
      <div className="flawiusz-choice-options">
        {choice.options.map((option) => (
          <label key={option} className="flawiusz-choice-option">
            <input type="checkbox" checked={picked.includes(option)} onChange={() => toggle(option)} />
            <span>{option}</span>
          </label>
        ))}
      </div>
      <button type="button" className="primary-button" disabled={picked.length === 0}
        onClick={() => onAnswer(choice.options.filter((option) => picked.includes(option)).join(", "))}>
        Confirm{picked.length ? ` (${picked.length})` : ""}
      </button>
    </> : (
      <div className="flawiusz-choice-options">
        {choice.options.map((option) => (
          <button key={option} type="button" className="flawiusz-choice-option" onClick={() => onAnswer(option)}>{option}</button>
        ))}
      </div>
    )}
    <p className="flawiusz-choice-hint">Or type a different answer below.</p>
  </fieldset>;
}
