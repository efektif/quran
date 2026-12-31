/** "Chrome di Android": enough to recognise a device in the list. */
export function defaultDeviceName(): string {
  const agent = navigator.userAgent;
  const pick = (names: readonly (readonly [RegExp, string])[], fallback: string) =>
    names.find(([pattern]) => pattern.test(agent))?.[1] ?? fallback;
  const browser = pick(
    [
      [/Edg/, "Edge"],
      [/Firefox|FxiOS/, "Firefox"],
      [/Chrome|CriOS/, "Chrome"],
      [/Safari/, "Safari"],
    ],
    "Browser",
  );
  const system = pick(
    [
      [/iPhone/, "iPhone"],
      [/iPad/, "iPad"],
      [/Android/, "Android"],
      [/Windows/, "Windows"],
      [/Mac/, "Mac"],
      [/Linux/, "Linux"],
    ],
    "perangkat ini",
  );
  return `${browser} di ${system}`;
}
