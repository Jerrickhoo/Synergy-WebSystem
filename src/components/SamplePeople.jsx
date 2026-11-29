import { useEffect, useState } from "react";
import { useApp } from "../state/AppContext.jsx";
import SelectField from "./SelectField.jsx";

const nouns = {
  founder: ["startup", "startups"],
  mentor: ["mentor", "mentors"],
};
const noun = (role, count) => nouns[role][count === 1 ? 0 : 1];

// Adds people from the public DummyJSON users API (POST /api/sample-accounts,
// see server/sample-accounts.js) so Matches has someone to try. They're
// private to this account: nobody else sees them, they can't sign in, and
// they accept requests through Simulate acceptance.
export default function SamplePeople() {
  const { state, integrationRequest, notify, refreshWorkspace } = useApp();
  const mentor = state.role === "mentor";
  const [role, setRole] = useState("founder");
  const [count, setCount] = useState("3");
  const [mine, setMine] = useState(null);
  const [limit, setLimit] = useState(20);
  const [working, setWorking] = useState("");
  useEffect(() => {
    let stopped = false;
    integrationRequest("sample-accounts")
      .then((result) => {
        if (stopped) return;
        setMine(result.accounts.filter((account) => account.private));
        if (result.limit) setLimit(result.limit);
      })
      .catch(() => {
        if (!stopped) setMine([]);
      });
    return () => {
      stopped = true;
    };
  }, []);
  // Mentors' Matches list startups only.
  const importRole = mentor ? "founder" : role;
  const full = (mine?.length || 0) >= limit;
  async function add(event) {
    event.preventDefault();
    if (working) return;
    setWorking("add");
    try {
      const { accounts } = await integrationRequest("sample-accounts", {
        role: importRole,
        count: Number(count),
        visibility: "private",
      });
      setMine((current) => [...accounts, ...(current || [])]);
      refreshWorkspace();
      notify(
        `Added ${accounts.length} ${noun(importRole, accounts.length)} from DummyJSON to your Matches.`,
      );
    } catch {
      // integrationRequest has already shown what went wrong.
    } finally {
      setWorking("");
    }
  }
  async function removeAll() {
    if (working || !mine?.length) return;
    setWorking("remove");
    let removed = 0;
    try {
      for (const account of mine) {
        await integrationRequest(
          `sample-accounts/${account.id}`,
          undefined,
          "DELETE",
        );
        removed++;
      }
    } catch {
      // Shown already; the ones removed so far stay removed.
    } finally {
      setMine((current) => current.slice(removed));
      setWorking("");
      if (removed) {
        refreshWorkspace();
        notify(
          `Removed ${removed} sample ${removed === 1 ? "person" : "people"}.`,
        );
      }
    }
  }
  return (
    <section className="sample-people" aria-labelledby="sample-people-title">
      <h2 id="sample-people-title">
        Add sample {mentor ? "startups" : "people"} from DummyJSON
      </h2>
      <p>
        Bring in realistic {mentor ? "startups" : "startups and mentors"} from
        the public DummyJSON API to try Matches with. Only you see them, and
        they accept requests through Simulate acceptance.
      </p>
      <form className="sample-people-form" onSubmit={add} noValidate>
        {!mentor && (
          <SelectField
            id="sample-people-role"
            label="Who"
            value={role}
            onChange={(event) => setRole(event.target.value)}
            options={[
              { value: "founder", label: "Startups" },
              { value: "mentor", label: "Mentors" },
            ]}
          />
        )}
        <SelectField
          id="sample-people-count"
          label="How many"
          value={count}
          onChange={(event) => setCount(event.target.value)}
          options={["1", "2", "3", "4", "5"].map((value) => ({
            value,
            label: value,
          }))}
        />
        <button
          className="btn"
          disabled={Boolean(working) || state.busy || full}
          aria-busy={working === "add"}
        >
          {working === "add" && <span className="spinner" aria-hidden="true" />}
          Add from DummyJSON
        </button>
      </form>
      {mine?.length > 0 && (
        <p className="sample-people-count">
          {full
            ? `You've added the most sample people you can (${limit}).`
            : `You've added ${mine.length} of ${limit}.`}{" "}
          <button
            type="button"
            className="link-btn"
            onClick={removeAll}
            disabled={Boolean(working) || state.busy}
            aria-busy={working === "remove"}
          >
            {working === "remove" && (
              <span className="spinner" aria-hidden="true" />
            )}
            Remove them
          </button>
        </p>
      )}
    </section>
  );
}
