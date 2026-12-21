// This component can run on its own. It owns the count and the button.
export function mountCart(root: HTMLElement) {
  const bagIcon = root.querySelector<HTMLElement>("[data-icon]")!;
  const quantity = root.querySelector<HTMLElement>("[data-count]")!;
  const notice = root.querySelector<HTMLElement>("[data-notice]")!;
  const unit = root.querySelector<HTMLElement>("[data-unit]")!;
  const button = root.querySelector<HTMLElement>("[data-add]")!;
  let count = 0;
  function add() {
    quantity.textContent = String(++count);
    unit.textContent = count === 1 ? "item" : "items";
    root.dispatchEvent(new Event("added"));
  }
  button.addEventListener("click", add);
  return {
    root,
    bagIcon,
    quantity,
    notice,
    destroy() {
      button.removeEventListener("click", add);
    },
  };
}
