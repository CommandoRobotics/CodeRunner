# 101 — Shrink AdvantageScope to fit small screens

## Decision

AdvantageScope Lite covers itself with "Not enough space" when its window is
under 800 x 400. The right pane is half the screen, so a 1366-pixel Chromebook
gives it only 683 pixels.

`ScopePane` gives the AdvantageScope iframe a window of at least that size and
shrinks it with a CSS transform to fit the pane, about 85% on a 1366-pixel
screen. Larger panes are unchanged. Below 50% the text is unreadable, so the
pane stops shrinking and AdvantageScope shows its own message.

## Rejected

- **A wider default pane.** It leaves too little room for the editor.
- **Patching the limit out of AdvantageScope.** Tabs and labels get cut off, and
  the patch would need porting with every AdvantageScope update.
