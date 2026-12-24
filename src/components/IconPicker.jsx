import { useState } from 'react';
import { KEYWORD_ICON_SET, searchIcons } from '../../shared/motion/keywordIcons.js';
import { KeywordIconGlyph } from './KeywordIconGlyph.jsx';

/**
 * THE ONE ICON PICKER (V2.9.66). A search box over the whole icon library
 * (about 1,500 icons) and, while nothing is typed, the quick-pick set. Used
 * by a caption word's icon, a shape layer's icon, a graphic's icon, a list
 * card's icon and a Motion Studio icon part, so all of them search the same
 * way.
 *
 * @param {string}   value       the chosen icon name ('' for none)
 * @param {Function} onChoose    called with an icon name (or an extra's id)
 * @param {string}   attr        data attribute put on every icon button, e.g. 'data-shape-icon'
 * @param {string}   [searchId]  the search box's id
 * @param {string}   [gridId]    the grid's id
 * @param {Array}    [extras]    buttons before the icons: [{ id, label, content }]
 * @param {boolean}  [searchable=true]
 */
export function IconPicker({ value, onChoose, attr, searchId, gridId, extras = [], searchable = true }) {
  const [query, setQuery] = useState('');
  const typed = searchable && query.trim();
  const found = typed ? searchIcons(query) : [];
  const shown = typed ? found.map((name) => [name, name.replace(/([a-z0-9])([A-Z])/g, '$1 $2')]) : KEYWORD_ICON_SET;
  // A chosen icon that is not among those shown stays visible, selected.
  const chosenHidden = value && !typed && !extras.some((x) => x.id === value) && !KEYWORD_ICON_SET.some(([n]) => n === value);
  const chip = (id, label, content, extra = false) => (
    <button
      key={id} type="button" title={label} {...{ [attr]: id }} aria-pressed={value === id} aria-label={extra ? undefined : label}
      onClick={() => onChoose(id)}
      className={`h-9 rounded-[var(--radius-sm)] border flex items-center justify-center gap-1.5 cursor-pointer text-[12px] font-bold transition-colors
        ${value === id ? 'border-[var(--accent-color)] bg-[var(--bg-card-hover)] text-[var(--text-primary)]' : 'border-[var(--border-color)] bg-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-card-hover)]'}`}
    >{content}</button>
  );
  return (
    <div className="flex flex-col gap-1.5">
      {extras.length > 0 && (
        <div className={`grid gap-1.5 ${extras.length > 1 ? 'grid-cols-2' : 'grid-cols-1'}`}>
          {extras.map((x) => chip(x.id, x.label, x.content, true))}
        </div>
      )}
      {searchable && (
        <input
          type="search" id={searchId} value={query} onChange={(e) => setQuery(e.target.value)}
          placeholder="Search 1,500 icons" aria-label="Search icons"
          className="h-9 px-3 rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-input)] text-[13px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] outline-none focus:border-[var(--border-color-hover)]"
        />
      )}
      {typed && !found.length && <p className="text-[12px] text-[var(--text-secondary)]">No icon called that. Try a simpler word.</p>}
      <div className="grid grid-cols-6 gap-1.5" role="group" aria-label="Icons" id={gridId}>
        {shown.map(([name, label]) => chip(name, label, <KeywordIconGlyph name={name} />))}
        {chosenHidden && chip(value, value.replace(/([a-z0-9])([A-Z])/g, '$1 $2'), <KeywordIconGlyph name={value} />)}
      </div>
    </div>
  );
}
