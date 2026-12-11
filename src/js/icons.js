/**
 * THE APP'S ICONS (V2.9.13) — one place for them, from the Lucide set (the
 * `lucide` package), so no button carries a text glyph (★ ♪ ◆) standing in
 * for an icon. Plain JavaScript (the timeline, the transcript) takes an SVG
 * string from iconSvg; React takes the same icon through components/Icon.jsx.
 * An icon is decoration: the word beside it, or the button's accessible name,
 * carries the meaning.
 */
import { Star, Music, CaseSensitive, Eye, EyeOff, Diamond, DiamondPlus, DiamondMinus, Play, Check, Share, Download, CircleAlert, Square, ArrowUp, ArrowDown, ChevronUp, ChevronDown, X, StepBack, StepForward, ChevronLeft, ChevronRight, Plus, CopyPlus, ClipboardCopy, ClipboardPaste, Images, Image, Film, Upload, ArrowLeftRight, PanelLeftClose, PanelLeftOpen, Pause, Trash2, LoaderCircle, EllipsisVertical, Circle, Hexagon, Minus, Type, Video, Group, Route, PenLine, Layers, Shapes, Spline, Braces, CodeXml, BookOpen, RotateCcw } from 'lucide';

export const ICONS = {
  keyword: Star,
  sound: Music,
  case: CaseSensitive,
  show: Eye,
  hide: EyeOff,
  keyframe: Diamond,
  'keyframe-add': DiamondPlus,
  'keyframe-remove': DiamondMinus,
  play: Play,
  check: Check,
  share: Share,
  download: Download,
  alert: CircleAlert,
  stop: Square,
  'arrow-up': ArrowUp,
  'arrow-down': ArrowDown,
  'chevron-up': ChevronUp,
  'chevron-down': ChevronDown,
  close: X,
  'beat-back': StepBack,
  'beat-next': StepForward,
  'chevron-left': ChevronLeft,
  'chevron-right': ChevronRight,
  plus: Plus,
  duplicate: CopyPlus,
  'copy-edits': ClipboardCopy,
  'paste-edits': ClipboardPaste,
  media: Images,
  picture: Image,
  film: Film,
  upload: Upload,
  swap: ArrowLeftRight,
  'panel-close': PanelLeftClose,
  'panel-open': PanelLeftOpen,
  pause: Pause,
  trash: Trash2,
  loading: LoaderCircle,
  // Motion Studio (Stage 3): the parts of a scene and their tools.
  more: EllipsisVertical,
  circle: Circle,
  square: Square,
  star: Star,
  hexagon: Hexagon,
  line: Minus,
  text: Type,
  video: Video,
  group: Group,
  route: Route,
  'draw-path': PenLine,
  layers: Layers,
  shapes: Shapes,
  curve: Spline,
  // Motion code (Motion Studio, Stage 4)
  braces: Braces,
  code: CodeXml,
  book: BookOpen,
  reset: RotateCcw
};

/** An icon's SVG node: ['svg', attrs, children]. */
export const iconNode = (name) => ICONS[name] || null;

const attrs = (o) => Object.entries(o).map(([k, v]) => `${k}="${String(v).replace(/"/g, '&quot;')}"`).join(' ');

/** An icon as SVG markup, sized `size` px, hidden from screen readers. */
export function iconSvg(name, { size = 16, strokeWidth = 2, className = '' } = {}) {
  const node = iconNode(name);
  if (!node) return '';
  const [, base, children = []] = node;
  const own = { ...base, width: size, height: size, 'stroke-width': strokeWidth, 'aria-hidden': 'true', focusable: 'false', ...(className ? { class: className } : {}) };
  const inner = children.map(([tag, a]) => `<${tag} ${attrs(a)}/>`).join('');
  return `<svg ${attrs(own)}>${inner}</svg>`;
}
