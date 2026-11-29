import { useEffect, useState } from "react";
import { useApp } from "../state/AppContext.jsx";
import SelectField from "./SelectField.jsx";
import { industryOptions, stageLabel } from "../data/profile-presentation.js";
import { stages } from "../state/validation.js";
import { formatDateTime } from "../data/dates.js";

// Moderator tools for the sample accounts served by /api/sample-accounts:
// people imported from DummyJSON, shown in Matches like real accounts.
const fields = {
  founder: [
    ["startupName", "Startup name"],
    ["bio", "Description", "textarea", 600],
    ["offer", "What the startup offers"],
    ["need", "What the startup needs"],
    ["industry", "Industry", "industry"],
    ["stage", "Stage", "stage"],
    ["teamSize", "Team size", "number"],
  ],
  mentor: [
    ["bio", "About", "textarea", 600],
    ["offer", "What they offer"],
    ["expertise", "Expertise areas"],
    ["startups", "Startups they want to help"],
    ["availability", "Availability"],
    ["pastExperience", "Past experience", "textarea", 2000],
  ],
};
const roleNames = { founder: "Startups", mentor: "Mentors" };
export const displayName = (account) =>
  account.role === "founder" ? account.profile.startupName : account.name;
const summary = (account) =>
  account.role === "founder"
    ? [
        account.profile.industry,
        stageLabel(account.profile.stage),
        `${account.profile.teamSize} people`,
      ].join(" · ")
    : account.profile.expertise;

function SkeletonRows() {
  return (
    <ul className="sample-list" aria-hidden="true">
      {[0, 1, 2].map((key) => (
        <li key={key} className="sample-row">
          <span className="skeleton sample-skeleton-title" />
          <span className="skeleton sample-skeleton-line" />
        </li>
      ))}
    </ul>
  );
}

function Field({ id, name, label, kind, limit, value, error }) {
  const errorId = error ? `${id}-error` : undefined;
  const shared = {
    id,
    name,
    defaultValue: value,
    "aria-invalid": error ? true : undefined,
    "aria-describedby": errorId,
  };
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      {kind === "textarea" ? (
        <textarea {...shared} rows={3} maxLength={limit} />
      ) : kind === "industry" || kind === "stage" ? (
        <SelectField
          id={id}
          name={name}
          defaultValue={value}
          aria-invalid={error ? true : undefined}
          aria-describedby={errorId}
        >
          {(kind === "industry" ? industryOptions : stages).map((option) => (
            <option key={option} value={option}>
              {kind === "stage" ? stageLabel(option) : option}
            </option>
          ))}
        </SelectField>
      ) : (
        <input
          {...shared}
          type={kind === "number" ? "number" : "text"}
          min={kind === "number" ? 1 : undefined}
          maxLength={kind === "number" ? undefined : 200}
        />
      )}
      {error && (
        <p className="field-error" id={errorId}>
          {error}
        </p>
      )}
    </div>
  );
}

function EditForm({ account, working, onSave, onCancel }) {
  const [errors, setErrors] = useState({});
  const prefix = `sample-${account.id}`;
  async function submit(event) {
    event.preventDefault();
    const values = Object.fromEntries(new FormData(event.currentTarget));
    setErrors((await onSave(account, values)) || {});
  }
  return (
    <form className="sample-edit" onSubmit={submit} noValidate>
      <Field
        id={`${prefix}-name`}
        name="name"
        label={account.role === "founder" ? "Founder's name" : "Name"}
        value={account.name}
        error={errors.name}
      />
      {fields[account.role].map(([key, label, kind, limit]) => (
        <Field
          key={key}
          id={`${prefix}-${key}`}
          name={key}
          label={label}
          kind={kind}
          limit={limit}
          value={account.profile[key]}
          error={errors[key]}
        />
      ))}
      <div className="sample-actions">
        <button className="btn primary" disabled={Boolean(working)}>
          {working === `save:${account.id}` && (
            <span className="spinner" aria-hidden="true" />
          )}
          Save changes
        </button>
        <button
          type="button"
          className="btn"
          onClick={onCancel}
          disabled={Boolean(working)}
        >
          Cancel
        </button>
      </div>
    </form>
  );
}

// One sample person with Edit and Delete. Moderation lists them under a role
// heading (h3); Matches lists your own under its section heading (h2).
export function SampleRow({
  account,
  isNew,
  working,
  editing,
  setEditing,
  onSave,
  onDelete,
  headingLevel = 4,
}) {
  const [confirming, setConfirming] = useState(false);
  const name = displayName(account);
  const Heading = `h${headingLevel}`;
  return (
    <li className={`sample-row${isNew ? " is-new" : ""}`}>
      <div className="sample-row-head">
        <div className="sample-row-text">
          <Heading className="sample-row-name">{name}</Heading>
          <p className="muted">
            {summary(account)}
            {account.role === "founder" && ` · led by ${account.name}`}
          </p>
        </div>
        {!editing && !confirming && (
          <div className="sample-actions">
            <button
              type="button"
              className="btn small"
              onClick={() => setEditing(account.id)}
              disabled={Boolean(working)}
              aria-label={`Edit ${name}`}
            >
              Edit
            </button>
            <button
              type="button"
              className="btn small"
              onClick={() => setConfirming(true)}
              disabled={Boolean(working)}
              aria-label={`Delete ${name}`}
            >
              Delete
            </button>
          </div>
        )}
      </div>
      {confirming && (
        <div
          className="sample-confirm"
          role="group"
          aria-label="Confirm delete"
        >
          <p>
            Delete {name}? Their open requests and rooms close. This can't be
            undone.
          </p>
          <div className="sample-actions">
            <button
              type="button"
              className="btn danger"
              onClick={() => onDelete(account)}
              disabled={Boolean(working)}
            >
              {working === `delete:${account.id}` && (
                <span className="spinner" aria-hidden="true" />
              )}
              Delete {name}
            </button>
            <button
              type="button"
              className="btn"
              onClick={() => setConfirming(false)}
              disabled={Boolean(working)}
            >
              Keep
            </button>
          </div>
        </div>
      )}
      {editing && (
        <EditForm
          account={account}
          working={working}
          onSave={onSave}
          onCancel={() => setEditing(null)}
        />
      )}
      {account.updatedAt && !editing && (
        <p className="muted-small">
          Edited {formatDateTime(account.updatedAt)}
        </p>
      )}
    </li>
  );
}

