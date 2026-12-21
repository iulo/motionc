// This component can run on its own. It owns the count and the button.
export function mountCart(root) {
  const bagIcon = root.querySelector("[data-icon]");
  const quantity = root.querySelector("[data-count]");
  const notice = root.querySelector("[data-notice]");
  const unit = root.querySelector("[data-unit]");
  const button = root.querySelector("[data-add]");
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
