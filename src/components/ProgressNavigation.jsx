import { useId, useState } from "react";
import { useApp } from "../state/AppContext.jsx";
import { progressNavigation } from "../data/progress-navigation.js";
import Icon from "./Icon.jsx";

export default function ProgressNavigation({ room, onNavigate }) {
  const { state } = useApp();
  const [hint, setHint] = useState(null);
  const hintId = useId();
  return (
    <div className="room-progress-navigation">
      <ol
        className={`stage-line interactive-stage-line${room.type === "mentorship" ? " mentor-stage-line" : ""}`}
        aria-label="Collaboration progress"
      >
        {progressNavigation(room).map((step, index) => (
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
              <span className="visually-hidden">
                {step.done
                  ? ", completed"
                  : step.current
                    ? ", current stage"
                    : ", upcoming"}
              </span>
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
