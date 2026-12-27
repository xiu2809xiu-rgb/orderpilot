# ADR 0115: Settings is a card of sections, and a note stands where it matters

- **Status:** Accepted for [#724](https://github.com/xiu2809xiu-rgb/orderpilot/issues/724). The card, the groups and the shorter Account page are Richie's, of 27 Dec 2026.
- **Date:** 2026-12-27
- **Story:** #724 (area 1, M1). It follows the rule of [ADR 0114](0114-each-part-of-a-page-shows-one-main-thing-on-a-plain-ground.md) and changes parts of [ADR 0061](0061-a-section-list-with-one-section-at-a-time-and-one-shortcut-registry.md), [ADR 0068](0068-two-step-sign-in-with-an-authenticator-app.md), [ADR 0069](0069-profile-pictures-a-person-approves.md) and [ADR 0070](0070-availability-on-the-avatar.md).

## Context

Richie looked at Settings on the live site. The list of sections stood bare on the page, with a wide gap beside it, and the cards ended well before the page did. Account was a stack of five cards with a small note under almost each one. And everything moved a little to the side when they went from one section to the next.

## Decision

1. **The list of sections is a card beside the section,** 24 px from it, which is the app's gap between two cards. The section takes the rest of the page's width, so both edges are the page's own. The list stays in sight beside a long section, except in a low window, where it would hide its own last entries. On a phone it is still one row of pills.
2. **Three groups for everybody:** You (Account, Privacy), App (Appearance, AI assistant) and Help (Keyboard shortcuts, Help and words). A fourth, Admin (Controls, System health, Profile pictures), is there only for a role that may open one of its pages. The address of every section is the one it had.
3. **Account is three cards:** who you are, with your picture and availability; how you sign in and out; and what your role lets you do. The list behind the last one is folded away.
4. **A note stands where a person needs it, once.** What to know before a picture is sent (where it was taken is not sent, a person approves it, an AI tool never decides) stands in the step that sends it. That a demo account is shared is said under the person's name, and only in a demo session. That the demo buttons skip the second step stands in the dialog that turns two-step on. That reminders still arrive stands beside Focusing or Do not disturb while one of them is on, and in the menu before one is chosen. That few recovery codes are left is said in the codes' own row, beside the button that makes new ones. That a choice is kept on the server, and what we have not built yet, is nothing a person acts on, so those notes are gone. "Saved on this device." stays under the theme, because another computer will not know it.
5. **The owner of a picture is told that an AI tool looked at it only when one did.** Before, the card also explained why none had.
6. **What most people never need is behind one quiet line.** `Fold` (`components/parts/Fold.tsx`) is the browser's own `details`: Enter and Space open it, and a search in the page finds the words in it.
7. **The page keeps the room of its scroll bar.** The shift was the bar: a long section had one, a short section did not, and the page was a bar narrower or wider. `scrollbar-gutter: stable` on the page's scroller keeps the room on every page behind the sign-in.

## Consequences

- Where scroll bars take room, a page that does not scroll is now a bar narrower on the right, as a page that scrolls always was. Phones, and computers whose bars lie over the page, see no difference.
- The browser tests hide scroll bars, so until now they measured pages 15 px wider than a laptop with a mouse draws them. With the room kept, they saw what that laptop always had: the Orders list was 5 px too wide in a 1366 px window. Its customer column gave up 8 px, and 10 at 1100 px.
- Account has no filled button until a picture is chosen. Then Send for review is the one.
- The button that takes a picture back stands beside the picture it takes back: the one that waits has a row of its own.
- The card under Privacy is area 4's, and its words are unchanged.
- The files are named after what they hold now: `SignInCard`, `SignOutRow` and `PictureEditor` were `TwoStepCard`, `SessionCard` and `PictureCard`.

## Alternatives rejected

- **More sections instead of a shorter Account page.** Richie named the entries of the three groups, and a page of three cards needs no list of its own.
- **Keep the notes behind an information icon.** Somebody who has to know a thing before they send a picture would have to guess that it is there.
- **Show the scroll bar on every page.** A bar with nothing to scroll says that there is more.
