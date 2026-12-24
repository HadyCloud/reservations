export type ActionState =
  | { status: "idle" }
  | { status: "ok"; message: string; link?: string }
  | { status: "error"; message: string };

/** `link` is shown in a copy box under the message (activation links, etc.). */
export const ok = (message: string, link?: string): ActionState =>
  link ? { status: "ok", message, link } : { status: "ok", message };
export const fail = (message: string): ActionState => ({ status: "error", message });
