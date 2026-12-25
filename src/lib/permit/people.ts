// Many people have two accounts under one name: the company account from eashe.org and a personal one for EA SHE Tools.
// Which one they are signed in with depends on the password they type, so lists have to say which account is meant,
// and rules about "somebody else" have to look at the person, not at the account.
import { foldName } from "../first-aid/names";

export type Person = { key: string; name: string };
const isStaff = (p: Person) => !p.key.startsWith("contractor:");
/** The same account, or two staff accounts of one person. Requester accounts carry short names and are never matched by name. */
export function samePerson(a: Person, b: Person) {
  if (a.key === b.key) return true;
  const name = foldName(a.name);
  return isStaff(a) && isStaff(b) && name !== "" && name === foldName(b.name);
}
/** Which kind of account it is, in the words people use for it. */
export const accountLabel = (key: string) => (key.startsWith("tools_users:") ? "บัญชี EA SHE Tools" : key.startsWith("admin_accounts:") ? "บัญชีผู้ดูแลส่วนกลาง" : "บัญชี eashe.org");
/** One label per account; the kind of account is added only where two of them would read the same. */
export function labelPeople<T extends Person>(people: T[]): (T & { label: string })[] {
  return people.map(p => ({ ...p, label: people.some(o => o.key !== p.key && samePerson(o, p)) ? `${p.name} (${accountLabel(p.key)})` : p.name }));
}
