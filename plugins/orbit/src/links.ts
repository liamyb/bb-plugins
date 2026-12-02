/**
 * Links in the chat Orbit opens beside the map: Switchboard's rules, copied.
 *
 * bb's chat, drawn on a plugin's page, sends a thread link to that thread's
 * own view and follows a workspace file link against the page's address
 * (bb only hands the chat a file opener inside a thread view). Switchboard
 * solved both for the chat in its slide, and Orbit's chat has to behave the
 * same way, so these are Switchboard's own functions, copied word for word
 * from `plugins/switchboard/src/slideout.ts`.
 *
 * They're copied, not imported, because bb won't build a plugin that imports
 * from outside its own folder. `links.test.ts` runs both copies over the same
 * inputs whenever Switchboard's source is beside this folder, and fails when
 * they disagree: change a rule there, and copy it here.
 *
 * Pure, so it can be tested without bb.
 */

/**
 * The thread a link in a chat points at, or null for any other link: a path
 * on this origin with `/threads/thr_…` in it, as bb's thread chips have.
 */
export function threadIdFromHref(href: string, origin: string): string | null {
  let url: URL;
  try {
    url = new URL(href, origin);
  } catch {
    return null;
  }
  if (url.origin !== origin) return null;
  const match = /\/threads\/(thr_[a-z0-9]+)(?:\/|$)/.exec(url.pathname);
  return match?.[1] ?? null;
}

/**
 * The thread a row of bb's Threads card opens: the card (`section[aria-label=
 * "Threads"]`, the `Threads()` status card agents put in replies) draws each
 * row as a button titled `Open “<thread title>”`, with no link, so the title is
 * the only thing in the page that names the thread. Null for anything else,
 * such as the row's "Show the whole message" button.
 */
export function cardRowTitle(buttonTitle: string): string | null {
  const match = /^Open “([\s\S]+)”$/.exec(buttonTitle.trim());
  return match?.[1] ?? null;
}

/** The one thread with this title, or null when none or more than one has it. */
export function threadIdForTitle(
  title: string,
  threads: Iterable<{ id: string; displayTitle: string }>,
): string | null {
  const wanted = title.trim();
  let found: string | null = null;
  for (const thread of threads) {
    if (thread.displayTitle.trim() !== wanted) continue;
    if (found !== null && found !== thread.id) return null;
    found = thread.id;
  }
  return found;
}

/**
 * The workspace file a link in the slide's chat points at, as a path relative
 * to the workspace root, or null for anything else. bb's chat opens these
 * itself in a thread's own view, but the plugin ThreadChat only gets a file
 * opener when it sits inside a thread view, so on Switchboard's page a
 * relative link fell through to the browser and resolved against the page's
 * URL. Takes a relative path (`current-projects/notes.md`), an absolute one
 * under the root, or a `file://` URL under the root; query and fragment are
 * dropped. Null for other URLs, in-page anchors, paths outside the root, and
 * folders.
 */
export function workspaceFileFromHref(href: string, rootPath: string | null): string | null {
  const raw = href.trim();
  if (raw.length === 0 || raw.startsWith("#") || raw.startsWith("//")) return null;
  let path: string;
  if (/^[a-z][a-z0-9+.-]*:/i.test(raw)) {
    if (!/^file:/i.test(raw)) return null;
    try {
      path = decodeURIComponent(new URL(raw).pathname);
    } catch {
      return null;
    }
  } else {
    const bare = raw.split(/[?#]/)[0] ?? "";
    try {
      path = decodeURIComponent(bare);
    } catch {
      path = bare;
    }
  }
  if (path.length === 0 || path.endsWith("/")) return null;
  let relative = path;
  if (path.startsWith("/")) {
    const root = (rootPath ?? "").replace(/\/+$/, "");
    if (root.length === 0 || !path.startsWith(`${root}/`)) return null;
    relative = path.slice(root.length + 1);
  }
  const parts: string[] = [];
  for (const part of relative.split("/")) {
    if (part === "" || part === ".") continue;
    if (part === "..") {
      if (parts.length === 0) return null;
      parts.pop();
    } else {
      parts.push(part);
    }
  }
  return parts.length === 0 ? null : parts.join("/");
}

/** The threads you followed links from, oldest first, after following one to `next`. */
export function followTrail(trail: readonly string[], current: string | null, next: string): string[] {
  if (current === null || current === next) return [...trail];
  return [...trail, current];
}
