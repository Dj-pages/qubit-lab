export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className = "",
  text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) {
    node.className = className;
  }
  if (text !== undefined) {
    node.textContent = text;
  }
  return node;
}

export function button(
  label: string,
  className = "button",
): HTMLButtonElement {
  const node = el("button", className, label);
  node.type = "button";
  return node;
}

export function clearChildren(node: Element): void {
  while (node.firstChild) {
    node.removeChild(node.firstChild);
  }
}

export function formatInteger(value: number): string {
  return value.toLocaleString("en-US");
}

export function setHidden(node: HTMLElement, hidden: boolean): void {
  node.hidden = hidden;
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}
