/**
 * GRAPHICS PART B (V2.9.44), the model: the counter's numbers, chart rows,
 * a caption poured into the new pieces, the picture and build-time fields,
 * and the export sampling the whole count / growth / draw.
 *   node backend/test_graphics_b.js
 */
import {
  parseCounterValue, formatCounterValue, parseChartData, graphicFromCaption,
  normalizeGraphicLayer, createGraphicLayer, graphicLayerPictureAssets, graphicLayerMotionSpans
} from '../shared/graphicLayer.js';

let failures = 0;
const check = (ok, label) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}`); if (!ok) failures += 1; };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

check(same(parseCounterValue('10,000'), { value: 10000, decimals: 0, grouping: ',' }), 'a number with commas keeps its commas');
check(same(parseCounterValue('4.5'), { value: 4.5, decimals: 1, grouping: '' }), 'a decimal keeps its decimals');
check(parseCounterValue('ten') === null && parseCounterValue('') === null && parseCounterValue('1.2.3') === null, 'words are not a number');
check(formatCounterValue(7559.4, { decimals: 0, grouping: ',' }) === '7,559', 'counting shows the typed style (7,559)');
check(formatCounterValue(2.25, { decimals: 1, grouping: '' }) === '2.3' || formatCounterValue(2.25, { decimals: 1, grouping: '' }) === '2.2', 'one decimal while counting');
check(same(parseChartData('Jan 12, Feb 19.5\nMar 27%, nothing'), [{ label: 'Jan', value: 12 }, { label: 'Feb', value: 19.5 }, { label: 'Mar', value: 27 }]), 'chart rows: name then number, commas or new lines; no number is skipped');
check(parseChartData(Array.from({ length: 12 }, (_, i) => `D${i} ${i}`).join(',')).length === 8, 'at most eight rows');

const counter = graphicFromCaption({ kind: 'counter', words: ['We', 'made', '$5,000', 'today'], start: 1, end: 3 });
check(counter.content.prefix === '$' && counter.content.value === '5,000' && counter.content.label === 'We made today', 'a caption to a counter: its number counts, the rest is the label');
check(graphicFromCaption({ kind: 'barchart', words: ['Sales', 'up'], start: 0, end: 2 }).content.title === 'Sales up', 'a caption to a chart becomes its title');
check(graphicFromCaption({ kind: 'logooutro', words: ['BHYND'], start: 0, end: 2 }).content.name === 'BHYND', 'a caption to a logo outro becomes its name');

const pic = { assetId: 'img-1', naturalWidth: 400, naturalHeight: 300 };
check(same(normalizeGraphicLayer({ kind: 'photocard', picture: pic }).picture, pic), 'the photo card keeps its picture');
check(!('picture' in normalizeGraphicLayer({ kind: 'tag', picture: pic })), 'a piece without a picture slot drops one');
check(!('picture' in normalizeGraphicLayer({ kind: 'logooutro', picture: null })), 'the logo outro without a logo has none (first letter)');
check(normalizeGraphicLayer({ kind: 'counter' }).buildFor === 1.6 && normalizeGraphicLayer({ kind: 'barchart', buildFor: 99 }).buildFor === 10, 'build time: template default, held to 10 s');
check(!('buildFor' in normalizeGraphicLayer({ kind: 'highlight', buildFor: 3 })), 'only counters and charts have a build time');
check(same(graphicLayerPictureAssets([
  normalizeGraphicLayer({ kind: 'photocard', picture: pic }),
  normalizeGraphicLayer({ kind: 'logooutro', picture: pic }),
  normalizeGraphicLayer({ kind: 'logooutro', picture: { ...pic, assetId: 'off' }, enabled: false })
]), [{ assetId: 'img-1' }]), 'every picture the graphics show, once, enabled ones only');

const bars = createGraphicLayer({ kind: 'barchart', start: 2, duration: 6, buildFor: 3 });
const spanEnd = Math.max(...graphicLayerMotionSpans(bars).map((s) => s.end));
check(spanEnd >= 2 + bars.animIn * 0.5 + 3, 'the export samples the bars until they finish growing');

console.log(failures ? `\n${failures} failed` : '\nAll graphics part B checks passed.');
process.exit(failures ? 1 : 0);
