import { Fragment } from "react";
import Highlight from "./Highlight.jsx";
// `highlight`: words a Matches search found, marked in the tags.
export default function Tags({ values, color = "", highlight }) {
  return (
    <div className="tags">
      {values
        .map((value) => String(value || "").trim())
        .filter(Boolean)
        .map((tag, itemIndex) => (
          <Fragment key={itemIndex}>
            <span className={"tag " + color}>
              <Highlight text={tag} words={highlight} />
            </span>
          </Fragment>
        ))}
    </div>
  );
}
