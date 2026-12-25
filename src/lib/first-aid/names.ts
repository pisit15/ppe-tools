/** Thai names as people type them: what makes two spellings the same name, and what is one letter off. Pure functions. */

/**
 * Different keystrokes that look the same on screen read as one: "เ" twice for "แ" ("ยาเเก้เเพ้"), "ํ" + "า" for "ำ",
 * and a tone mark typed before the vowel it sits on.
 */
export const foldThai = (s: string) => s.replace(/เเ/g, 'แ').replace(/\u0E4D([\u0E48-\u0E4B]?)\u0E32/g, '$1\u0E33').replace(/\u0E33([\u0E48-\u0E4B])/g, '$1\u0E33').replace(/([\u0E48-\u0E4C])([\u0E31\u0E34-\u0E3A])/g, '$2$1');

const TITLE = /^(?:(?:นางสาว|นาย|นาง|น\.\s?ส\.|(?:mrs|mr|ms|miss)[.\s])\s*|คุณ\s+)(?=[ก-ฮเ-ไa-z0-9])/i;
/** A name for showing: one space between words, no title in front. */
export const bareName = (name: string) => foldThai(name.normalize('NFC').replace(/[\u200B-\u200D\uFEFF]/g, '')).replace(/\s+/g, ' ').trim().replace(TITLE, '');
/** A name reduced to what tells one person from another: no title, no spaces, one letter case. */
export const foldName = (name: string) => bareName(name).replace(/\s+/g, '').replace(/^คุณ(?=[ก-ฮเ-ไ])/, '').toLocaleLowerCase();

/** One letter typed wrongly, left out or added. */
export function offByOne(a: string, b: string) {
  if (a === b || Math.abs(a.length - b.length) > 1) return false;
  const short = Math.min(a.length, b.length); let head = 0; let tail = 0;
  while (head < short && a[head] === b[head]) head += 1;
  while (tail < short - head && a[a.length - 1 - tail] === b[b.length - 1 - tail]) tail += 1;
  return head + tail >= Math.max(a.length, b.length) - 1;
}
/** The same for whole names. Short ones are skipped: there one letter is another person. */
export const oneLetterApart = (a: string, b: string) => Math.min(a.length, b.length) >= 6 && offByOne(a, b);