export default function SampleAccounts() {
  const { integrationRequest, notify } = useApp();
  const [accounts, setAccounts] = useState(null);
  const [loadError, setLoadError] = useState("");
  const [working, setWorking] = useState("");
  const [editing, setEditing] = useState(null);
  const [fresh, setFresh] = useState(() => new Set());
  const [role, setRole] = useState("founder");
  const [count, setCount] = useState("3");
  async function load() {
    try {
      setAccounts((await integrationRequest("sample-accounts")).accounts);
      setLoadError("");
    } catch (error) {
      setLoadError(error.message);
    }
  }
  useEffect(() => {
    load();
  }, []);
  // Runs one change; field errors come back to the form that sent it.
  async function run(key, task) {
    if (working) return null;
    setWorking(key);
    try {
      await task();
      return null;
    } catch (error) {
      return error.fields || null;
    } finally {
      setWorking("");
    }
  }
  const add = (event) => {
    event.preventDefault();
    return run("add", async () => {
      const { accounts: added } = await integrationRequest("sample-accounts", {
        role,
        count: Number(count),
      });
      setFresh(new Set(added.map((account) => account.id)));
      setAccounts((current) => [...added, ...(current || [])]);
      notify(
        `Added ${added.length} ${added.length === 1 ? (role === "founder" ? "startup" : "mentor") : roleNames[role].toLowerCase()} from DummyJSON.`,
      );
    });
  };
  const save = (account, values) =>
    run(`save:${account.id}`, async () => {
      const { account: updated } = await integrationRequest(
        `sample-accounts/${account.id}`,
        { values },
        "PUT",
      );
      setAccounts((current) =>
        current.map((item) => (item.id === updated.id ? updated : item)),
      );
      setEditing(null);
      notify(`Saved ${displayName(updated)}.`);
    });
  const remove = (account) =>
    run(`delete:${account.id}`, async () => {
      await integrationRequest(
        `sample-accounts/${account.id}`,
        undefined,
        "DELETE",
      );
      setAccounts((current) =>
        current.filter((item) => item.id !== account.id),
      );
      notify(`Deleted ${displayName(account)}.`);
    });
  const groups = ["founder", "mentor"].map((key) => [
    key,
    (accounts || []).filter((account) => account.role === key),
  ]);
  const counts = groups
    .map(([key, list]) => `${list.length} ${roleNames[key].toLowerCase()}`)
    .join(" and ");
  return (
    <section
      className="card panel section-gap sample-accounts"
      aria-busy={!accounts}
    >
      <h2>Sample accounts</h2>
      <p className="sample-intro">
        {accounts
          ? `${counts} imported from DummyJSON. They show in Matches like real accounts but can't sign in.`
          : "Startups and mentors imported from DummyJSON. They show in Matches like real accounts but can't sign in."}
      </p>
      <form className="sample-add" onSubmit={add}>
        <div className="field">
          <label htmlFor="sample-role">Add</label>
          <SelectField
            id="sample-role"
            name="role"
            value={role}
            onChange={(event) => setRole(event.target.value)}
          >
            <option value="founder">Startups</option>
            <option value="mentor">Mentors</option>
          </SelectField>
        </div>
        <div className="field">
          <label htmlFor="sample-count">How many</label>
          <input
            id="sample-count"
            name="count"
            type="number"
            min={1}
            max={10}
            value={count}
            onChange={(event) => setCount(event.target.value)}
            required
          />
        </div>
        <button className="btn primary" disabled={Boolean(working)}>
          {working === "add" && <span className="spinner" aria-hidden="true" />}
          {working === "add" ? "Adding…" : "Add from DummyJSON"}
        </button>
      </form>
      {loadError && (
        <p className="field-error" role="alert">
          {loadError}{" "}
          <button type="button" className="btn small" onClick={load}>
            Try again
          </button>
        </p>
      )}
      {!accounts && !loadError && <SkeletonRows />}
      {accounts &&
        groups.map(([key, list]) => (
          <div key={key} className="sample-group">
            <h3>{roleNames[key]}</h3>
            {list.length ? (
              <ul className="sample-list">
                {list.map((account) => (
                  <SampleRow
                    key={account.id}
                    account={account}
                    isNew={fresh.has(account.id)}
                    working={working}
                    editing={editing === account.id}
                    setEditing={setEditing}
                    onSave={save}
                    onDelete={remove}
                  />
                ))}
              </ul>
            ) : (
              <p className="muted">
                None yet. Choose {roleNames[key]} above and add some.
              </p>
            )}
          </div>
        ))}
    </section>
  );
}
