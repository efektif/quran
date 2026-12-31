/** Native backdrop clicks target the dialog, as can clicks on its border. */
export function onDialogBackdropClick(dialog: HTMLDialogElement, dismiss: () => void) {
  const onClick = (event: MouseEvent) => {
    if (event.target !== dialog) return;
    const { left, right, top, bottom } = dialog.getBoundingClientRect();
    if (
      event.clientX < left ||
      event.clientX > right ||
      event.clientY < top ||
      event.clientY > bottom
    ) {
      dismiss();
    }
  };
  dialog.addEventListener("click", onClick);
  return () => dialog.removeEventListener("click", onClick);
}
