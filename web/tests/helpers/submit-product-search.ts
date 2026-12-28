export function submitProductSearch(root: ParentNode) {
  const input = root.querySelector<HTMLInputElement>('.product-select input[type="search"]');
  if (!input) throw new Error('Expected product search field');
  input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
}
