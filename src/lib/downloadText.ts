export function downloadText(filename: string, content: string, type = "text/plain"): void {
  const url = URL.createObjectURL(new Blob([content], { type: `${type};charset=utf-8` }));
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  // Some browsers start reading the blob only after this handler returns.
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
