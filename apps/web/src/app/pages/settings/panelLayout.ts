/**
 * How every Settings panel stacks its cards: the one stack of the app, 32 px
 * (`--dx-stack`, ADR 0063). A card has 24 px of its own edge above and below
 * that, so two cards are further apart than two rows inside one.
 */
export const PANEL_GROUPS = "flex flex-col gap-s4";
