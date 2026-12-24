/**
 * THE STAR on a card (V2.9.59, src/store/favouritesStore.js): one button,
 * placed by its card in a corner of the card's picture. Starred, it is filled
 * gold; not starred, a white outline. It sits on a circle that is dark in
 * every colour mode (so the gold and white are fixed on purpose: the accent
 * colour is near black in light mode), inside a 44px touch area.
 */
import { Icon } from './Icon.jsx';
import { useFavourites, useIsFavourite } from '../store/favouritesStore.js';

export function FavouriteStar({ kind, id, name, className = 'absolute top-0 right-0' }) {
  const on = useIsFavourite(kind, id);
  const toggle = useFavourites((s) => s.toggle);
  return (
    <button
      type="button" aria-pressed={on} data-favourite={`${kind}:${id}`}
      aria-label={on ? `Remove ${name} from favourites` : `Add ${name} to favourites`}
      title={on ? 'Remove from favourites' : 'Add to favourites'}
      onClick={(e) => { e.stopPropagation(); e.preventDefault(); toggle(kind, id); }}
      onKeyDown={(e) => e.stopPropagation()}
      className={`${className} group/star w-11 h-11 grid place-items-center border-0 bg-transparent p-0 cursor-pointer rounded-full
        focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--accent-color)] forced-colors:border forced-colors:border-[ButtonText]`}
    >
      <span className={`w-7 h-7 grid place-items-center rounded-full bg-black/60 group-hover/star:bg-black/80 ${on ? 'text-[#FFC83D]' : 'text-white'}`}>
        <Icon name="star" size={15} className={on ? 'fill-current' : ''} />
      </span>
    </button>
  );
}

/**
 * The Favourites row at the top of a panel: its title and the starred cards,
 * shown only when there are some. `children` are the cards, drawn by the panel
 * the same way as in their own group.
 */
export function FavouritesRow({ id, count, children, columns = 'grid-cols-2' }) {
  if (!count) return null;
  return (
    <div className="flex flex-col gap-2" id={id}>
      <span className="text-[12px] font-semibold text-[var(--text-secondary)] flex items-center gap-1.5">
        <Icon name="star" size={13} className="fill-current text-[var(--accent-color)]" />Favourites
      </span>
      <div className={`grid ${columns} gap-2`}>{children}</div>
    </div>
  );
}
