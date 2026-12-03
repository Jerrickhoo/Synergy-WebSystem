export default function WaitingForPartner({
  next,
  name = "your collaborator",
}) {
  // A scheduled session or a neutral "nothing needed" state is not a
  // pending response. This is not a typing or online-presence indicator.
  if (
    next.mine ||
    next.done ||
    next.upNext ||
    !/waiting for|waiting on/i.test(next.text || "")
  )
    return null;
  return (
    <div className="partner-waiting">
      <div className="partner-waiting-status">
        <span className="partner-waiting-dots" aria-hidden="true">
          <i />
          <i />
          <i />
        </span>
        <span>Waiting for {name}</span>
      </div>
      <details className="partner-waiting-help">
        <summary>What can I do while I wait?</summary>
        <p>
          You can message your collaborator or continue browsing. This room
          updates when they respond; you don’t need to stay on this page.
        </p>
      </details>
    </div>
  );
}
