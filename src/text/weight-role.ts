// Internal label markers. Strip these before invoking a host TextMeasurer.
export const TITLE_WEIGHT = 1 << 16;
export const HEADING_WEIGHT = 1 << 17;
export const EXPLICIT_BOLD_WEIGHT = 1 << 18;
export const INHERITED_NORMAL_WEIGHT = 1 << 19;
export const WEIGHT_FLAGS = TITLE_WEIGHT | HEADING_WEIGHT | EXPLICIT_BOLD_WEIGHT | INHERITED_NORMAL_WEIGHT;
