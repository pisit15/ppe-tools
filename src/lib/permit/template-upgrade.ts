import type { PermitData } from "./types";

// Called with server-loaded data, not the browser's audit payload. The complete
// prior document remains recoverable without recursively copying audit events.
export function templateReplacementSnapshot(previous: PermitData, next: PermitData) {
  const replaced = previous.forms.some(before => !next.forms.some(after =>
    after.template.code === before.template.code && after.template.id === before.template.id,
  ));
  if (!replaced) return undefined;
  const { events, ...document } = structuredClone(previous);
  void events;
  return document;
}
