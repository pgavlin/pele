import { fontWeight, criticalColor, roundedAttrs, classNames } from '../../svg/theme.js';
import { ColorContext } from '../../svg/color-context.js';
import { themeColor } from '../../svg/colors.js';
import type { Config } from '../../preprocess.js';
import { titleLabel } from '../../svg/title.js';
import { esc, escText, labelSvg, num, textStyle, type IconResolver } from '../../svg/builder.js';
import { svgDocument } from '../../svg/root.js';

import { labelLine, layoutLabel, lineMiddle, withHeights, type Label, type Span } from '../../text/label.js';
import { Style, defaultMeasurer, type TextMeasurer } from '../../text/measurer.js';
import { linkUrl, relAttr, safeUrl } from '../../util/url.js';
import type { LinkInfo, RenderOptions, Rendered } from '../../types.js';
import { titleRoom } from '../common/fit-width.js';
import { iconMarkup } from '../../text/icons.js';
import { iconSvg } from '../common/icon.js';
import type { KanbanModel, KanbanNode } from './db.js';

const COLUMN_GAP = 12;
const COLUMN_PAD = 8;
const CARD_PAD = 10;
const CARD_GAP = 8;
const META_GAP = 4;
const ICON_GAP = 6;

// Mermaid names five priorities and gives Medium no color. Matching here ignores case. The high
// ones are marked in the critical color and the low ones in the muted one, the nearer to Medium
// the fainter. They are not series colors, as a theme may put those in any order.
function priorityStyles(colorContext: ColorContext = new ColorContext()) {
  return colorContext.memo('diagrams/kanban/render.ts:PRIORITY', () => (new Map([
  ['very high', `stroke="${criticalColor(colorContext)}"`],
  ['high', `stroke="${criticalColor(colorContext)}" opacity="0.5"`],
  ['low', `stroke="${themeColor('muted', colorContext)}" opacity="0.5"`],
  ['very low', `stroke="${themeColor('muted', colorContext)}"`],
])));
}

// Lays out text for a fixed width. A word too long for a line is broken between characters,
// because a card cannot grow sideways to hold it.
function fitLabel(
  raw: string | undefined,
  markdown: boolean,
  measurer: TextMeasurer,
  size: number,
  max: number,
  base = 0
): Label {
  const label = layoutLabel(raw, markdown, measurer, size, max, base);
  if (label.width <= max) return label;
  const lines: Span[][] = [];
  const widths: number[] = [];
  let widest = 0;
  let line: Span[] = [];
  let width = 0;
  const commit = (): void => {
    lines.push(line);
    widths.push(width);
    widest = Math.max(widest, width);
    line = [];
    width = 0;
  };
  for (let i = 0; i < label.lines.length; i++) {
    if (label.widths[i] <= max) {
      line = label.lines[i];
      width = label.widths[i];
      commit();
      continue;
    }
    for (const span of label.lines[i]) {
      if (span.icon !== undefined || span.math) {
        if (width > 0 && width + span.width > max) commit();
        line.push(span);
        width += span.width;
        continue;
      }
      let text = '';
      let from = width;
      for (const ch of span.text) {
        const w = measurer.width(ch, size, span.style);
        if (width > 0 && width + w > max) {
          if (text) line.push({ text, style: span.style, width: width - from });
          commit();
          text = '';
          from = 0;
        }
        text += ch;
        width += w;
      }
      if (text) line.push({ text, style: span.style, width: width - from });
    }
    commit();
  }
  const fitted = { ...label, lines, widths, width: widest, height: lines.length * label.lineHeight };
  return label.heights ? withHeights(fitted) : fitted;
}

// Writes a label with every line starting at x, or ending there, and the first line's box starting at y.
function textBlock(label: Label, x: number, y: number, attrs: string, icons: IconResolver | undefined, end = false, colorContext: ColorContext = new ColorContext()): string {
  let out = '';
  for (let i = 0; i < label.lines.length; i++) {
    const line = label.lines[i];
    const cy = y + lineMiddle(label, i);
    if (line.length === 1 && line[0].icon === undefined && line[0].math === undefined && (line[0].style & (Style.Sub | Style.Sup | Style.Underline)) === 0) {
      out += `<text${textStyle(attrs, line[0].style, colorContext)} x="${num(x)}" y="${num(cy + label.size * 0.35)}"${end ? ' text-anchor="end"' : ''}>${esc(
        line[0].text
      )}</text>`;
    } else {
      const width = label.widths[i];
      out += labelSvg(labelLine(label, i), x + (end ? -width : width) / 2, cy, attrs, icons, colorContext);
    }
  }
  return out;
}

interface Card {
  item: KanbanNode;
  label: Label;
  ticket: Label;
  assigned: Label;
  // Height of the rows under the text that hold the ticket and the assignee.
  meta: number;
  height: number;
}

const has = (name: string | undefined): boolean => !!name && iconMarkup(name) !== '';

