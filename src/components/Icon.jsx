/**
 * An app icon in React (V2.9.13) — the same Lucide icons src/js/icons.js
 * gives the plain-JavaScript parts. Decoration only (aria-hidden): the label
 * beside it, or the button's accessible name, says what it is.
 */
import { createElement } from 'react';
import { iconNode } from '../js/icons.js';

const toReactProps = (a) => Object.fromEntries(Object.entries(a).map(([k, v]) => [k.replace(/-([a-z])/g, (_, c) => c.toUpperCase()), v]));

export function Icon({ name, size = 16, strokeWidth = 2, className = '' }) {
  const node = iconNode(name);
  if (!node) return null;
  const [, base, children = []] = node;
  return createElement(
    'svg',
    { ...toReactProps(base), width: size, height: size, strokeWidth, className, 'aria-hidden': true, focusable: 'false' },
    children.map(([tag, a], i) => createElement(tag, { key: i, ...toReactProps(a) }))
  );
}
