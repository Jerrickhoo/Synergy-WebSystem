import { useId, useState } from "react";
import { useApp } from "../state/AppContext.jsx";
import { progressNavigation } from "../data/progress-navigation.js";
import Icon from "./Icon.jsx";

export default function ProgressNavigation({ room, onNavigate }) {
  const { state } = useApp();
  const [hint, setHint] = useState(null);
  const hintId = useId();
  const steps = progressNavigation(room);
  const current = steps.find((step) => step.current);
  const upcoming = steps
    .slice(steps.findIndex((step) => step.current) + 1)
    .find((step) => !step.done);
  return (
    <div className="room-progress-navigation">
      <p className="room-stage-summary">
        <strong>
          {room.status === "cancelled"
            ? "Room closed"
            : steps.every((step) => step.done)
              ? "All stages complete"
              : `Current stage: ${current?.label || "Collaboration"}`}
        </strong>
        {room.status !== "cancelled" && upcoming && (
          <span>
            Next stage: {upcoming.label}.{" "}
            {upcoming.available
              ? "Select the stage to view it."
              : upcoming.reason}
          </span>
        )}
      </p>
      <ol
        className={`stage-line interactive-stage-line${room.type === "mentorship" ? " mentor-stage-line" : ""}`}
        aria-label="Collaboration progress"
      >
        {steps.map((step, index) => (
          <li
            key={index}
            className={`stage${step.done ? " done" : ""}${step.current ? " current" : ""}`}
            aria-current={step.current ? "step" : undefined}
          >
            <button
              type="button"
              className="stage-navigation-button"
              disabled={state.busy}
              aria-disabled={!step.available || state.busy}
              aria-describedby={!step.available && hint ? hintId : undefined}
              title={step.available ? `Open ${step.label}` : step.reason}
              onClick={() => {
                if (!step.available) {
                  setHint({ index, text: step.reason });
                  return;
                }
                setHint(null);
                onNavigate(step);
              }}
            >
              <span className="stage-dot" aria-hidden="true">
                {step.done && <Icon name="check" />}
              </span>
              <span>{step.label}</span>
              {!step.available && <small>Locked</small>}
              {!step.current && (
                <span className="visually-hidden">
                  {step.done ? ", completed" : ", upcoming"}
                </span>
              )}
            </button>
          </li>
        ))}
      </ol>
      {hint && (
        <p className="stage-navigation-hint" role="status" id={hintId}>
          {hint.text}
        </p>
      )}
    </div>
  );
}