export function renderKanban(model: KanbanModel, config: Config, options: RenderOptions, colorContext: ColorContext = new ColorContext()): Rendered {
  const size = options.fontSize ?? 16;
  const small = Math.round(size * 0.875);
  const line = Math.round(size * 1.5);
  const smallLine = Math.round(small * 1.5);
  const measurer = options.measurer ?? defaultMeasurer(options.fontFamily, options.fontFamilyMono);
  const pad = options.padding ?? 8;
  const icons = options.icons;
  const conf = (config.kanban ?? {}) as Config;
  const sectionWidth = conf.sectionWidth;
  const glyph = small * 1.25;
  // Math can't break across lines, so columns widen to hold the widest expression.
  let mathWidth = 0;
  const holds = (raw: string | undefined, fontSize: number, reserved: number): void => {
    if (!raw || !raw.includes('$$')) return;
    for (const spans of layoutLabel(raw, true, measurer, fontSize, Infinity).lines) {
      for (const span of spans) if (span.math) mathWidth = Math.max(mathWidth, span.math.width + reserved);
    }
  };
  for (const section of model.sections) {
    const count = measurer.width(String(section.items.length), small, 0);
    holds(section.label, size, 2 * COLUMN_PAD + 8 + count + 12 + (has(section.icon) ? glyph + ICON_GAP : 0));
    for (const item of section.items) {
      const reserved = 2 * (COLUMN_PAD + CARD_PAD);
      holds(item.label, small, reserved + (has(item.icon) ? glyph + ICON_GAP : 0));
      holds(item.ticket, small, reserved);
      holds(item.assigned, small, reserved);
    }
  }
  const ownWidth = Math.max(
    typeof sectionWidth === 'number' && sectionWidth > 0 ? Math.min(Math.max(sectionWidth, 80), 2000) : 200,
    Math.ceil(mathWidth)
  );
  // A board wider than the width the host has is folded into rows of columns, which then
  // share the row between them.
  const room = options.maxWidth !== undefined && options.maxWidth > 0 ? options.maxWidth - 2 * pad : Infinity;
  const count = model.sections.length;
  const fits = count * (ownWidth + COLUMN_GAP) - COLUMN_GAP <= room;
  const perRow = fits ? Math.max(count, 1) : Math.max(1, Math.floor((room + COLUMN_GAP) / (ownWidth + COLUMN_GAP)));
  const columnWidth = fits
    ? ownWidth
    : Math.max(Math.min(ownWidth, room), Math.min(Math.floor((room + COLUMN_GAP) / perRow) - COLUMN_GAP, ownWidth * 2), Math.ceil(mathWidth));
  const baseUrl = typeof conf.ticketBaseUrl === 'string' ? conf.ticketBaseUrl : '';
  const cardWidth = columnWidth - 2 * COLUMN_PAD;
  const textWidth = cardWidth - 2 * CARD_PAD;
  const links: LinkInfo[] = [];

  const sections = model.sections;
  const titles: Label[] = [];
  const countWidths: number[] = [];
  const cards: Card[][] = [];
  let headHeight = line;
  const bodyHeights: number[] = [];
  for (const section of sections) {
    const countWidth = measurer.width(String(section.items.length), small, 0);
    const reserved = countWidth + 12 + (has(section.icon) ? glyph + ICON_GAP : 0);
    const title = fitLabel(section.label, true, measurer, size, cardWidth - 8 - reserved, colorContext.weightStyle('heading'));
    headHeight = Math.max(headHeight, title.height);
    countWidths.push(countWidth);
    titles.push(title);

    const list: Card[] = [];
    let height = 0;
    for (const item of section.items) {
      const label = fitLabel(item.label, true, measurer, small, textWidth - (has(item.icon) ? glyph + ICON_GAP : 0));
      const ticket = fitLabel(item.ticket, false, measurer, small, textWidth);
      const assigned = fitLabel(item.assigned, false, measurer, small, textWidth);
      const meta =
        ticket.width + assigned.width + 8 > textWidth
          ? ticket.height + assigned.height
          : Math.max(ticket.height, assigned.height);
      const cardHeight = 2 * CARD_PAD + Math.max(label.height, smallLine) + (meta ? META_GAP + meta : 0);
      list.push({ item, label, ticket, assigned, meta, height: cardHeight });
      height += cardHeight + CARD_GAP;
    }
    cards.push(list);
    bodyHeights.push(height);
  }
  headHeight += 2 * COLUMN_PAD;
  const rowHeights: number[] = [];
  const rowTops: number[] = [];
  for (let first = 0, y = 0; first < sections.length; first += perRow) {
    let tallest = CARD_GAP;
    for (let index = first; index < Math.min(first + perRow, sections.length); index++) tallest = Math.max(tallest, bodyHeights[index]);
    rowTops.push(y);
    rowHeights.push(headHeight + tallest);
    y += headHeight + tallest + COLUMN_GAP;
  }
  const boardHeight = rowHeights.length > 0 ? rowTops[rowTops.length - 1] + rowHeights[rowHeights.length - 1] : 0;

  const title = titleLabel(model.title, measurer, size, titleRoom(options), colorContext);
  const titleHeight = title.height > 0 ? title.height + 16 : 0;
  const boardWidth = Math.max(Math.min(sections.length, perRow) * (columnWidth + COLUMN_GAP) - COLUMN_GAP, 0);
  const width = Math.max(boardWidth, title.width);
  const left = pad + (width - boardWidth) / 2;
  const edge = columnWidth - COLUMN_PAD - 4;

  let out = '';
  for (let index = 0; index < sections.length; index++) {
    const section = sections[index];
    const row = Math.floor(index / perRow);
    let body =
      `<rect width="${columnWidth}" height="${num(rowHeights[row])}" fill="${themeColor('surface', colorContext)}"${roundedAttrs(colorContext)}/>` +
      textBlock(titles[index], COLUMN_PAD + 4, COLUMN_PAD, ` class="pele-cluster-label" font-weight="${fontWeight('heading', colorContext)}"`, icons, undefined, colorContext) +
      `<text class="pele-count" x="${edge}" y="${num(
        COLUMN_PAD + line / 2 + small * 0.35
      )}" text-anchor="end" font-size="${small}" fill="${themeColor('muted', colorContext)}">${section.items.length}</text>`;
    if (has(section.icon)) {
      body += iconSvg(section.icon!, edge - countWidths[index] - ICON_GAP - glyph, COLUMN_PAD + (line - glyph) / 2, glyph, icons);
    }

    let y = headHeight;
    for (const card of cards[index]) {
      const item = card.item;
      const priority = (item.priority ?? '').trim().toLowerCase();
      const color = priorityStyles(colorContext).get(priority);
      let inner = `<rect width="${cardWidth}" height="${num(card.height)}" fill="${themeColor('background', colorContext)}" stroke="${themeColor('border', colorContext)}"${roundedAttrs(colorContext)}/>`;
      if (color !== undefined) {
        inner += `<path class="pele-priority" d="M2.5,5V${num(card.height - 5)}" fill="none" ${color} stroke-width="3" stroke-linecap="round"/>`;
      }
      inner += textBlock(card.label, CARD_PAD, CARD_PAD, ' class="pele-label"', icons, undefined, colorContext);
      if (has(item.icon)) {
        inner += iconSvg(item.icon!, cardWidth - CARD_PAD - glyph, CARD_PAD + (smallLine - glyph) / 2, glyph, icons);
      }
      const bottom = card.height - CARD_PAD;
      if (item.ticket) {
        const top = bottom - card.meta;
        const href = baseUrl ? linkUrl(safeUrl(baseUrl.replace('#TICKET#', () => item.ticket!)), options) : undefined;
        if (href === undefined) {
          inner += textBlock(card.ticket, CARD_PAD, top, ` class="pele-ticket" fill="${themeColor('muted', colorContext)}"`, icons, undefined, colorContext);
        } else {
          inner +=
            `<a href="${esc(href)}" target="_blank"${relAttr(options)}>` +
            textBlock(card.ticket, CARD_PAD, top, ` class="pele-ticket" fill="${themeColor('accent', colorContext)}"`, icons, undefined, colorContext) +
            '</a>';
          links.push({ id: item.id, href, internal: false });
        }
      }
      if (item.assigned) {
        inner += textBlock(
          card.assigned,
          cardWidth - CARD_PAD,
          bottom - card.assigned.height,
          ` class="pele-assigned" fill="${themeColor('muted', colorContext)}"`,
          icons,
          true, colorContext
        );
      }
      body +=
        `<g class="pele-node pele-card${color === undefined ? '' : ' pele-priority-' + priority.replace(' ', '-')}${classNames(
          item.cssClasses ?? ''
        )}" data-id="${escText(item.id)}" transform="translate(${COLUMN_PAD},${num(y)})" font-size="${small}">${inner}</g>`;
      y += card.height + CARD_GAP;
    }

    out +=
      `<g class="pele-cluster pele-column${classNames(section.cssClasses ?? '')}" data-id="${escText(section.id)}" transform="translate(${num(
        left + (index % perRow) * (columnWidth + COLUMN_GAP)
      )},${num(pad + titleHeight + rowTops[row])})">${body}</g>`;
  }

  const totalWidth = Math.ceil(width + 2 * pad);
  const totalHeight = Math.ceil(boardHeight + titleHeight + 2 * pad);
  const content = labelSvg(title, totalWidth / 2, pad + title.height / 2, ` class="pele-title" font-weight="${fontWeight('title', colorContext)}"`, undefined, colorContext) + out;

  return {
    svg: svgDocument('kanban', totalWidth, totalHeight, size, options, {}, content, colorContext),
    width: totalWidth,
    height: totalHeight,
    links,
  };
}
