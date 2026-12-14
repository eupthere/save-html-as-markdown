const UNSAFE_CHARS = /[<>:"/\\|?*\x00-\x1f]/g;
// Non-global twin of UNSAFE_CHARS: .test() on a /g regex carries lastIndex
// state between calls, so validation needs its own stateless pattern.
const HAS_UNSAFE_CHARS = /[<>:"/\\|?*\x00-\x1f]/;
const TRAILING_DOTS_SPACES = /[. ]+$/;
const MAX_LENGTH = 200;

export function sanitizeFilename(title: string): string {
  let name = title.trim();

  if (!name) {
    return 'untitled';
  }

  name = name.replace(UNSAFE_CHARS, '-');
  name = name.replace(TRAILING_DOTS_SPACES, '');
  name = name.replace(/-{2,}/g, '-');

  if (name.length > MAX_LENGTH) {
    name = name.slice(0, MAX_LENGTH).replace(/-$/, '');
  }

  return name || 'untitled';
}

/**
 * Returns an error message when `name` cannot be used as a file or folder
 * name (surrounding whitespace is ignored), or null when it is valid.
 */
export function filenameError(name: string): string | null {
  const trimmed = name.trim();
  if (!trimmed) return 'Name is required.';
  if (HAS_UNSAFE_CHARS.test(trimmed)) {
    return 'Name cannot contain < > : " / \\ | ? * or control characters.';
  }
  if (TRAILING_DOTS_SPACES.test(trimmed)) {
    return 'Name cannot end with a period or space.';
  }
  if (trimmed.length > MAX_LENGTH) {
    return `Name must be at most ${MAX_LENGTH} characters.`;
  }
  return null;
}
